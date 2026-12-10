
const mongoose = require("mongoose");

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
    role: {
    type: String,
    enum: ["user", "admin"],
    default: "user"
    }

}, {
    timestamps: true
});

module.exports = mongoose.model("User", userSchema);
