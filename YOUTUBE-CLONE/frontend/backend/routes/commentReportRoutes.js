
const express = require("express");
const router = express.Router();

const verifyToken = require("../middleware/authMiddleware");
const requireTrustedDevice = require("../middleware/trustedDeviceMiddleware");
const verifyAdmin = require("../middleware/adminMiddleware");

const {
    getCommentModerationHistory,
    getCommentReports,
    reportComment,
    getPendingReports,
    getRecentModerationRecords,
    reviewCommentReport
} = require("../controllers/commentReportController");

router.get("/", verifyToken, requireTrustedDevice, verifyAdmin, getCommentReports);
router.get("/pending", verifyToken, requireTrustedDevice, verifyAdmin, getPendingReports);
router.get("/moderation", verifyToken, requireTrustedDevice, verifyAdmin, getRecentModerationRecords);
router.get("/moderation/:commentId", verifyToken, requireTrustedDevice, verifyAdmin, getCommentModerationHistory);
router.post("/", verifyToken, requireTrustedDevice, reportComment);
router.patch("/:reportId", verifyToken, requireTrustedDevice, verifyAdmin, reviewCommentReport);

module.exports = router;
