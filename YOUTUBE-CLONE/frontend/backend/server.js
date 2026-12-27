
const express = require("express");
const cors = require("cors");
const os = require("os");
const path = require("path");
require("dotenv").config({ path: path.join(__dirname, ".env") });

const connectDB = require("./config/db");
const Video = require("./models/Video");
const { reconcileExpiredSubscriptions } = require("./services/subscriptionPolicy");

const userRoutes = require("./routes/userRoutes");
const videoRoutes = require("./routes/videoRoutes");
const commentRoutes = require("./routes/commentRoutes");
const { translateText } = require("./controllers/translationController");
const commentReportRoutes = require("./routes/commentReportRoutes");
const downloadRoutes = require("./routes/downloadRoutes");
const paymentRoutes = require("./routes/paymentRoutes");
const audioRoutes = require("./routes/audioRoutes");
const { handleWebhook } = require("./controllers/paymentController");
const attachCallSignaling = require("./services/callSignaling");
const app = express();
const normalizeOrigin = (origin) => {
    try {
        return new URL(origin).origin;
    } catch (error) {
        console.error("Ignoring invalid FRONTEND_ORIGIN:", error.message);
        return null;
    }
};

const defaultFrontendOrigin = process.env.NODE_ENV === "production"
    ? "https://youtube-clone-11.onrender.com"
    : "http://localhost:5173";
const frontendOrigins = (process.env.FRONTEND_ORIGIN || defaultFrontendOrigin)
    .split(",")
    .map(normalizeOrigin)
    .filter(Boolean);
if (process.env.NODE_ENV !== "production") {
    const privateAddresses = Object.values(os.networkInterfaces())
        .flat()
        .filter((network) => network && network.family === "IPv4" && !network.internal)
        .map((network) => network.address)
        .filter((address) => {
            const [first, second] = address.split(".").map(Number);
            return first === 10 ||
                (first === 172 && second >= 16 && second <= 31) ||
                (first === 192 && second === 168);
        });
    for (const origin of [...frontendOrigins]) {
        try {
            const parsedOrigin = new URL(origin);
            if (parsedOrigin.hostname === "localhost" || parsedOrigin.hostname === "127.0.0.1") {
                parsedOrigin.hostname = parsedOrigin.hostname === "localhost" ? "127.0.0.1" : "localhost";
                frontendOrigins.push(parsedOrigin.origin);
            }
            for (const address of privateAddresses) {
                frontendOrigins.push(`${parsedOrigin.protocol}//${address}${parsedOrigin.port ? `:${parsedOrigin.port}` : ""}`);
            }
        } catch (error) {
            console.error("Ignoring invalid FRONTEND_ORIGIN:", error.message);
        }
    }
}
const configuredProxyHops = Number.parseInt(process.env.TRUST_PROXY || "0", 10);
const trustedProxyHops = Number.isInteger(configuredProxyHops) && configuredProxyHops > 0
    ? configuredProxyHops
    : process.env.VERCEL
        ? 1
        : 0;
if (trustedProxyHops > 0) {
    app.set("trust proxy", trustedProxyHops);
}

app.use(cors({
    origin: (origin, callback) => callback(null, !origin || frontendOrigins.includes(origin)),
    credentials: true,
    exposedHeaders: ["Content-Disposition"]
}));

app.get("/", (req, res) => {
    res.send("YouTube Clone Backend Running!");
});

app.get("/api/health", (req, res) => {
    res.set("Cache-Control", "no-store");
    res.json({
        status: "ok",
        service: "youtube-clone-backend",
        vercel: Boolean(process.env.VERCEL)
    });
});

app.use(async (req, res, next) => {
    try {
        await connectDB();
        next();
    } catch (error) {
        next(error);
    }
});

app.post(
    "/api/payments/webhook",
    express.raw({ type: "application/json" }),
    handleWebhook
);
app.use(express.json());

// Existing routes
app.use("/api/users", userRoutes);
app.use("/api/downloads", downloadRoutes);
app.use("/api/payments", paymentRoutes);
app.use("/api/audio", audioRoutes);
app.use("/api/comment-reports", commentReportRoutes);
app.use(
    "/uploads",
    async (req, res, next) => {
        if (!/\.(mp4|webm|ogv)$/i.test(req.path)) return next();

        try {
            const sourceUrl = `/uploads${req.path}`;
            const premiumVideo = await Video.findOne({
                isPremium: true,
                $or: [
                    { videoUrl: sourceUrl },
                    { "qualityOptions.videoUrl": sourceUrl }
                ]
            }).select("_id");
            if (premiumVideo) {
                return res.status(403).json({
                    message: "Premium video files must be accessed through an authorized playback session"
                });
            }
            return next();
        } catch (error) {
            console.error("Unable to authorize uploaded media:", error);
            return res.status(500).json({ message: "Unable to authorize uploaded media" });
        }
    },
    express.static(path.join(__dirname, "uploads"))
);

app.use("/api/videos", videoRoutes);

// New comment routes
app.use("/api/comments", commentRoutes);
app.post("/api/translate", translateText);

app.use((error, req, res, next) => {
    const isDatabaseError = error.code === "MONGO_URI_MISSING" ||
        /^(Mongo|Mongoose)/.test(error.name || "");
    console.error("API request failed:", error.code || error.name || "unknown error", error.message);
    res.status(isDatabaseError ? 503 : 500).json({
        message: isDatabaseError
            ? error.code === "MONGO_URI_MISSING"
                ? "MongoDB is not configured. Set MONGO_URI in the deployment environment."
                : "MongoDB is unavailable. Check the deployment database connection."
            : "Internal server error"
    });
});

const PORT = process.env.PORT || 5000;

if (require.main === module) {
    connectDB().then(() => {
        const server = app.listen(PORT, () => {
            console.log(`Server running on port ${PORT}`);
        });
        attachCallSignaling(server, frontendOrigins);

        const subscriptionExpiryWorker = setInterval(() => {
            reconcileExpiredSubscriptions().catch((error) => {
                console.error("Unable to reconcile expired subscriptions:", error);
            });
        }, 15 * 60 * 1000);
        subscriptionExpiryWorker.unref();
    }).catch((error) => {
        console.error("Unable to start backend:", error.message);
        process.exitCode = 1;
    });
}

module.exports = app;
