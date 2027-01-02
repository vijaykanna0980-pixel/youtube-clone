const paidPlans = [
    {
        plan: "bronze",
        downloadsPerDay: 3,
        maxQuality: 720,
        premiumVideoRank: 1,
        features: [
            "3 downloads per day",
            "720p streaming",
            "Bronze premium videos",
            "Priority access to selected content"
        ]
    },
    {
        plan: "silver",
        downloadsPerDay: 5,
        maxQuality: 1080,
        premiumVideoRank: 2,
        features: [
            "5 downloads per day",
            "Full HD 1080p streaming",
            "Bronze and Silver premium videos",
            "Ad-free viewing",
            "Exclusive premium courses"
        ]
    },
    {
        plan: "gold",
        downloadsPerDay: 10,
        maxQuality: 2160,
        premiumVideoRank: 3,
        features: [
            "10 downloads per day",
            "Up to 4K streaming",
            "All premium videos and priority releases",
            "Ad-free viewing",
            "Exclusive premium courses",
            "Fastest available streaming"
        ]
    }
];

const billingPeriods = [
    { period: "monthly", months: 1, label: "Monthly" },
    { period: "quarterly", months: 3, label: "Quarterly" },
    { period: "yearly", months: 12, label: "Yearly" }
];

const defaultMonthlyPricesPaise = {
    bronze: 10000,
    silver: 20000,
    gold: 30000
};

const parseConfiguredAmount = (configuredPrice, key) => {
    if (configuredPrice === undefined || configuredPrice.trim() === "") return undefined;

    const amount = Number(configuredPrice);
    if (!Number.isSafeInteger(amount) || amount < 100) {
        throw new Error(`${key} must be at least 100 paise (INR 1.00)`);
    }
    return amount;
};

const getConfiguredAmount = (plan, period) => {
    const planKey = plan.toUpperCase();
    const periodKey = period.toUpperCase();
    const monthlyKey = `SUBSCRIPTION_${planKey}_MONTHLY_PRICE_PAISE`;
    const legacyMonthlyKey = `RAZORPAY_${planKey}_PRICE_PAISE`;
    const monthlyAmount = parseConfiguredAmount(
        process.env[monthlyKey] ?? process.env[legacyMonthlyKey],
        monthlyKey
    ) ?? defaultMonthlyPricesPaise[plan];

    if (period === "monthly") return monthlyAmount;

    const periodPriceKey = `SUBSCRIPTION_${planKey}_${periodKey}_PRICE_PAISE`;
    const legacyPeriodKey = `RAZORPAY_${planKey}_${periodKey}_PRICE_PAISE`;
    const periodAmount = parseConfiguredAmount(
        process.env[periodPriceKey] ?? process.env[legacyPeriodKey],
        periodPriceKey
    );
    if (periodAmount !== undefined) return periodAmount;

    const billingPeriod = billingPeriods.find((item) => item.period === period);
    if (!billingPeriod) {
        throw new Error(`Unsupported billing period: ${period}`);
    }

    return parseConfiguredAmount(
        String(monthlyAmount * billingPeriod.months),
        periodPriceKey
    );
};

const getPaymentConfig = () => {
    const upiVpa = (process.env.UPI_VPA || "").trim();
    const upiPayeeName = (process.env.UPI_PAYEE_NAME || "Vydelle").trim();
    const keyId = (process.env.RAZORPAY_KEY_ID || "").trim();
    const keySecret = (process.env.RAZORPAY_KEY_SECRET || "").trim();
    const razorpayEnabled = Boolean(keyId && keySecret);

    if (upiVpa && !/^[A-Za-z0-9._-]{2,256}@[A-Za-z0-9.-]{2,64}$/.test(upiVpa)) {
        throw new Error("UPI_VPA must be a valid UPI ID");
    }

    return {
        currency: "INR",
        keyId,
        keySecret,
        webhookSecret: process.env.RAZORPAY_WEBHOOK_SECRET || "",
        upiVpa,
        upiPayeeName,
        razorpayEnabled,
        plans: [
            {
                plan: "free",
                downloadsPerDay: 1,
                maxQuality: 480,
                premiumVideoRank: 0,
                features: [
                    "Selected free videos",
                    "480p streaming",
                    "1 download per day",
                    "Limited premium previews"
                ],
                periods: []
            },
            ...paidPlans.map((plan) => {
                const periods = billingPeriods.map((billingPeriod) => {
                    const amount = getConfiguredAmount(plan.plan, billingPeriod.period);
                    return {
                        ...billingPeriod,
                        amount,
                        checkoutEnabled: Boolean((upiVpa || razorpayEnabled) && amount)
                    };
                });
                return { ...plan, periods };
            })
        ]
    };
};

const getPlanRank = (plan) =>
    ({ free: 0, bronze: 1, silver: 2, gold: 3 })[plan] ?? 0;

const addBillingPeriod = (startDate, period) => {
    const definition = billingPeriods.find((item) => item.period === period);
    if (!definition) throw new Error("Unsupported billing period");

    const date = new Date(startDate);
    const dayOfMonth = date.getUTCDate();
    date.setUTCDate(1);
    date.setUTCMonth(date.getUTCMonth() + definition.months);
    const lastDayOfMonth = new Date(
        Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 0)
    ).getUTCDate();
    date.setUTCDate(Math.min(dayOfMonth, lastDayOfMonth));
    return date;
};

module.exports = {
    addBillingPeriod,
    billingPeriods,
    getPaymentConfig,
    getPlanRank
};
