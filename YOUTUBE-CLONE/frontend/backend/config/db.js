
const mongoose = require("mongoose");

let connectionPromise;

const connectDB = async () => {
    if (mongoose.connection.readyState === 1) {
        return mongoose.connection;
    }

    const uri = process.env.MONGO_URI?.trim();
    if (!uri) {
        const error = new Error("MONGO_URI is not configured");
        error.code = "MONGO_URI_MISSING";
        throw error;
    }

    if (connectionPromise) {
        return connectionPromise;
    }

    connectionPromise = mongoose.connect(uri)
        .then(() => {
            console.log("MongoDB Connected Successfully");
            return mongoose.connection;
        })
        .catch((error) => {
            console.error("MongoDB Connection Failed:", error.message);
            throw error;
        })
        .finally(() => {
            connectionPromise = null;
        });

    return connectionPromise;
};

module.exports = connectDB;
