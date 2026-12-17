const User = require("../models/user");
const { getPlanRank } = require("./paymentConfig");

const getEffectiveSubscription = (subscription = {}, now = new Date()) => {
    const pendingPlan = subscription.pendingPlan?.plan
        ? subscription.pendingPlan
        : null;
    const pendingStartsAt = pendingPlan?.startsAt
        ? new Date(pendingPlan.startsAt)
        : null;
    if (pendingStartsAt && pendingStartsAt <= now) {
        const pendingExpiry = pendingPlan.expiresAt
            ? new Date(pendingPlan.expiresAt)
            : null;
        if (!pendingExpiry || Number.isNaN(pendingExpiry.getTime()) || pendingExpiry <= now) {
            return {
                plan: "free",
                status: "active",
                billingPeriod: null,
                expiresAt: null,
                lastPaymentAt: subscription.lastPaymentAt,
                lastPaymentId: pendingPlan.paymentId || subscription.lastPaymentId,
                renewalEnabled: false,
                cancelAtPeriodEnd: false,
                pendingPlan: null
            };
        }

        return {
            plan: pendingPlan.plan,
            status: "active",
            billingPeriod: pendingPlan.billingPeriod,
            expiresAt: pendingExpiry,
            lastPaymentAt: subscription.lastPaymentAt,
            lastPaymentId: pendingPlan.paymentId || subscription.lastPaymentId,
            renewalEnabled: false,
            cancelAtPeriodEnd: false,
            pendingPlan: null
        };
    }

    const expiry = subscription.expiresAt ? new Date(subscription.expiresAt) : null;
    if (
        subscription.plan !== "free" &&
        (
            subscription.status !== "active" ||
            !expiry ||
            Number.isNaN(expiry.getTime()) ||
            expiry <= now
        )
    ) {
        return {
            plan: "free",
            status: "active",
            billingPeriod: null,
            expiresAt: null,
            lastPaymentAt: subscription.lastPaymentAt,
            lastPaymentId: subscription.lastPaymentId,
            renewalEnabled: false,
            cancelAtPeriodEnd: false,
            pendingPlan: null
        };
    }

    const storedSubscription = typeof subscription.toObject === "function"
        ? subscription.toObject()
        : subscription;

    return {
        ...storedSubscription,
        plan: subscription.plan || "free",
        pendingPlan
    };
};

const getActivePlan = (user, now = new Date()) =>
    getEffectiveSubscription(user?.subscription || {}, now).plan || "free";

const canAccessVideo = (plan, video) =>
    !video.isPremium || getPlanRank(plan) >= getPlanRank(video.minimumPlan || "bronze");

const reconcileUserSubscription = async (user, now = new Date()) => {
    const effective = getEffectiveSubscription(user.subscription || {}, now);
    const currentPlan = user.subscription?.plan || "free";
    const pendingPlan = user.subscription?.pendingPlan;
    const pendingHasStarted = pendingPlan?.startsAt &&
        new Date(pendingPlan.startsAt) <= now;
    const expired = currentPlan !== "free" &&
        (user.subscription?.status !== "active" ||
            !user.subscription?.expiresAt ||
            new Date(user.subscription.expiresAt) <= now);

    if (pendingHasStarted || expired) {
        user.subscription = effective;
        await user.save();
    }

    return user;
};

const reconcileExpiredSubscriptions = async (now = new Date()) => {
    const users = await User.find({
        $or: [
            {
                "subscription.plan": { $ne: "free" },
                "subscription.expiresAt": { $lte: now }
            },
            { "subscription.pendingPlan.startsAt": { $lte: now } }
        ]
    });

    for (const user of users) {
        await reconcileUserSubscription(user, now);
    }

    return users.length;
};

module.exports = {
    canAccessVideo,
    getActivePlan,
    getEffectiveSubscription,
    reconcileExpiredSubscriptions,
    reconcileUserSubscription
};
