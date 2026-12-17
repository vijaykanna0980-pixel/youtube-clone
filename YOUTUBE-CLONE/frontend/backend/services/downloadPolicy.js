const DAILY_DOWNLOAD_LIMITS = Object.freeze({
    free: 1,
    bronze: 3,
    silver: 5,
    gold: 10
});

const { getActivePlan } = require("./subscriptionPolicy");

const getUtcDayKey = (now = new Date()) => now.toISOString().slice(0, 10);

const getUtcDayReset = (now = new Date()) =>
    new Date(`${getUtcDayKey(now)}T00:00:00.000Z`).getTime() + 24 * 60 * 60 * 1000;

const getDailyQuota = (user, plan, now = new Date()) => {
    const day = getUtcDayKey(now);
    const used = user.downloadUsage?.day === day
        ? Number(user.downloadUsage.count || 0)
        : 0;
    const limit = DAILY_DOWNLOAD_LIMITS[plan];

    return {
        plan,
        limit,
        used,
        remaining: Math.max(0, limit - used),
        resetsAt: getUtcDayReset(now)
    };
};

module.exports = {
    DAILY_DOWNLOAD_LIMITS,
    getActivePlan,
    getDailyQuota,
    getUtcDayKey,
    getUtcDayReset
};
