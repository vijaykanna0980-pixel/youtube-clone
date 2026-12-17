const mongoose = require("mongoose");

const commentPostingStateSchema = new mongoose.Schema(
    {
        authorUid: {
            type: String,
            required: true,
            unique: true
        },
        windowStartedAt: {
            type: Date,
            default: null
        },
        attemptCount: {
            type: Number,
            default: 0,
            min: 0
        },
        captchaAttempts: {
            type: Number,
            default: 0,
            min: 0
        },
        lockedUntil: {
            type: Date,
            default: null
        },
        captcha: {
            challengeId: { type: String, default: "" },
            question: { type: String, default: "" },
            answerHash: { type: String, default: "" },
            expiresAt: { type: Date, default: null }
        }
    },
    { timestamps: true }
);

module.exports = mongoose.model("CommentPostingState", commentPostingStateSchema);
