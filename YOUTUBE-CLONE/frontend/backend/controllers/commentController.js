
const mongoose = require("mongoose");
const crypto = require("crypto");
const Comment = require("../models/Comment");
const CommentDuplicateGuard = require("../models/CommentDuplicateGuard");
const CommentModeration = require("../models/CommentModeration");
const CommentPostingState = require("../models/CommentPostingState");
const Video = require("../models/Video");
const User = require("../models/user");
const { getLoginMetadata } = require("../services/loginSecurity");
const {
    createCaptchaChallenge,
    inspectComment,
    normalizeComment,
    verifyCaptchaAnswer
} = require("../services/commentModeration");

const COMMENT_WINDOW_MS = 5 * 60 * 1000;
const MAX_COMMENT_ATTEMPTS = 3;

const extractMentions = (text) => [
    ...new Set((text.match(/@[\p{L}\p{N}_]+/gu) || []).map((mention) => mention.substring(1)))
];

const recordCommentAttempt = async (authorUid, now) => {
    const cutoff = new Date(now.getTime() - COMMENT_WINDOW_MS);
    const windowExpired = {
        $or: [
            { $eq: [{ $ifNull: ["$windowStartedAt", null] }, null] },
            { $lte: ["$windowStartedAt", cutoff] }
        ]
    };

    try {
        return await CommentPostingState.findOneAndUpdate(
            { authorUid },
            [{
                $set: {
                    windowStartedAt: {
                        $cond: [windowExpired, now, "$windowStartedAt"]
                    },
                    attemptCount: {
                        $cond: [
                            windowExpired,
                            1,
                            { $add: [{ $ifNull: ["$attemptCount", 0] }, 1] }
                        ]
                    }
                }
            }],
            { new: true, upsert: true, updatePipeline: true }
        );
    } catch (error) {
        if (error.code !== 11000) throw error;

        return CommentPostingState.findOneAndUpdate(
            { authorUid },
            [{
                $set: {
                    windowStartedAt: {
                        $cond: [windowExpired, now, "$windowStartedAt"]
                    },
                    attemptCount: {
                        $cond: [
                            windowExpired,
                            1,
                            { $add: [{ $ifNull: ["$attemptCount", 0] }, 1] }
                        ]
                    }
                }
            }],
            { new: true, updatePipeline: true }
        );
    }
};

const presentCaptcha = (res, captcha) => res.status(428).json({
    message: "Please solve the verification challenge before posting",
    captcha: {
        challengeId: captcha.challengeId,
        question: captcha.question,
        expiresAt: captcha.expiresAt
    }
});

const issueCaptcha = async (authorUid, now) => {
    const captcha = createCaptchaChallenge(now);
    const state = await CommentPostingState.findOneAndUpdate(
        {
            authorUid,
            "captcha.challengeId": { $in: ["", null] }
        },
        {
            $set: {
                captcha,
                captchaAttempts: 0
            }
        },
        { new: true }
    );
    if (state) return state.captcha;

    const existing = await CommentPostingState.findOne({ authorUid });
    return existing?.captcha?.challengeId ? existing.captcha : null;
};

const recordBlockedComment = (authorUid, reason, text) =>
    CommentModeration.create({
        authorUid,
        action: "auto_blocked",
        reason,
        contentHash: crypto.createHash("sha256").update(text).digest("hex")
    });

const reserveCommentHash = async (authorUid, videoId, contentHash, now) => {
    const key = { authorUid, videoId, contentHash };
    const reservationId = crypto.randomUUID();
    const expiresAt = new Date(now.getTime() + 24 * 60 * 60 * 1000);
    const replacedExpired = await CommentDuplicateGuard.findOneAndUpdate(
        { ...key, expiresAt: { $lte: now } },
        { $set: { expiresAt, reservationId } },
        { new: true }
    );
    if (replacedExpired) return replacedExpired;

    try {
        return await CommentDuplicateGuard.create({
            ...key,
            reservationId,
            expiresAt
        });
    } catch (error) {
        if (error.code === 11000) return null;
        throw error;
    }
};

// CREATE COMMENT OR REPLY
exports.createComment = async (req, res) => {
    try {
        const { videoId, text, language, parentComment } = req.body || {};
        const uid = req.user.uid;

        if (!mongoose.isValidObjectId(videoId)) {
            return res.status(400).json({
                message: "Invalid video ID"
            });
        }

        if (typeof text !== "string" || !text.trim()) {
            return res.status(400).json({
                message: "Comment cannot be empty"
            });
        }

        if (text.trim().length > 2000) {
            return res.status(400).json({
                message: "Comment cannot exceed 2000 characters"
            });
        }

        const video = await Video.findById(videoId);

        if (!video) {
            return res.status(404).json({
                message: "Video not found"
            });
        }

        const user = await User.findOne({
            firebaseUid: uid
        });

        if (!user) {
            return res.status(404).json({
                message: "User profile not found"
            });
        }

        const now = new Date();
        let postingState = await CommentPostingState.findOne({ authorUid: uid });
        if (postingState?.lockedUntil && postingState.lockedUntil > now) {
            return res.status(429).json({
                message: "Too many failed verification attempts. Try again later."
            });
        }
        if (postingState?.captcha?.challengeId) {
            if (!verifyCaptchaAnswer(
                postingState.captcha,
                req.body.captchaId,
                req.body.captchaAnswer,
                now
            )) {
                if (new Date(postingState.captcha.expiresAt) <= now) {
                    const refreshed = await CommentPostingState.findOneAndUpdate(
                        {
                            authorUid: uid,
                            "captcha.challengeId": postingState.captcha.challengeId
                        },
                        {
                            $set: {
                                captcha: createCaptchaChallenge(now),
                                captchaAttempts: 0
                            }
                        },
                        { new: true }
                    );
                    if (!refreshed) {
                        return res.status(409).json({
                            message: "Verification challenge has already been used"
                        });
                    }
                } else {
                    const failed = await CommentPostingState.findOneAndUpdate(
                        {
                            authorUid: uid,
                            "captcha.challengeId": postingState.captcha.challengeId
                        },
                        { $inc: { captchaAttempts: 1 } },
                        { new: true }
                    );
                    if (failed?.captchaAttempts >= 5) {
                        await CommentPostingState.updateOne(
                            { _id: failed._id },
                            {
                                $set: {
                                    lockedUntil: new Date(now.getTime() + 15 * 60 * 1000),
                                    captcha: {
                                        challengeId: "",
                                        question: "",
                                        answerHash: "",
                                        expiresAt: null
                                    }
                                }
                            }
                        );
                        return res.status(429).json({
                            message: "Too many failed verification attempts. Try again later."
                        });
                    }
                    if (!failed) {
                        return res.status(409).json({
                            message: "Verification challenge has already been used"
                        });
                    }
                }
                const currentState = await CommentPostingState.findOne({ authorUid: uid });
                if (!currentState?.captcha?.challengeId) {
                    return res.status(409).json({
                        message: "Verification challenge has already been used"
                    });
                }
                return presentCaptcha(res, currentState.captcha);
            }

            const consumed = await CommentPostingState.findOneAndUpdate(
                {
                    authorUid: uid,
                    "captcha.challengeId": req.body.captchaId
                },
                {
                    $set: {
                        windowStartedAt: now,
                        attemptCount: 0,
                        captchaAttempts: 0,
                        lockedUntil: null,
                        captcha: {
                            challengeId: "",
                            question: "",
                            answerHash: "",
                            expiresAt: null
                        }
                    }
                },
                { new: true }
            );
            if (!consumed) {
                return res.status(409).json({
                    message: "Verification challenge has already been used"
                });
            }
        } else {
            postingState = await recordCommentAttempt(uid, now);
            if (postingState.attemptCount > MAX_COMMENT_ATTEMPTS) {
                const captcha = await issueCaptcha(uid, now);
                if (!captcha) {
                    return res.status(409).json({
                        message: "Another verification challenge was just issued. Retry your post."
                    });
                }
                return presentCaptcha(res, captcha);
            }
        }

        const moderation = inspectComment(text.trim());
        if (!moderation.allowed) {
            await recordBlockedComment(uid, moderation.reason, text.trim());
            return res.status(422).json({
                message: moderation.reason === "LINK_NOT_ALLOWED"
                    ? "Links are not allowed in comments"
                    : "This comment was blocked by the community guidelines",
                reason: moderation.reason
            });
        }

        const duplicateCutoff = new Date(now.getTime() - 24 * 60 * 60 * 1000);
        const recentComments = await Comment.find({
            videoId,
            authorUid: uid,
            status: { $in: ["visible", "pending"] },
            createdAt: { $gt: duplicateCutoff }
        })
            .sort({ createdAt: -1 })
            .limit(100)
            .select("text")
            .lean();
        if (recentComments.some((comment) =>
            normalizeComment(comment.text) === moderation.normalized
        )) {
            await recordBlockedComment(uid, "DUPLICATE_COMMENT", text.trim());
            return res.status(409).json({
                message: "You have already posted this comment recently"
            });
        }
        const contentHash = crypto.createHash("sha256")
            .update(moderation.normalized)
            .digest("hex");
        const reservation = await reserveCommentHash(uid, videoId, contentHash, now);
        if (!reservation) {
            await recordBlockedComment(uid, "DUPLICATE_COMMENT", text.trim());
            return res.status(409).json({
                message: "You have already posted this comment recently"
            });
        }

        // Check parent comment when creating a reply
        if (parentComment) {
            if (!mongoose.isValidObjectId(parentComment)) {
                await CommentDuplicateGuard.deleteOne({
                    _id: reservation._id,
                    reservationId: reservation.reservationId
                });
                return res.status(400).json({
                    message: "Invalid parent comment ID"
                });
            }

            const parent = await Comment.findOne({
                _id: parentComment,
                videoId,
                status: { $in: ["visible", "removed"] }
            });

            if (!parent) {
                await CommentDuplicateGuard.deleteOne({
                    _id: reservation._id,
                    reservationId: reservation.reservationId
                });
                return res.status(404).json({
                    message: "Parent comment not found"
                });
            }
        }

        let comment;
        try {
            const metadata = getLoginMetadata(req);
            const authorLocation = [metadata.city, metadata.state, metadata.country]
                .filter(Boolean)
                .join(", ");
            comment = await Comment.create({
                videoId,
                authorUid: uid,
                authorName: user.name,
                authorImage: user.profileImage,
                authorLocation,
                text: text.trim(),
                language: typeof language === "string" && /^[a-z]{2}(?:-[A-Z]{2})?$/.test(language)
                    ? language
                    : "en",
                parentComment: parentComment || null,
                mentions: extractMentions(text.trim())
            });
        } catch (error) {
            await CommentDuplicateGuard.deleteOne({
                _id: reservation._id,
                reservationId: reservation.reservationId
            });
            throw error;
        }

        res.status(201).json({
            message: parentComment
                ? "Reply added successfully"
                : "Comment added successfully",
            comment
        });

    } catch (error) {
        console.error("Create comment error:", error);

        res.status(500).json({
            message: "Could not create comment"
        });
    }
};


// GET COMMENTS FOR A VIDEO
exports.getComments = async (req, res) => {
    try {
        const { videoId } = req.params;
        const sort = req.query.sort || "newest";

        if (!mongoose.isValidObjectId(videoId)) {
            return res.status(400).json({
                message: "Invalid video ID"
            });
        }

        const sortOptions = {
            newest: { createdAt: -1 },
            oldest: { createdAt: 1 }
        };

        if (!sortOptions[sort] && !["mostLiked", "mostRelevant"].includes(sort)) {
            return res.status(400).json({
                message: "Invalid sort option"
            });
        }

        const commentFilter = {
            videoId,
            status: { $in: ["visible", "removed"] }
        };
        const comments = sortOptions[sort]
            ? await Comment.find(commentFilter)
                .sort(sortOptions[sort])
                .limit(200)
                .select("-reports -editHistory")
                .lean()
            : await Comment.aggregate([
                {
                    $match: {
                        ...commentFilter,
                        videoId: new mongoose.Types.ObjectId(videoId)
                    }
                },
                {
                    $addFields: {
                        likeCount: { $size: { $ifNull: ["$likes", []] } },
                        dislikeCount: { $size: { $ifNull: ["$dislikes", []] } }
                    }
                },
                {
                    $lookup: {
                        from: Comment.collection.name,
                        let: { commentId: "$_id" },
                        pipeline: [
                            {
                                $match: {
                                    $expr: {
                                        $and: [
                                            { $eq: ["$parentComment", "$$commentId"] },
                                            { $eq: ["$status", "visible"] }
                                        ]
                                    }
                                }
                            },
                            { $count: "count" }
                        ],
                        as: "replyStats"
                    }
                },
                {
                    $addFields: {
                        replyCount: { $ifNull: [{ $arrayElemAt: ["$replyStats.count", 0] }, 0] },
                        relevanceScore: {
                            $add: [
                                { $subtract: ["$likeCount", "$dislikeCount"] },
                                { $multiply: [{ $ifNull: [{ $arrayElemAt: ["$replyStats.count", 0] }, 0] }, 2] }
                            ]
                        }
                    }
                },
                {
                    $sort: sort === "mostLiked"
                        ? { likeCount: -1, createdAt: -1 }
                        : { relevanceScore: -1, createdAt: -1 }
                },
                { $limit: 200 },
                {
                    $project: {
                        likeCount: 0,
                        dislikeCount: 0,
                        replyCount: 0,
                        replyStats: 0,
                        relevanceScore: 0,
                        reports: 0,
                        editHistory: 0
                    }
                }
            ]);

        const commentIds = new Set(comments.map((comment) => String(comment._id)));
        let missingParents = [...new Set(
            comments
                .filter((comment) => comment.parentComment && !commentIds.has(String(comment.parentComment)))
                .map((comment) => String(comment.parentComment))
        )];
        let ancestorCount = 0;
        while (missingParents.length && ancestorCount < 200) {
            const ancestors = await Comment.find({
                _id: { $in: missingParents },
                videoId,
                status: { $in: ["visible", "removed"] }
            })
                .select("-reports -editHistory")
                .lean();
            if (!ancestors.length) break;

            for (const ancestor of ancestors) {
                if (!commentIds.has(String(ancestor._id))) {
                    comments.push(ancestor);
                    commentIds.add(String(ancestor._id));
                    ancestorCount += 1;
                }
            }
            missingParents = [...new Set(
                ancestors
                    .filter((comment) => comment.parentComment && !commentIds.has(String(comment.parentComment)))
                    .map((comment) => String(comment.parentComment))
            )];
        }

        const safeComments = comments.map((comment) => comment.status === "removed"
            ? {
                ...comment,
                text: "[Comment deleted]",
                authorName: "Deleted user",
                authorImage: "",
                authorLocation: "",
                likes: [],
                dislikes: [],
                editHistory: []
            }
            : comment);

        res.json({
            count: safeComments.length,
            comments: safeComments
        });

    } catch (error) {
        console.error("Get comments error:", error);

        res.status(500).json({
            message: "Could not load comments"
        });
    }
};


// EDIT OWN COMMENT
exports.editComment = async (req, res) => {
    try {
        const { commentId } = req.params;
        const { text } = req.body || {};
        const uid = req.user.uid;

        if (!mongoose.isValidObjectId(commentId)) {
            return res.status(400).json({
                message: "Invalid comment ID"
            });
        }

        if (typeof text !== "string" || !text.trim() || text.trim().length > 2000) {
            return res.status(400).json({
                message: "Enter a valid comment (maximum 2000 characters)"
            });
        }

        const comment = await Comment.findOne({
            _id: commentId,
            authorUid: uid,
            status: "visible"
        });

        if (!comment) {
            return res.status(404).json({
                message: "Comment not found"
            });
        }

        // Allow editing for 15 minutes
        const fifteenMinutes = 15 * 60 * 1000;

        if (Date.now() - comment.createdAt.getTime() > fifteenMinutes) {
            return res.status(403).json({
                message: "Editing time limit has expired"
            });
        }

        const moderation = inspectComment(text.trim());
        if (!moderation.allowed) {
            await recordBlockedComment(uid, moderation.reason, text.trim());
            return res.status(422).json({
                message: moderation.reason === "LINK_NOT_ALLOWED"
                    ? "Links are not allowed in comments"
                    : "This comment was blocked by the community guidelines",
                reason: moderation.reason
            });
        }

        if (normalizeComment(comment.text) === moderation.normalized) {
            return res.json({
                message: "Comment is unchanged",
                comment
            });
        }

        const duplicateCutoff = new Date(Date.now() - 24 * 60 * 60 * 1000);
        const recentComments = await Comment.find({
            _id: { $ne: comment._id },
            videoId: comment.videoId,
            authorUid: uid,
            status: { $in: ["visible", "pending"] },
            createdAt: { $gt: duplicateCutoff }
        })
            .select("text")
            .lean();
        if (recentComments.some((item) => normalizeComment(item.text) === moderation.normalized)) {
            await recordBlockedComment(uid, "DUPLICATE_COMMENT", text.trim());
            return res.status(409).json({
                message: "You have already posted this comment recently"
            });
        }

        const contentHash = crypto.createHash("sha256")
            .update(moderation.normalized)
            .digest("hex");
        const reservation = await reserveCommentHash(
            uid,
            comment.videoId,
            contentHash,
            new Date()
        );
        if (!reservation) {
            await recordBlockedComment(uid, "DUPLICATE_COMMENT", text.trim());
            return res.status(409).json({
                message: "You have already posted this comment recently"
            });
        }

        const now = new Date();
        const updated = await Comment.findOneAndUpdate(
            {
                _id: comment._id,
                authorUid: uid,
                status: "visible",
                __v: comment.__v
            },
            {
                $set: {
                    text: text.trim(),
                    mentions: extractMentions(text.trim()),
                    isEdited: true,
                    editedAt: now
                },
                $push: {
                    editHistory: {
                        text: comment.text,
                        language: comment.language,
                        editedAt: now,
                        editedBy: uid
                    }
                },
                $inc: { __v: 1 }
            },
            { new: true, runValidators: true }
        );
        if (!updated) {
            await CommentDuplicateGuard.deleteOne({
                _id: reservation._id,
                reservationId: reservation.reservationId
            });
            return res.status(409).json({
                message: "This comment changed while you were editing it. Reload and try again."
            });
        }

        res.json({
            message: "Comment updated successfully",
            comment: updated
        });

    } catch (error) {
        console.error("Edit comment error:", error);

        res.status(500).json({
            message: "Could not edit comment"
        });
    }
};


// DELETE OWN COMMENT
exports.deleteComment = async (req, res) => {
    try {
        const { commentId } = req.params;
        const uid = req.user.uid;

        if (!mongoose.isValidObjectId(commentId)) {
            return res.status(400).json({
                message: "Invalid comment ID"
            });
        }

        const comment = await Comment.findOne({
            _id: commentId,
            authorUid: uid
        });

        if (!comment) {
            return res.status(404).json({
                message: "Comment not found"
            });
        }

        const deleted = await Comment.findOneAndUpdate(
            {
                _id: comment._id,
                authorUid: uid,
                status: { $ne: "removed" }
            },
            {
                $set: { status: "removed", moderationStatus: "removed" },
                $inc: { __v: 1 }
            },
            { new: true }
        );
        if (!deleted) {
            return res.status(409).json({ message: "Comment was already deleted" });
        }
        await CommentModeration.create({
            commentId: deleted._id,
            authorUid: uid,
            action: "removed",
            actorUid: uid,
            reason: "USER_DELETED"
        });

        res.json({
            message: "Comment deleted successfully"
        });

    } catch (error) {
        console.error("Delete comment error:", error);

        res.status(500).json({
            message: "Could not delete comment"
        });
    }
};


// LIKE OR DISLIKE COMMENT
exports.toggleReaction = async (req, res) => {
    try {
        const { commentId, action } = req.params;
        const uid = req.user.uid;

        if (!mongoose.isValidObjectId(commentId)) {
            return res.status(400).json({
                message: "Invalid comment ID"
            });
        }

        if (!["like", "dislike"].includes(action)) {
            return res.status(400).json({
                message: "Invalid reaction"
            });
        }

        const comment = await Comment.findOne({
            _id: commentId,
            status: "visible"
        });

        if (!comment) {
            return res.status(404).json({
                message: "Comment not found"
            });
        }

        const alreadyReacted = action === "like"
            ? comment.likes.includes(uid)
            : comment.dislikes.includes(uid);

        // Remove the user's existing reaction before applying the toggle
        comment.likes = comment.likes.filter(id => id !== uid);
        comment.dislikes = comment.dislikes.filter(id => id !== uid);

        // Toggle the selected reaction on the saved arrays
        if (!alreadyReacted) {
            if (action === "like") {
                comment.likes.push(uid);
            } else {
                comment.dislikes.push(uid);
            }
        }

        await comment.save();

        res.json({
            message: alreadyReacted
                ? "Reaction removed"
                : `${action} added`,
            likes: comment.likes.length,
            dislikes: comment.dislikes.length
        });

    } catch (error) {
        console.error("Reaction error:", error);

        res.status(500).json({
            message: "Could not update reaction"
        });
    }
};
