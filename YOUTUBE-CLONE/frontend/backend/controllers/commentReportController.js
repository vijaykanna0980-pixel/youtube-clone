
const mongoose = require("mongoose");
const CommentReport = require("../models/CommentReport");
const Comment = require("../models/Comment");

const reportComment = async (req, res) => {
    try {
        const { commentId, reason, details } = req.body || {};
        const reporterUid = req.user?.uid;

        const allowedReasons = [
            "Spam",
            "Harassment",
            "Hate speech",
            "Misinformation",
            "Other"
        ];

        if (!reporterUid) {
            return res.status(401).json({
                message: "Authentication required"
            });
        }

        if (
            typeof commentId !== "string" ||
            !mongoose.Types.ObjectId.isValid(commentId) ||
            !allowedReasons.includes(reason)
        ) {
            return res.status(400).json({
                message: "Invalid comment or report reason"
            });
        }

        if (details !== undefined && details !== null && typeof details !== "string") {
            return res.status(400).json({
                message: "Details must be text"
            });
        }

        const normalizedDetails = details?.trim() || "";
        if (normalizedDetails.length > 500) {
            return res.status(400).json({
                message: "Details must be under 500 characters"
            });
        }

        const comment = await Comment.findById(commentId);

        if (!comment || comment.status !== "visible") {
            return res.status(404).json({
                message: "Comment not found"
            });
        }

        if (comment.authorUid === reporterUid) {
            return res.status(403).json({
                message: "You cannot report your own comment"
            });
        }

        const report = await CommentReport.create({
            commentId,
            reporterUid,
            reason,
            details: normalizedDetails
        });

        res.status(201).json({
            message: "Comment reported successfully",
            report
        });

    } catch (error) {
        if (error.code === 11000) {
            return res.status(409).json({
                message: "You have already reported this comment"
            });
        }

        console.error("Report error:", error);

        res.status(500).json({
            message: "Could not submit report"
        });
    }
};

module.exports = { reportComment };
