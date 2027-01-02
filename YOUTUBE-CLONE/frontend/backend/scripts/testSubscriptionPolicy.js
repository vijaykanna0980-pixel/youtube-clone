const assert = require("node:assert/strict");
const {
    addBillingPeriod,
    getPaymentConfig,
    getPlanRank
} = require("../services/paymentConfig");
const {
    canAccessVideo,
    getActivePlan,
    getEffectiveSubscription
} = require("../services/subscriptionPolicy");
const {
    createMediaTicket,
    verifyMediaTicket
} = require("../services/mediaAccess");

const now = new Date("2026-12-15T12:00:00.000Z");
const activeGold = {
    plan: "gold",
    status: "active",
    expiresAt: new Date("2027-01-15T12:00:00.000Z")
};

assert.equal(getActivePlan({ subscription: activeGold }, now), "gold");
assert.equal(
    getEffectiveSubscription({
        plan: "free",
        status: "active",
        pendingPlan: {}
    }, now).pendingPlan,
    null
);
assert.equal(
    getActivePlan({
        subscription: { ...activeGold, expiresAt: new Date("2026-12-15T11:59:00Z") }
    }, now),
    "free"
);
assert.equal(
    canAccessVideo("bronze", { isPremium: true, minimumPlan: "silver" }),
    false
);
assert.equal(
    canAccessVideo("gold", { isPremium: true, minimumPlan: "silver" }),
    true
);
assert.equal(getPlanRank("gold") > getPlanRank("bronze"), true);

const scheduled = {
    ...activeGold,
    pendingPlan: {
        plan: "bronze",
        billingPeriod: "quarterly",
        startsAt: new Date("2027-01-15T12:00:00.000Z"),
        expiresAt: new Date("2027-04-15T12:00:00.000Z"),
        paymentId: "pay_scheduled"
    }
};
assert.equal(getEffectiveSubscription(scheduled, now).plan, "gold");
assert.equal(
    getEffectiveSubscription(scheduled, new Date("2027-01-15T12:00:00.000Z")).plan,
    "bronze"
);
assert.equal(
    getEffectiveSubscription({
        ...scheduled,
        pendingPlan: {
            ...scheduled.pendingPlan,
            startsAt: new Date("2027-01-15T12:00:00.000Z"),
            expiresAt: new Date("2027-04-15T12:00:00.000Z")
        }
    }, new Date("2027-04-16T12:00:00.000Z")).plan,
    "free"
);

assert.equal(
    addBillingPeriod(new Date("2027-01-31T12:00:00.000Z"), "monthly").toISOString(),
    "2027-02-28T12:00:00.000Z"
);
assert.equal(
    addBillingPeriod(new Date("2026-12-15T12:00:00.000Z"), "quarterly").toISOString(),
    "2027-03-15T12:00:00.000Z"
);

const ticketInput = {
    uid: "user-123",
    videoId: "507f1f77bcf86cd799439011",
    filename: "premium-720p.mp4"
};
const ticket = createMediaTicket(ticketInput, now.getTime());
assert.equal(
    verifyMediaTicket(ticket, ticketInput, now.getTime()).uid,
    ticketInput.uid
);
assert.equal(
    verifyMediaTicket(ticket, { ...ticketInput, filename: "other.mp4" }, now.getTime()),
    null
);
assert.equal(
    verifyMediaTicket(ticket, ticketInput, now.getTime() + 13 * 60 * 60 * 1000),
    null
);

const priceKeys = [
    "UPI_VPA",
    "UPI_PAYEE_NAME",
    ...["BRONZE", "SILVER", "GOLD"].flatMap((plan) =>
        ["MONTHLY", "QUARTERLY", "YEARLY"].map(
            (period) => `SUBSCRIPTION_${plan}_${period}_PRICE_PAISE`
        )
    ),
    "RAZORPAY_KEY_ID",
    "RAZORPAY_KEY_SECRET",
    "RAZORPAY_BRONZE_PRICE_PAISE",
    "RAZORPAY_SILVER_PRICE_PAISE",
    "RAZORPAY_GOLD_PRICE_PAISE",
    ...["BRONZE", "SILVER", "GOLD"].flatMap((plan) =>
        ["MONTHLY", "QUARTERLY", "YEARLY"].map(
            (period) => `RAZORPAY_${plan}_${period}_PRICE_PAISE`
        )
    )
];
const previousValues = Object.fromEntries(
    priceKeys.map((key) => [key, process.env[key]])
);
priceKeys.forEach((key) => {
    process.env[key] = "";
});
process.env.SUBSCRIPTION_BRONZE_MONTHLY_PRICE_PAISE = "9900";
const noUpiPlan = getPaymentConfig().plans
    .find((plan) => plan.plan === "bronze")
    .periods.find((period) => period.period === "monthly");
assert.equal(noUpiPlan.checkoutEnabled, false);
process.env.RAZORPAY_KEY_ID = "rzp_test_public";
process.env.RAZORPAY_KEY_SECRET = "test-secret";
const razorpayConfig = getPaymentConfig();
assert.equal(razorpayConfig.razorpayEnabled, true);
assert.equal(
    razorpayConfig.plans.find((plan) => plan.plan === "bronze")
        .periods.find((period) => period.period === "monthly").checkoutEnabled,
    true
);
process.env.UPI_VPA = "merchant@example";
const configuredPlans = getPaymentConfig().plans;
const bronzeMonthly = configuredPlans
    .find((plan) => plan.plan === "bronze")
    .periods.find((period) => period.period === "monthly");
assert.equal(bronzeMonthly.amount, 9900);
assert.equal(bronzeMonthly.checkoutEnabled, true);
assert.equal(
    configuredPlans.find((plan) => plan.plan === "silver")
        .periods.find((period) => period.period === "monthly").amount,
    20000
);
assert.equal(
    configuredPlans.find((plan) => plan.plan === "silver")
        .periods.find((period) => period.period === "monthly").checkoutEnabled,
    true
);
assert.equal(
    configuredPlans.find((plan) => plan.plan === "gold")
        .periods.find((period) => period.period === "monthly").amount,
    30000
);
assert.equal(
    configuredPlans.find((plan) => plan.plan === "bronze")
        .periods.find((period) => period.period === "quarterly").amount,
    29700
);
assert.equal(
    configuredPlans.find((plan) => plan.plan === "bronze")
        .periods.find((period) => period.period === "yearly").amount,
    118800
);
priceKeys.forEach((key) => {
    if (previousValues[key] === undefined) delete process.env[key];
    else process.env[key] = previousValues[key];
});

console.log("Subscription policy tests passed");
