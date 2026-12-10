const crypto = require("crypto");
const express = require("express");
const fs = require("fs");
const mongoose = require("mongoose");
const multer = require("multer");
const path = require("path");

const Video = require("../models/Video");
const verifyToken = require("../middleware/authMiddleware");

const router = express.Router();
const uploadDirectory = path.join(__dirname, "..", "uploads");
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

const removeUploadedFiles = async (files) => {
    const uploadedFiles = Object.values(files || {}).flat();
    await Promise.all(uploadedFiles.map((file) => fs.promises.unlink(file.path)));
};

router.get("/", async (req, res) => {
    try {
        const videos = await Video.find().sort({ createdAt: -1 }).limit(100);
        res.json({ videos });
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

        res.json({ videos });
    } catch (error) {
        res.status(500).json({ message: error.message });
    }
});

router.post("/upload", verifyToken, receiveUpload, async (req, res) => {
    const videoFile = req.files?.video?.[0];
    const thumbnailFile = req.files?.thumbnail?.[0];
    const title = String(req.body.title || "").trim();

    if (!title || !videoFile) {
        await removeUploadedFiles(req.files);
        return res.status(400).json({
            message: !title ? "Video title is required" : "Video file is required"
        });
    }

    try {
        const video = await Video.create({
            title,
            description: req.body.description || "",
            category: req.body.category || "General",
            videoUrl: `/uploads/${videoFile.filename}`,
            thumbnailUrl: thumbnailFile ? `/uploads/${thumbnailFile.filename}` : "",
            uploaderId: req.user.uid,
            uploaderName: req.user.name || req.user.email?.split("@")[0] || "User"
        });

        res.status(201).json({
            message: "Video uploaded successfully",
            video
        });
    } catch (error) {
        await removeUploadedFiles(req.files);
        res.status(500).json({ message: error.message });
    }
});

router.get("/:id", async (req, res) => {
    if (!mongoose.isValidObjectId(req.params.id)) {
        return res.status(404).json({ message: "Video not found" });
    }

    try {
        const video = await Video.findById(req.params.id);
        if (!video) {
            return res.status(404).json({ message: "Video not found" });
        }

        res.json(video);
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

        res.json(video);
    } catch (error) {
        res.status(500).json({ message: error.message });
    }
});

module.exports = router;
