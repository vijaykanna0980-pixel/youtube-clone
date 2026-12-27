
const mongoose = require("mongoose");

const trustedDeviceSchema = new mongoose.Schema({
    tokenHash: {
        type: String,
        required: true,
        select: false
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
    ipAddress: {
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
    trustedAt: {
        type: Date,
        required: true
    },
    expiresAt: {
        type: Date,
        required: true
    },
    lastSeenAt: {
        type: Date,
        required: true
    }
});

const userSchema = new mongoose.Schema({
    firebaseUid: {
        type: String,
        required: true,
        unique: true
    },
    

    name: {
        type: String,
        required: true
    },

    email: {
        type: String,
        required: true,
        unique: true
    },

    profileImage: {
        type: String,
        default: ""
    },
    themePreference: {
        type: String,
        enum: ["light", "dark"],
        default: "dark"
    },
    themePreferenceSource: {
        type: String,
        enum: ["automatic", "manual"],
        default: "automatic"
    },
    trustedDevices: {
        type: [trustedDeviceSchema],
        default: []
    },
    totpSecret: {
        type: String,
        default: "",
        select: false
    },
    totpEnabledAt: {
        type: Date,
        default: null
    },
    totpSetupPendingUntil: {
        type: Date,
        default: null,
        select: false
    },
    totpLastCounter: {
        type: Number,
        default: -1,
        select: false
    },
    totpRecoveryCodeHashes: {
        type: [String],
        default: [],
        select: false
    },
    role: {
        type: String,
        enum: ["user", "admin"],
        default: "user"
    },

    subscription: {
        plan: {
            type: String,
            enum: ["free", "bronze", "silver", "gold"],
            default: "free"
        },
        status: {
            type: String,
            enum: ["active", "expired", "cancelled"],
            default: "active"
        },
        expiresAt: {
            type: Date,
            default: null
        },
        lastPaymentAt: {
            type: Date,
            default: null
        },
        lastPaymentId: {
            type: String,
            default: ""
        },
        billingPeriod: {
            type: String,
            enum: ["monthly", "quarterly", "yearly", null],
            default: null
        },
        renewalEnabled: {
            type: Boolean,
            default: false
        },
        cancelAtPeriodEnd: {
            type: Boolean,
            default: false
        },
        pendingPlan: {
            plan: {
                type: String,
                enum: ["bronze", "silver", "gold"]
            },
            billingPeriod: {
                type: String,
                enum: ["monthly", "quarterly", "yearly"]
            },
            startsAt: Date,
            expiresAt: Date,
            paymentId: String
        }
    },

    downloadUsage: {
        day: {
            type: String,
            default: ""
        },
        count: {
            type: Number,
            default: 0,
            min: 0
        }
    },

    downloadCooldowns: {
        type: [{
            videoId: {
                type: mongoose.Schema.Types.ObjectId,
                ref: "Video",
                required: true
            },
            downloadedAt: {
                type: Date,
                required: true
            }
        }],
        default: []
    }

}, {
    timestamps: true
});

module.exports = mongoose.model("User", userSchema);
