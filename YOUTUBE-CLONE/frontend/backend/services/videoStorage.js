const path = require("path");

const uploadDirectory = path.resolve(__dirname, "..", "uploads");

const getLocalVideoPath = (videoUrl) => {
    if (typeof videoUrl !== "string" || !/^\/uploads\/[A-Za-z0-9._-]+$/.test(videoUrl)) {
        return null;
    }

    const filePath = path.resolve(uploadDirectory, videoUrl.slice("/uploads/".length));
    if (!filePath.startsWith(`${uploadDirectory}${path.sep}`)) {
        return null;
    }

    return filePath;
};

module.exports = { getLocalVideoPath };
