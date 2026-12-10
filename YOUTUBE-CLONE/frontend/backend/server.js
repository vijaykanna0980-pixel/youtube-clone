
const express = require("express");
const cors = require("cors");
const path = require("path");
require("dotenv").config();

const connectDB = require("./config/db");

const userRoutes = require("./routes/userRoutes");
const videoRoutes = require("./routes/videoRoutes");
const commentRoutes = require("./routes/commentRoutes");
const { translateText } = require("./controllers/translationController");
const commentReportRoutes = require("./routes/commentReportRoutes");
const app = express();

app.use(cors());
app.use(express.json());

// Connect MongoDB
connectDB();

// Existing routes
app.use("/api/users", userRoutes);
app.use("/api/comment-reports", commentReportRoutes);
app.use(
    "/uploads",
    express.static(path.join(__dirname, "uploads"))
);

app.use("/api/videos", videoRoutes);

// New comment routes
app.use("/api/comments", commentRoutes);
app.post("/api/translate", translateText);

// Test API
app.get("/", (req, res) => {
    res.send("YouTube Clone Backend Running!");
});

const PORT = process.env.PORT || 5000;

app.listen(PORT, () => {
    console.log(`Server running on port ${PORT}`);
});
