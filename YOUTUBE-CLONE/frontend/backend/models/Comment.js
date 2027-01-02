
const mongoose = require("mongoose");

const commentSchema = new mongoose.Schema(
    {
        videoId: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "Video",
            required: true,
            index: true
        },

        authorUid: {
            type: String,
            required: true,
            index: true
        },

        authorName: {
            type: String,
            required: true
        },

        authorImage: {
            type: String,
            default: ""
        },

        authorLocation: {
            type: String,
            default: ""
        },

        text: {
            type: String,
            required: true,
            trim: true,
            maxlength: 2000
        },

        language: {
            type: String,
            default: "en"
        },

        // Cached translations, keyed by language code
        translations: {
            type: Map,
            of: String,
            default: {}
        },

        // Replies use a parent comment ID
        parentComment: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "Comment",
            default: null,
            index: true
        },

        mentions: [{
            type: String
        }],

        likes: [{
            type: String
        }],

        dislikes: [{
            type: String
        }],

        isEdited: {
            type: Boolean,
            default: false
        },

        editedAt: {
            type: Date,
            default: null
        },

        editHistory: [{
            text: {
                type: String,
                required: true
            },
            language: {
                type: String,
                default: "en"
            },
            editedAt: {
                type: Date,
                required: true
            },
            editedBy: {
                type: String,
                required: true
            }
        }],

        moderationStatus: {
            type: String,
            enum: ["clear", "flagged", "approved", "removed"],
            default: "clear",
            index: true
        },

        // Moderation status
        status: {
            type: String,
            enum: ["visible", "pending", "hidden", "removed"],
            default: "visible",
            index: true
        },

        reports: [{
            reporterUid: {
                type: String,
                required: true
            },

            reason: {
                type: String,
                required: true
            },

            details: {
                type: String,
                default: ""
            },

            reportedAt: {
                type: Date,
                default: Date.now
            }
        }]
    },
    {
        timestamps: true
    }
);

// Helps retrieve comments for a video in date order
commentSchema.index({
    videoId: 1,
    parentComment: 1,
    createdAt: -1
});

module.exports = mongoose.model("Comment", commentSchema);
