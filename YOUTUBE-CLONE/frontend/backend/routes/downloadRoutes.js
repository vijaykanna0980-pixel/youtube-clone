const express = require("express");
const mongoose = require("mongoose");

const verifyToken = require("../middleware/authMiddleware");
const requireTrustedDevice = require("../middleware/trustedDeviceMiddleware");
const {
    getDownloads,
    startDownload,
    deleteDownload,
    clearDownloads
} = require("../controllers/downloadController");

const router = express.Router();

router.use(verifyToken, requireTrustedDevice);
router.get("/", getDownloads);
router.delete("/", clearDownloads);
router.delete("/history/:downloadId", (req, res, next) => {
    if (!mongoose.isValidObjectId(req.params.downloadId)) {
        return res.status(404).json({ message: "Download history item not found" });
    }

    next();
}, deleteDownload);
router.post("/:videoId", (req, res, next) => {
    if (!mongoose.isValidObjectId(req.params.videoId)) {
        return res.status(404).json({ message: "Video not found" });
    }

    next();
}, startDownload);

module.exports = router;
