
const express = require("express");
const router = express.Router();

const verifyToken = require("../middleware/authMiddleware");
const requireTrustedDevice = require("../middleware/trustedDeviceMiddleware");

const {
    createComment,
    getComments,
    editComment,
    deleteComment,
    toggleReaction
} = require("../controllers/commentController");

// Get comments for a video
router.get("/:videoId", getComments);

// Create a comment or reply
router.post("/", verifyToken, requireTrustedDevice, createComment);

// Edit own comment
router.put("/:commentId", verifyToken, requireTrustedDevice, editComment);

// Delete own comment
router.delete("/:commentId", verifyToken, requireTrustedDevice, deleteComment);

// Like or dislike
router.post(
    "/:commentId/:action",
    verifyToken,
    requireTrustedDevice,
    toggleReaction
);

module.exports = router;
