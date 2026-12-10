
const mongoose = require("mongoose");
const Comment = require("../models/Comment");
const Video = require("../models/Video");
const User = require("../models/user");

// CREATE COMMENT OR REPLY
exports.createComment = async (req, res) => {
    try {
        const { videoId, text, language, parentComment } = req.body;
        const uid = req.user.uid;

        if (!mongoose.isValidObjectId(videoId)) {
            return res.status(400).json({
                message: "Invalid video ID"
            });
        }

        if (!text || !text.trim()) {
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

        // Check parent comment when creating a reply
        if (parentComment) {
            if (!mongoose.isValidObjectId(parentComment)) {
                return res.status(400).json({
                    message: "Invalid parent comment ID"
                });
            }

            const parent = await Comment.findOne({
                _id: parentComment,
                videoId,
                status: "visible"
            });

            if (!parent) {
                return res.status(404).json({
                    message: "Parent comment not found"
                });
            }
        }

        const mentions = [
            ...new Set(
                (text.match(/@[\w]+/g) || []).map(
                    mention => mention.substring(1)
                )
            )
        ];

        const comment = await Comment.create({
            videoId,
            authorUid: uid,
            authorName: user.name,
            authorImage: user.profileImage,
            text: text.trim(),
            language: language || "en",
            parentComment: parentComment || null,
            mentions
        });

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
            oldest: { createdAt: 1 },
            mostLiked: { likes: -1, createdAt: -1 }
        };

        if (!sortOptions[sort]) {
            return res.status(400).json({
                message: "Invalid sort option"
            });
        }

        const comments = await Comment.find({
            videoId,
            status: "visible"
        })
            .sort(sortOptions[sort])
            .limit(200)
            .lean();

        res.json({
            count: comments.length,
            comments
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
        const { text } = req.body;
        const uid = req.user.uid;

        if (!mongoose.isValidObjectId(commentId)) {
            return res.status(400).json({
                message: "Invalid comment ID"
            });
        }

        if (!text || !text.trim() || text.trim().length > 2000) {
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

        comment.text = text.trim();
        comment.mentions = [
            ...new Set(
                (text.match(/@[\w]+/g) || []).map(
                    mention => mention.substring(1)
                )
            )
        ];
        comment.isEdited = true;
        comment.editedAt = new Date();

        await comment.save();

        res.json({
            message: "Comment updated successfully",
            comment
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

        // Hide the comment and its replies
        await Comment.updateMany(
            {
                $or: [
                    { _id: comment._id },
                    { parentComment: comment._id }
                ]
            },
            {
                $set: { status: "removed" }
            }
        );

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
