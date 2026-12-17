
const mongoose = require("mongoose");
const CommentReport = require("../models/CommentReport");
const Comment = require("../models/Comment");
const CommentModeration = require("../models/CommentModeration");

const reportComment = async (req, res) => {
    try {
        const { commentId, reason, details } = req.body || {};
        const reporterUid = req.user?.uid;

        const allowedReasons = [
            "Spam",
            "Harassment",
            "Hate speech",
            "Offensive content",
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
        await Comment.updateOne(
            { _id: commentId, status: "visible" },
            { $set: { moderationStatus: "flagged" } }
        );
        await CommentModeration.create({
            commentId,
            reportId: report._id,
            authorUid: comment.authorUid,
            action: "flagged",
            reason: `USER_REPORT:${reason}`,
            actorUid: reporterUid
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

const getPendingReports = async (req, res) => {
    try {
        const reports = await CommentReport.find({ status: "pending" })
            .sort({ createdAt: 1 })
            .limit(200)
            .populate("commentId", "videoId authorUid authorName text status moderationStatus editHistory createdAt");

        res.json({ reports });
    } catch (error) {
        console.error("Unable to load pending comment reports:", error);
        res.status(500).json({ message: "Could not load comment reports" });
    }
};

const getCommentReports = async (req, res) => {
    const status = req.query.status;
    if (status && !["pending", "reviewed", "dismissed"].includes(status)) {
        return res.status(400).json({ message: "Invalid report status" });
    }

    try {
        const reports = await CommentReport.find(status ? { status } : {})
            .sort({ createdAt: -1 })
            .limit(200)
            .populate("commentId", "videoId authorUid authorName text status moderationStatus editHistory createdAt");
        res.json({ reports });
    } catch (error) {
        console.error("Unable to load comment report history:", error);
        res.status(500).json({ message: "Could not load comment report history" });
    }
};

const getCommentModerationHistory = async (req, res) => {
    if (!mongoose.isValidObjectId(req.params.commentId)) {
        return res.status(400).json({ message: "Invalid comment ID" });
    }

    try {
        const records = await CommentModeration.find({ commentId: req.params.commentId })
            .sort({ createdAt: -1 })
            .limit(200)
            .lean();
        res.json({ records });
    } catch (error) {
        console.error("Unable to load comment moderation history:", error);
        res.status(500).json({ message: "Could not load comment moderation history" });
    }
};

const getRecentModerationRecords = async (req, res) => {
    try {
        const records = await CommentModeration.find()
            .sort({ createdAt: -1 })
            .limit(200)
            .lean();
        res.json({ records });
    } catch (error) {
        console.error("Unable to load moderation records:", error);
        res.status(500).json({ message: "Could not load moderation records" });
    }
};

const reviewCommentReport = async (req, res) => {
    const { reportId } = req.params;
    const { decision } = req.body || {};
    if (!mongoose.isValidObjectId(reportId) || !["approved", "removed", "dismissed"].includes(decision)) {
        return res.status(400).json({ message: "A valid report and moderation decision are required" });
    }

    try {
        const report = await CommentReport.findOneAndUpdate(
            { _id: reportId, status: "pending" },
            { $set: { status: decision === "dismissed" ? "dismissed" : "reviewed" } },
            { new: true }
        );
        if (!report) {
            return res.status(404).json({ message: "Pending comment report not found" });
        }

        const comment = await Comment.findById(report.commentId);
        if (comment) {
            const otherPendingReports = await CommentReport.exists({
                commentId: comment._id,
                status: "pending"
            });
            if (!otherPendingReports || decision === "removed") {
                const removed = decision === "removed";
                const update = {
                    $set: {
                        moderationStatus: decision === "dismissed" ? "clear" : decision
                    },
                    $inc: { __v: 1 }
                };
                if (removed) {
                    update.$set.status = "removed";
                } else if (decision === "approved" && comment.status !== "removed") {
                    update.$set.status = "visible";
                }
                await Comment.updateOne(
                    { _id: comment._id },
                    update
                );
            }

            await CommentModeration.create({
                commentId: comment._id,
                authorUid: comment.authorUid,
                action: decision === "dismissed" ? "approved" : decision,
                reason: `ADMIN_DECISION:${decision}`,
                actorUid: req.admin.firebaseUid,
                moderatorUid: req.admin.firebaseUid
            });
        }

        res.json({ message: "Comment report reviewed", report });
    } catch (error) {
        console.error("Unable to review comment report:", error);
        res.status(500).json({ message: "Could not review comment report" });
    }
};

module.exports = {
    getCommentModerationHistory,
    getCommentReports,
    getPendingReports,
    getRecentModerationRecords,
    reportComment,
    reviewCommentReport
};
