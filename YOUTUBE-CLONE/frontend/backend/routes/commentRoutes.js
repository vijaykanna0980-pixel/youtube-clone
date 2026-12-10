
const express = require("express");
const router = express.Router();

const verifyToken = require("../middleware/authMiddleware");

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
router.post("/", verifyToken, createComment);

// Edit own comment
router.put("/:commentId", verifyToken, editComment);

// Delete own comment
router.delete("/:commentId", verifyToken, deleteComment);

// Like or dislike
router.post(
    "/:commentId/:action",
    verifyToken,
    toggleReaction
);

module.exports = router;
