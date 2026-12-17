
const mongoose = require("mongoose");

const commentReportSchema = new mongoose.Schema(
    {
        commentId: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "Comment",
            required: true,
            index: true
        },

        reporterUid: {
            type: String,
            required: true,
            index: true
        },

        reason: {
            type: String,
            enum: [
                "Spam",
                "Harassment",
                "Hate speech",
                "Offensive content",
                "Misinformation",
                "Other"
            ],
            required: true
        },

        details: {
            type: String,
            maxlength: 500,
            default: ""
        },

        status: {
            type: String,
            enum: ["pending", "reviewed", "dismissed"],
            default: "pending"
        }
    },
    {
        timestamps: true
    }
);

commentReportSchema.index(
    { commentId: 1, reporterUid: 1 },
    { unique: true }
);

module.exports = mongoose.model(
    "CommentReport",
    commentReportSchema
);
