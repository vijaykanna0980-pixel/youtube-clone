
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

        isPremium: {
            type: Boolean,
            default: false,
            index: true
        },

        minimumPlan: {
            type: String,
            enum: ["bronze", "silver", "gold"],
            default: "bronze"
        },

        videoUrl: {
            type: String,
            required: true
        },

        qualityOptions: {
            type: [{
                label: {
                    type: String,
                    required: true
                },
                height: {
                    type: Number,
                    required: true,
                    min: 1
                },
                videoUrl: {
                    type: String,
                    required: true
                }
            }],
            default: []
        },

        sourceHeight: {
            type: Number,
            min: 1,
            default: null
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
