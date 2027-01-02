const fs = require("fs");
const path = require("path");

const Download = require("../models/Download");
const User = require("../models/user");
const Video = require("../models/Video");
const { getPaymentConfig } = require("../services/paymentConfig");
const { canAccessVideo } = require("../services/subscriptionPolicy");
const {
    getActivePlan,
    getDailyQuota,
    getUtcDayKey,
    isWithinDuplicateDownloadWindow
} = require("../services/downloadPolicy");
const { getLocalVideoPath } = require("../services/videoStorage");

const getBrowser = (userAgent) => {
    if (/Edg\//i.test(userAgent)) return "Edge";
    if (/OPR\/|Opera/i.test(userAgent)) return "Opera";
    if (/Firefox\//i.test(userAgent)) return "Firefox";
    if (/Chrome\//i.test(userAgent) && !/Chromium\//i.test(userAgent)) return "Chrome";
    if (/Safari\//i.test(userAgent) && !/Chrome\//i.test(userAgent)) return "Safari";
    return "Unknown";
};

const getDeviceInformation = (req, userAgent) => {
    const platform = req.get("sec-ch-ua-platform");
    if (platform) return platform.slice(0, 100);

    if (/iPad|iPhone|Android/i.test(userAgent)) return "Mobile device";
    if (/Windows/i.test(userAgent)) return "Windows";
    if (/Macintosh|Mac OS/i.test(userAgent)) return "macOS";
    if (/Linux/i.test(userAgent)) return "Linux";
    return "Unknown";
};

const getRequestAuditData = (req) => {
    const userAgent = String(req.get("user-agent") || "Unknown").slice(0, 500);
    return {
        ipAddress: String(req.ip || "").slice(0, 64),
        deviceInformation: getDeviceInformation(req, userAgent),
        browser: getBrowser(userAgent)
    };
};

const getDownloads = async (req, res) => {
    try {
        const user = await User.findOne({ firebaseUid: req.user.uid });
        if (!user) {
            return res.status(404).json({ message: "User profile not found" });
        }

        const now = new Date();
        const plan = getActivePlan(user, now);
        const quota = getDailyQuota(user, plan, now);
        const downloads = await Download.find({ userId: user._id })
            .sort({ downloadedAt: -1 })
            .lean();

        res.json({ downloads, quota });
    } catch (error) {
        console.error("Unable to load download history:", error);
        res.status(500).json({ message: "Unable to load download history" });
    }
};

const deleteDownload = async (req, res) => {
    try {
        const user = await User.findOne({ firebaseUid: req.user.uid });
        if (!user) {
            return res.status(404).json({ message: "User profile not found" });
        }

        const deleted = await Download.findOneAndDelete({
            _id: req.params.downloadId,
            userId: user._id
        });

        if (!deleted) {
            return res.status(404).json({ message: "Download history item not found" });
        }

        res.json({ message: "Download removed from history" });
    } catch (error) {
        console.error("Unable to delete download history:", error);
        res.status(500).json({ message: "Unable to delete download history" });
    }
};

const clearDownloads = async (req, res) => {
    try {
        const user = await User.findOne({ firebaseUid: req.user.uid });
        if (!user) {
            return res.status(404).json({ message: "User profile not found" });
        }

        await Download.deleteMany({ userId: user._id });
        res.json({ message: "Download history cleared" });
    } catch (error) {
        console.error("Unable to clear download history:", error);
        res.status(500).json({ message: "Unable to clear download history" });
    }
};

const startDownload = async (req, res) => {
    let downloadRecord;
    let countedAgainstQuota = false;
    let reservationDay = "";
    let reservationUserId = null;

    try {
        let user = await User.findOne({ firebaseUid: req.user.uid });
        if (!user) {
            return res.status(404).json({ message: "User profile not found" });
        }

        const video = await Video.findById(req.params.videoId);
        if (!video) {
            return res.status(404).json({ message: "Video not found" });
        }

        const now = new Date();
        user = await User.findById(user._id);
        if (!user) {
            return res.status(404).json({ message: "User profile not found" });
        }
        const plan = getActivePlan(user, now);
        if (!canAccessVideo(plan, video)) {
            return res.status(403).json({
                message: "Your subscription does not allow downloading this video",
                requiredPlan: video.minimumPlan
            });
        }

        const quality = String(req.body?.quality || "Original");
        const qualityOptions = video.qualityOptions?.length
            ? video.qualityOptions
            : video.sourceHeight
                ? [{
                    label: "Original",
                    videoUrl: video.videoUrl,
                    height: video.sourceHeight
                }]
                : [];
        if (!qualityOptions.length) {
            return res.status(409).json({
                message: "This video's quality metadata is missing. Prepare its renditions before downloading."
            });
        }
        const selectedQuality = qualityOptions.find((option) => option.label === quality);
        if (!selectedQuality) {
            return res.status(400).json({ message: "Selected video quality is unavailable" });
        }
        const planDetails = getPaymentConfig().plans.find((item) => item.plan === plan);
        if (selectedQuality.height > planDetails.maxQuality) {
            return res.status(403).json({
                message: `Your ${plan} plan supports downloads up to ${planDetails.maxQuality}p`
            });
        }

        const quota = getDailyQuota(user, plan, now);
        const auditData = getRequestAuditData(req);
        const previousCompletedDownload = await Download.findOne({
            userId: user._id,
            videoId: video._id,
            status: "completed"
        }).sort({ downloadedAt: -1 }).select("downloadedAt").lean();
        const isRepeatDownload = isWithinDuplicateDownloadWindow(
            previousCompletedDownload?.downloadedAt,
            now
        );

        const filePath = getLocalVideoPath(selectedQuality.videoUrl);
        let fileStats;
        try {
            if (!filePath) throw new Error("Video file is not available for download");
            fileStats = await fs.promises.stat(filePath);
            if (!fileStats.isFile()) throw new Error("Video file is not available for download");
        } catch {
            await Download.create({
                userId: user._id,
                videoId: video._id,
                videoTitle: video.title,
                thumbnailUrl: video.thumbnailUrl,
                downloadedAt: now,
                status: "failed",
                failureReason: "VIDEO_FILE_UNAVAILABLE",
                planUsed: plan,
                quality: selectedQuality.label,
                isDuplicate: isRepeatDownload,
                ...auditData
            });
            return res.status(404).json({ message: "Video file is not available for download" });
        }

        if (quota.remaining <= 0 && !isRepeatDownload) {
            await Download.create({
                userId: user._id,
                videoId: video._id,
                videoTitle: video.title,
                thumbnailUrl: video.thumbnailUrl,
                downloadedAt: now,
                status: "rejected",
                failureReason: "DAILY_QUOTA_EXCEEDED",
                fileSizeBytes: fileStats.size,
                planUsed: plan,
                quality: selectedQuality.label,
                isDuplicate: isRepeatDownload,
                countedAgainstQuota: false,
                ...auditData
            });
            return res.status(429).json({
                message: "Your daily download limit has been reached",
                quota
            });
        }

        downloadRecord = await Download.create({
            userId: user._id,
            videoId: video._id,
            videoTitle: video.title,
            thumbnailUrl: video.thumbnailUrl,
            downloadedAt: now,
            status: "pending",
            fileSizeBytes: fileStats.size,
            planUsed: plan,
            quality: selectedQuality.label,
            isDuplicate: isRepeatDownload,
            ...auditData
        });

        const day = getUtcDayKey(now);
        if (!isRepeatDownload) {
            const reservedUser = await User.findOneAndUpdate(
                {
                    _id: user._id,
                    $or: [
                        { "downloadUsage.day": { $ne: day } },
                        {
                            "downloadUsage.day": day,
                            "downloadUsage.count": { $lt: quota.limit }
                        }
                    ]
                },
                [
                    {
                        $set: {
                            downloadUsage: {
                                day,
                                count: {
                                    $cond: [
                                        { $eq: ["$downloadUsage.day", day] },
                                        { $add: [{ $ifNull: ["$downloadUsage.count", 0] }, 1] },
                                        1
                                    ]
                                }
                            }
                        }
                    }
                ],
                { new: true, updatePipeline: true }
            );

            if (reservedUser) {
                countedAgainstQuota = true;
                reservationDay = day;
                reservationUserId = user._id;
                await Download.updateOne(
                    { _id: downloadRecord._id },
                    { $set: { countedAgainstQuota: true } }
                );
            } else {
                const latestUser = await User.findById(user._id).lean();

                await Download.updateOne(
                    { _id: downloadRecord._id },
                    {
                        $set: {
                            status: "rejected",
                            failureReason: "DAILY_QUOTA_EXCEEDED"
                        }
                    }
                );
                const freshPlan = latestUser ? getActivePlan(latestUser, now) : "free";
                const freshQuota = latestUser
                    ? getDailyQuota(latestUser, freshPlan, now)
                    : quota;
                return res.status(429).json({
                    message: "Your daily download limit has been reached",
                    quota: freshQuota
                });
            }
        }

        const finalize = async (status, failureReason = "") => {
            try {
                const updated = await Download.updateOne(
                    { _id: downloadRecord._id, status: "pending" },
                    { $set: { status, failureReason } }
                );
                if (updated.matchedCount === 0) return;

                if (status === "failed" && countedAgainstQuota) {
                    await User.findOneAndUpdate(
                        {
                            _id: user._id,
                            "downloadUsage.day": day,
                            "downloadUsage.count": { $gt: 0 }
                        },
                        [
                            {
                                $set: {
                                    downloadUsage: {
                                        day,
                                        count: {
                                            $max: [
                                                { $subtract: [{ $ifNull: ["$downloadUsage.count", 1] }, 1] },
                                                0
                                            ]
                                        }
                                    }
                                }
                            }
                        ],
                        { updatePipeline: true }
                    );
                }
            } catch (error) {
                console.error("Unable to update download status:", error);
            }
        };

        res.once("close", () => {
            if (!res.writableEnded) {
                finalize("failed", "TRANSFER_INTERRUPTED");
            }
        });

        const extension = path.extname(filePath) || ".mp4";
        res.download(filePath, `${video.title.replace(/[\\/:*?"<>|]/g, "_")}${extension}`, async (error) => {
            if (error) {
                await finalize("failed", "TRANSFER_FAILED");
                if (!res.headersSent) {
                    res.status(500).json({ message: "Video download failed" });
                } else if (!res.destroyed) {
                    res.destroy(error);
                }
                return;
            }

            await finalize("completed");
        });
    } catch (error) {
        console.error("Unable to start video download:", error);
        if (downloadRecord) {
            await Download.updateOne(
                { _id: downloadRecord._id, status: "pending" },
                { $set: { status: "failed", failureReason: "DOWNLOAD_ERROR" } }
            ).catch((updateError) => {
                console.error("Unable to record failed download:", updateError);
            });

            if (countedAgainstQuota && reservationUserId) {
                await User.findOneAndUpdate(
                    {
                        _id: reservationUserId,
                        "downloadUsage.day": reservationDay,
                        "downloadUsage.count": { $gt: 0 }
                    },
                    [
                        {
                            $set: {
                                downloadUsage: {
                                    day: reservationDay,
                                    count: {
                                        $max: [
                                            { $subtract: [{ $ifNull: ["$downloadUsage.count", 1] }, 1] },
                                            0
                                        ]
                                    }
                                }
                            }
                        }
                    ],
                    { updatePipeline: true }
                ).catch((refundError) => {
                    console.error("Unable to refund failed download quota:", refundError);
                });
            }
        }

        if (!res.headersSent) {
            res.status(500).json({ message: "Unable to start video download" });
        }
    }
};

module.exports = {
    getDownloads,
    startDownload,
    deleteDownload,
    clearDownloads
};
