require("dotenv").config();

const fs = require("fs");
const path = require("path");
const mongoose = require("mongoose");

const connectDB = require("../config/db");
const Video = require("../models/Video");
const { createVideoRenditions } = require("../services/videoTranscoder");
const { getLocalVideoPath } = require("../services/videoStorage");

const main = async () => {
    await connectDB();
    const videos = await Video.find({
        $or: [
            { qualityOptions: { $exists: false } },
            { qualityOptions: { $size: 0 } },
            { sourceHeight: { $exists: false } },
            { sourceHeight: null }
        ]
    });
    let failed = 0;

    for (const video of videos) {
        const filePath = getLocalVideoPath(video.videoUrl);
        if (!filePath) {
            console.error(`Skipping video ${video._id}: invalid local media path`);
            failed += 1;
            continue;
        }

        let outputFiles = [];
        try {
            const result = await createVideoRenditions(filePath, path.basename(filePath));
            outputFiles = result.outputFiles;

            const updated = await Video.updateOne(
                {
                    _id: video._id,
                    $or: [
                        { qualityOptions: { $exists: false } },
                        { qualityOptions: { $size: 0 } },
                        { sourceHeight: { $exists: false } },
                        { sourceHeight: null }
                    ]
                },
                {
                    $set: {
                        qualityOptions: result.qualityOptions,
                        sourceHeight: result.metadata.height
                    }
                }
            );

            if (!updated.modifiedCount) {
                await Promise.all(outputFiles.map((file) => fs.promises.rm(file, { force: true })));
                console.log(`Skipped video ${video._id}: quality options already updated`);
                continue;
            }

            console.log(`Prepared ${result.qualityOptions.length} qualities for video ${video._id}`);
        } catch (error) {
            failed += 1;
            console.error(`Unable to prepare video ${video._id}:`, error.message);
            await Promise.all(outputFiles.map((file) => fs.promises.rm(file, { force: true })));
        }
    }

    await mongoose.disconnect();
    console.log(`Processed ${videos.length} videos; ${failed} failed.`);
    if (failed > 0) process.exitCode = 1;
};

main().catch(async (error) => {
    console.error("Unable to transcode existing videos:", error);
    await mongoose.disconnect();
    process.exitCode = 1;
});
