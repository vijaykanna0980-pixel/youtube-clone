const assert = require("node:assert/strict");
const {
    getActivePlan,
    getDailyQuota,
    isWithinDuplicateDownloadWindow
} = require("../services/downloadPolicy");

const now = new Date("2026-12-11T12:00:00.000Z");

assert.equal(
    getActivePlan({
        subscription: {
            plan: "gold",
            status: "active",
            expiresAt: new Date("2026-12-12T12:00:00.000Z")
        }
    }, now),
    "gold"
);

assert.equal(
    getActivePlan({
        subscription: {
            plan: "gold",
            status: "active",
            expiresAt: new Date("2026-12-11T11:59:59.000Z")
        }
    }, now),
    "free"
);

assert.equal(
    getActivePlan({
        subscription: {
            plan: "silver",
            status: "cancelled",
            expiresAt: new Date("2027-01-11T12:00:00.000Z")
        }
    }, now),
    "free"
);

const quota = getDailyQuota({
    downloadUsage: { day: "2026-12-11", count: 2 }
}, "silver", now);

assert.deepEqual(
    {
        plan: quota.plan,
        limit: quota.limit,
        used: quota.used,
        remaining: quota.remaining
    },
    { plan: "silver", limit: 5, used: 2, remaining: 3 }
);

const resetQuota = getDailyQuota({
    downloadUsage: { day: "2026-12-10", count: 5 }
}, "gold", now);

assert.equal(resetQuota.used, 0);
assert.equal(resetQuota.remaining, 10);

const exhaustedQuota = getDailyQuota({
    downloadUsage: { day: "2026-12-11", count: 1 }
}, "free", now);
assert.equal(exhaustedQuota.remaining, 0);

assert.equal(
    isWithinDuplicateDownloadWindow(new Date(now.getTime() - 24 * 60 * 60 * 1000), now),
    true
);
assert.equal(
    isWithinDuplicateDownloadWindow(new Date(now.getTime() - 24 * 60 * 60 * 1000 - 1), now),
    false
);
assert.equal(
    isWithinDuplicateDownloadWindow(new Date(now.getTime() + 1000), now),
    false
);

console.log("Download policy tests passed");
