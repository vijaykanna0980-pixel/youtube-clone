const mongoose = require("mongoose");

const locationSchema = new mongoose.Schema({
    latitude: Number,
    longitude: Number
}, { _id: false });

const loginEventSchema = new mongoose.Schema({
    firebaseUid: {
        type: String,
        default: "",
        index: true
    },
    status: {
        type: String,
        enum: [
            "password_failed",
            "otp_delivery_pending",
            "otp_required",
            "otp_delivery_failed",
            "otp_rate_limited",
            "email_link_required",
            "otp_failed",
            "authenticator_setup_required",
            "authenticator_setup_failed",
            "authenticator_enrolled",
            "authenticator_required",
            "authenticator_failed",
            "authenticator_rate_limited",
            "verified",
            "trusted_login",
            "device_revoked"
        ],
        required: true
    },
    ipAddress: {
        type: String,
        default: ""
    },
    browser: {
        name: { type: String, default: "Unknown" },
        version: { type: String, default: "" }
    },
    operatingSystem: {
        type: String,
        default: "Unknown"
    },
    deviceType: {
        type: String,
        enum: ["Desktop", "Mobile", "Tablet", "Unknown"],
        default: "Unknown"
    },
    deviceModel: {
        type: String,
        default: ""
    },
    city: {
        type: String,
        default: ""
    },
    state: {
        type: String,
        default: ""
    },
    country: {
        type: String,
        default: ""
    },
    approximateLocation: {
        type: locationSchema,
        default: null
    },
    failureReason: {
        type: String,
        default: ""
    },
    relatedEventId: {
        type: mongoose.Schema.Types.ObjectId,
        ref: "LoginEvent",
        default: null
    }
}, {
    timestamps: { createdAt: true, updatedAt: false }
});

loginEventSchema.index({ firebaseUid: 1, createdAt: -1 });

module.exports = mongoose.model("LoginEvent", loginEventSchema);
