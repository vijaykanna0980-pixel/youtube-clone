const mongoose = require("mongoose");

const commentDuplicateGuardSchema = new mongoose.Schema(
    {
        authorUid: {
            type: String,
            required: true
        },
        videoId: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "Video",
            required: true
        },
        contentHash: {
            type: String,
            required: true
        },
        reservationId: {
            type: String,
            required: true
        },
        expiresAt: {
            type: Date,
            required: true
        }
    },
    { timestamps: true }
);

commentDuplicateGuardSchema.index(
    { authorUid: 1, videoId: 1, contentHash: 1 },
    { unique: true }
);
commentDuplicateGuardSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

module.exports = mongoose.model("CommentDuplicateGuard", commentDuplicateGuardSchema);
