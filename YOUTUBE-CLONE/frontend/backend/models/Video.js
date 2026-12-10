
const mongoose = require("mongoose");

const videoSchema = new mongoose.Schema(
    {
        title: {
            type: String,
            required: true,
            trim: true,
            maxlength: 150
        },

        description: {
            type: String,
            default: "",
            maxlength: 5000
        },

        category: {
            type: String,
            default: "General"
        },

        videoUrl: {
            type: String,
            required: true
        },

        thumbnailUrl: {
            type: String,
            default: ""
        },

        uploaderId: {
            type: String,
            required: true,
            index: true
        },

        uploaderName: {
            type: String,
            default: "User"
        },

        views: {
            type: Number,
            default: 0
        },

        createdAt: {
            type: Date,
            default: Date.now
        }
    },
    { timestamps: true }
);

module.exports = mongoose.model("Video", videoSchema);
