const mongoose = require("mongoose");

const commentModerationSchema = new mongoose.Schema(
    {
        commentId: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "Comment",
            default: null,
            index: true
        },
        reportId: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "CommentReport",
            default: null
        },
        authorUid: {
            type: String,
            required: true,
            index: true
        },
        actorUid: {
            type: String,
            default: ""
        },
        action: {
            type: String,
            enum: ["auto_blocked", "flagged", "approved", "removed"],
            required: true
        },
        reason: {
            type: String,
            required: true
        },
        moderatorUid: {
            type: String,
            default: ""
        },
        contentHash: {
            type: String,
            default: ""
        }
    },
    { timestamps: true }
);

commentModerationSchema.index({ createdAt: -1 });

module.exports = mongoose.model("CommentModeration", commentModerationSchema);
