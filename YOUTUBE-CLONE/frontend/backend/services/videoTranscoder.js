const { execFile } = require("child_process");
const fs = require("fs");
const path = require("path");
const { promisify } = require("util");
const ffmpegInstaller = require("@ffmpeg-installer/ffmpeg");
const ffprobeInstaller = require("@ffprobe-installer/ffprobe");

const execFileAsync = promisify(execFile);
const targetHeights = [360, 480, 720, 1080];

const getBinaryPath = (name) => {
    const configuredPath = process.env[`${name.toUpperCase()}_PATH`];
    const packagedPath = name === "ffmpeg"
        ? ffmpegInstaller.path
        : ffprobeInstaller.path;
    return configuredPath || packagedPath;
};

const runBinary = async (binary, args) => {
    try {
        return await execFileAsync(binary, args, {
            windowsHide: true,
            maxBuffer: 10 * 1024 * 1024
        });
    } catch (error) {
        if (error.code === "ENOENT") {
            const missing = path.basename(binary).toLowerCase();
            const missingBinaryError = new Error(
                `The packaged ${missing} binary is unavailable. Reinstall backend dependencies or configure FFMPEG_PATH/FFPROBE_PATH.`
            );
            missingBinaryError.code = "VIDEO_TRANSCODER_MISSING";
            throw missingBinaryError;
        }

        throw new Error(error.stderr || error.message || "Video processing failed");
    }
};

const probeVideo = async (filePath) => {
    const { stdout } = await runBinary(getBinaryPath("ffprobe"), [
        "-v", "error",
        "-select_streams", "v:0",
        "-show_entries", "stream=width,height",
        "-of", "json",
        filePath
    ]);

    let result;
    try {
        result = JSON.parse(stdout);
    } catch {
        throw new Error("FFprobe returned invalid video metadata");
    }

    const stream = result.streams?.[0];
    if (!Number.isInteger(stream?.height) || !Number.isInteger(stream?.width)) {
        throw new Error("The uploaded file does not contain a readable video stream");
    }

    return { width: stream.width, height: stream.height };
};

const createVideoRenditions = async (sourcePath, sourceFilename) => {
    const metadata = await probeVideo(sourcePath);
    const baseName = path.parse(sourceFilename).name;
    const outputFiles = [];
    const qualityOptions = [
        {
            label: targetHeights.includes(metadata.height)
                ? `${metadata.height}p (Original)`
                : `Original (${metadata.height}p)`,
            height: metadata.height,
            videoUrl: `/uploads/${sourceFilename}`
        }
    ];

    try {
        for (const height of targetHeights.filter((target) => target < metadata.height)) {
            const filename = `${baseName}-${height}p.mp4`;
            const outputPath = path.join(path.dirname(sourcePath), filename);
            outputFiles.push(outputPath);

            await runBinary(getBinaryPath("ffmpeg"), [
                "-hide_banner",
                "-loglevel", "error",
                "-y",
                "-i", sourcePath,
                "-map", "0:v:0",
                "-map", "0:a?",
                "-vf", `scale=-2:${height}`,
                "-c:v", "libx264",
                "-preset", "veryfast",
                "-crf", "23",
                "-c:a", "aac",
                "-b:a", "128k",
                "-movflags", "+faststart",
                outputPath
            ]);

            qualityOptions.push({
                label: `${height}p`,
                height,
                videoUrl: `/uploads/${filename}`
            });
        }

        return { metadata, qualityOptions, outputFiles };
    } catch (error) {
        await Promise.all(outputFiles.map((filePath) => fs.promises.rm(filePath, { force: true })));
        throw error;
    }
};

module.exports = { createVideoRenditions };
