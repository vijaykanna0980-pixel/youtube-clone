const mongoose = require("mongoose");

const loginChallengeSchema = new mongoose.Schema({
    firebaseUid: {
        type: String,
        required: true,
        index: true
    },
    email: {
        type: String,
        required: true
    },
    loginEventId: {
        type: mongoose.Schema.Types.ObjectId,
        ref: "LoginEvent",
        required: true
    },
    method: {
        type: String,
        enum: ["email", "authenticator"],
        default: "email"
    },
    deliveryStatus: {
        type: String,
        enum: ["pending", "sent", "failed"],
        default: "pending"
    },
    deliveryError: {
        type: String,
        default: ""
    },
    otpHash: {
        type: String,
        required: true
    },
    otpSalt: {
        type: String,
        required: true
    },
    expiresAt: {
        type: Date,
        required: true
    },
    attempts: {
        type: Number,
        default: 0,
        min: 0
    },
    resendCount: {
        type: Number,
        default: 0,
        min: 0
    },
    lastSentAt: {
        type: Date,
        required: true
    },
    usedAt: {
        type: Date,
        default: null
    }
}, { timestamps: true });

loginChallengeSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

module.exports = mongoose.model("LoginChallenge", loginChallengeSchema);
