const crypto = require("crypto");
const express = require("express");
const fs = require("fs");
const mongoose = require("mongoose");
const multer = require("multer");
const os = require("os");
const path = require("path");

const Video = require("../models/Video");
const User = require("../models/user");
const verifyToken = require("../middleware/authMiddleware");
const requireTrustedDevice = require("../middleware/trustedDeviceMiddleware");
const { createVideoRenditions } = require("../services/videoTranscoder");
const { getPaymentConfig } = require("../services/paymentConfig");
const { canAccessVideo, getActivePlan } = require("../services/subscriptionPolicy");
const { createMediaTicket, verifyMediaTicket } = require("../services/mediaAccess");
const { getLocalVideoPath } = require("../services/videoStorage");

const router = express.Router();
const uploadDirectory = process.env.VERCEL
    ? path.join(os.tmpdir(), "youtube-clone-uploads")
    : path.join(__dirname, "..", "uploads");
const allowedTypes = {
    video: {
        "video/mp4": ".mp4",
        "video/webm": ".webm",
        "video/ogg": ".ogv"
    },
    thumbnail: {
        "image/png": ".png",
        "image/jpeg": ".jpg",
        "image/webp": ".webp"
    }
};

fs.mkdirSync(uploadDirectory, { recursive: true });

const storage = multer.diskStorage({
    destination: uploadDirectory,
    filename: (req, file, callback) => {
        callback(null, `${crypto.randomUUID()}${allowedTypes[file.fieldname][file.mimetype]}`);
    }
});

const upload = multer({
    storage,
    limits: { fileSize: 500 * 1024 * 1024 },
    fileFilter: (req, file, callback) => {
        if (!allowedTypes[file.fieldname]?.[file.mimetype]) {
            return callback(new Error("Unsupported video or thumbnail file type"));
        }

        callback(null, true);
    }
});

const receiveUpload = (req, res, next) => {
    upload.fields([
        { name: "video", maxCount: 1 },
        { name: "thumbnail", maxCount: 1 }
    ])(req, res, (error) => {
        if (error) {
            return res.status(400).json({ message: error.message });
        }

        next();
    });
};

const requirePersistentUploadStorage = (req, res, next) => {
    if (process.env.VERCEL) {
        return res.status(503).json({
            message: "Video uploads require persistent object storage, which is not configured for this deployment"
        });
    }

    next();
};

const removeUploadedFiles = async (files) => {
    const uploadedFiles = Object.values(files || {}).flat();
    await Promise.all(uploadedFiles.map((file) => fs.promises.unlink(file.path)));
};

const hidePremiumSources = (video) => {
    const data = video.toObject ? video.toObject() : { ...video };
    if (data.isPremium) {
        delete data.videoUrl;
        delete data.qualityOptions;
    }
    return data;
};

const getVideoSources = (video) => [
    video.videoUrl,
    ...(video.qualityOptions || []).map((option) => option.videoUrl)
].filter(Boolean);

const getQualityUpgradePlan = (video) => {
    const minimumHeight = video.qualityOptions?.length
        ? Math.min(...video.qualityOptions.map((option) => option.height))
        : video.sourceHeight;
    if (!minimumHeight) return null;

    return getPaymentConfig().plans.find((plan) =>
        plan.plan !== "free" && plan.maxQuality >= minimumHeight
    )?.plan || null;
};

const getVideoForSubscriber = (video, uid, plan) => {
    const data = video.toObject();
    const planConfig = getPaymentConfig().plans.find((item) => item.plan === plan);
    const maxQuality = planConfig?.maxQuality || 480;
    const options = video.qualityOptions?.length
        ? video.qualityOptions.filter((option) => option.height <= maxQuality)
        : [];
    if (!options.length) {
        if (video.qualityOptions?.length || !video.sourceHeight || video.sourceHeight > maxQuality) {
            return null;
        }
    }
    const allowedSources = options.length
        ? options
        : video.qualityOptions?.length
            ? []
            : [{
                label: "Original",
                videoUrl: video.videoUrl,
                height: video.sourceHeight
            }];

    if (video.isPremium) {
        const secureUrl = (source) => {
            const filename = path.basename(source);
            const ticket = createMediaTicket({
                uid,
                videoId: video._id,
                filename
            });
            return `/api/videos/${video._id}/media/${encodeURIComponent(filename)}?ticket=${encodeURIComponent(ticket)}`;
        };
        data.videoUrl = secureUrl(allowedSources[0].videoUrl);
        data.qualityOptions = allowedSources.map((option) => ({
            ...(option.toObject?.() || option),
            videoUrl: secureUrl(option.videoUrl)
        }));
    } else {
        data.qualityOptions = allowedSources;
        data.videoUrl = allowedSources[0]?.videoUrl || video.videoUrl;
    }

    return data;
};

router.get("/", async (req, res) => {
    try {
        const videos = await Video.find().sort({ createdAt: -1 }).limit(100);
        res.json({ videos: videos.map(hidePremiumSources) });
    } catch (error) {
        res.status(500).json({ message: error.message });
    }
});

router.get("/search", async (req, res) => {
    try {
        const query = String(req.query.q || "").trim().slice(0, 100);
        if (!query) {
            return res.json({ videos: [] });
        }

        const escapedQuery = query.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
        const videos = await Video.find({
            $or: [
                { title: { $regex: escapedQuery, $options: "i" } },
                { description: { $regex: escapedQuery, $options: "i" } },
                { category: { $regex: escapedQuery, $options: "i" } }
            ]
        }).sort({ createdAt: -1 }).limit(100);

        res.json({ videos: videos.map(hidePremiumSources) });
    } catch (error) {
        res.status(500).json({ message: error.message });
    }
});

router.post(
    "/upload",
    verifyToken,
    requireTrustedDevice,
    requirePersistentUploadStorage,
    receiveUpload,
    async (req, res) => {
    const videoFile = req.files?.video?.[0];
    const thumbnailFile = req.files?.thumbnail?.[0];
    const title = String(req.body.title || "").trim();

    if (!title || !videoFile) {
        await removeUploadedFiles(req.files);
        return res.status(400).json({
            message: !title ? "Video title is required" : "Video file is required"
            }
        );
    }

    let renditionFiles = [];
    try {
        const renditions = await createVideoRenditions(videoFile.path, videoFile.filename);
        renditionFiles = renditions.outputFiles;

        const video = await Video.create({
            title,
            description: req.body.description || "",
            category: req.body.category || "General",
            videoUrl: `/uploads/${videoFile.filename}`,
            qualityOptions: renditions.qualityOptions,
            sourceHeight: renditions.metadata.height,
            thumbnailUrl: thumbnailFile ? `/uploads/${thumbnailFile.filename}` : "",
            isPremium: req.body.isPremium === "true",
            minimumPlan: ["bronze", "silver", "gold"].includes(req.body.minimumPlan)
                ? req.body.minimumPlan
                : "bronze",
            uploaderId: req.user.uid,
            uploaderName: req.user.name || req.user.email?.split("@")[0] || "User"
        });

        res.status(201).json({
            message: "Video uploaded successfully",
            video
        });
    } catch (error) {
        await Promise.all([
            removeUploadedFiles(req.files),
            ...renditionFiles.map((filePath) => fs.promises.rm(filePath, { force: true }))
        ]);
        console.error("Unable to process uploaded video:", error);
        const missingBinary = error.code === "VIDEO_TRANSCODER_MISSING";
        res.status(missingBinary ? 503 : 500).json({
            message: missingBinary
                ? error.message
                : "Unable to process video quality renditions"
        });
    }
});

router.get("/:id/media/:filename", async (req, res) => {
    const claims = verifyMediaTicket(req.query.ticket, {
        videoId: req.params.id,
        filename: req.params.filename
    });
    if (!claims) return res.status(403).json({ message: "Media access ticket is invalid or expired" });

    try {
        const [video, user] = await Promise.all([
            Video.findById(req.params.id),
            User.findOne({ firebaseUid: claims.uid })
        ]);
        if (!video || !user) return res.status(404).json({ message: "Video not found" });

        const plan = getActivePlan(user);
        if (
            !video.isPremium ||
            !canAccessVideo(plan, video) ||
            !getVideoSources(video).some((source) => path.basename(source) === req.params.filename)
        ) {
            return res.status(403).json({ message: "Your subscription does not allow this video" });
        }

        const source = getVideoSources(video).find(
            (item) => path.basename(item) === req.params.filename
        );
        const filePath = getLocalVideoPath(source);
        if (!filePath) return res.status(404).json({ message: "Video file is unavailable" });
        return res.sendFile(filePath, (error) => {
            if (error && !res.headersSent) {
                res.status(error.statusCode || 500).json({ message: "Unable to stream video" });
            }
        });
    } catch (error) {
        console.error("Unable to stream premium video:", error);
        return res.status(500).json({ message: "Unable to stream video" });
    }
});

router.get("/:id", verifyToken.optional, requireTrustedDevice.optional, async (req, res) => {
    if (!mongoose.isValidObjectId(req.params.id)) {
        return res.status(404).json({ message: "Video not found" });
    }

    try {
        const video = await Video.findById(req.params.id);
        if (!video) {
            return res.status(404).json({ message: "Video not found" });
        }

        if (video.isPremium) {
            if (!req.user?.uid) {
                return res.status(401).json({ message: "Sign in to access this premium video" });
            }
            const user = await User.findOne({ firebaseUid: req.user.uid });
            const plan = user ? getActivePlan(user) : "free";
            if (!user || !canAccessVideo(plan, video)) {
                return res.status(403).json({
                    message: "This video requires a higher subscription plan",
                    requiredPlan: video.minimumPlan
                });
            }
            const playbackVideo = getVideoForSubscriber(video, req.user.uid, plan);
            if (!playbackVideo) {
                const requiredPlan = getQualityUpgradePlan(video);
                return res.status(requiredPlan ? 403 : 409).json({
                    message: requiredPlan
                        ? "This video has no rendition available at your plan's streaming quality"
                        : "This video's quality metadata is missing. Prepare its renditions before playback.",
                    ...(requiredPlan ? { requiredPlan } : {})
                });
            }
            return res.json(playbackVideo);
        }

        const user = req.user?.uid
            ? await User.findOne({ firebaseUid: req.user.uid })
            : null;
        const plan = user ? getActivePlan(user) : "free";
        const playbackVideo = getVideoForSubscriber(video, req.user?.uid, plan);
        if (!playbackVideo) {
            const requiredPlan = getQualityUpgradePlan(video);
            return res.status(requiredPlan ? 403 : 409).json({
                message: requiredPlan
                    ? "This video has no rendition available at your plan's streaming quality"
                    : "This video's quality metadata is missing. Prepare its renditions before playback.",
                ...(requiredPlan ? { requiredPlan } : {})
            });
        }
        res.json(playbackVideo);
    } catch (error) {
        res.status(500).json({ message: error.message });
    }
});

router.post("/:id/view", async (req, res) => {
    if (!mongoose.isValidObjectId(req.params.id)) {
        return res.status(404).json({ message: "Video not found" });
    }

    try {
        const video = await Video.findByIdAndUpdate(
            req.params.id,
            { $inc: { views: 1 } },
            { new: true }
        );

        if (!video) {
            return res.status(404).json({ message: "Video not found" });
        }

        res.json(hidePremiumSources(video));
    } catch (error) {
        res.status(500).json({ message: error.message });
    }
});

module.exports = router;
