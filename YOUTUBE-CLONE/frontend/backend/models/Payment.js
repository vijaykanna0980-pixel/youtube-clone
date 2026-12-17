const mongoose = require("mongoose");

const paymentSchema = new mongoose.Schema(
    {
        userId: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "User",
            required: true,
            index: true
        },
        plan: {
            type: String,
            enum: ["bronze", "silver", "gold"],
            required: true
        },
        billingPeriod: {
            type: String,
            enum: ["monthly", "quarterly", "yearly"],
            required: true
        },
        changeType: {
            type: String,
            enum: ["new", "renewal", "upgrade", "downgrade"],
            default: "new"
        },
        renewalPolicy: {
            type: String,
            enum: ["manual"],
            default: "manual"
        },
        invoiceNumber: {
            type: String,
            required: true,
            unique: true
        },
        orderId: {
            type: String,
            required: true,
            unique: true
        },
        paymentId: {
            type: String,
            default: undefined
        },
        lastAttemptPaymentId: {
            type: String,
            default: ""
        },
        utr: {
            type: String,
            default: undefined
        },
        utrSubmittedAt: {
            type: Date,
            default: null
        },
        reviewedBy: {
            type: String,
            default: ""
        },
        reviewedAt: {
            type: Date,
            default: null
        },
        amount: {
            type: Number,
            required: true,
            min: 1
        },
        currency: {
            type: String,
            required: true
        },
        status: {
            type: String,
            enum: ["pending", "awaiting_review", "paid", "failed", "cancelled"],
            default: "pending",
            index: true
        },
        failureReason: {
            type: String,
            default: ""
        },
        paymentMethod: {
            type: String,
            default: ""
        },
        paidAt: {
            type: Date,
            default: null
        },
        startsAt: {
            type: Date,
            default: null
        },
        expiresAt: {
            type: Date,
            default: null
        },
        receiptEmailStatus: {
            type: String,
            enum: ["not_sent", "sending", "sent", "not_configured", "failed"],
            default: "not_sent"
        },
        receiptSentAt: {
            type: Date,
            default: null
        },
        receiptEmailAttemptedAt: {
            type: Date,
            default: null
        }
    },
    { timestamps: true }
);

paymentSchema.index({ paymentId: 1 }, { unique: true, sparse: true });
paymentSchema.index({ utr: 1 }, { unique: true, sparse: true });

module.exports = mongoose.model("Payment", paymentSchema);
