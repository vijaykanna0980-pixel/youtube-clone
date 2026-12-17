const mongoose = require("mongoose");

const downloadSchema = new mongoose.Schema(
    {
        userId: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "User",
            required: true,
            index: true
        },
        videoId: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "Video",
            required: true,
            index: true
        },
        videoTitle: {
            type: String,
            required: true
        },
        thumbnailUrl: {
            type: String,
            default: ""
        },
        downloadedAt: {
            type: Date,
            default: Date.now
        },
        status: {
            type: String,
            enum: ["pending", "completed", "failed", "rejected"],
            default: "pending"
        },
        failureReason: {
            type: String,
            default: ""
        },
        fileSizeBytes: {
            type: Number,
            default: 0,
            min: 0
        },
        planUsed: {
            type: String,
            enum: ["free", "bronze", "silver", "gold"],
            required: true
        },
        quality: {
            type: String,
            default: "Original"
        },
        countedAgainstQuota: {
            type: Boolean,
            default: false
        },
        isDuplicate: {
            type: Boolean,
            default: false
        },
        ipAddress: {
            type: String,
            default: ""
        },
        deviceInformation: {
            type: String,
            default: ""
        },
        browser: {
            type: String,
            default: "Unknown"
        }
    },
    { timestamps: true }
);

downloadSchema.index({ userId: 1, downloadedAt: -1 });

module.exports = mongoose.model("Download", downloadSchema);
