const crypto = require("crypto");
const Razorpay = require("razorpay");

const Payment = require("../models/Payment");
const User = require("../models/user");
const {
    addBillingPeriod,
    billingPeriods,
    getPaymentConfig,
    getPlanRank
} = require("../services/paymentConfig");
const {
    getEffectiveSubscription,
    reconcileUserSubscription
} = require("../services/subscriptionPolicy");
const { sendSubscriptionReceipt } = require("../services/subscriptionEmail");

const PAID_PLANS = new Set(["bronze", "silver", "gold"]);

const getGateway = (config) => {
    if (!config.keyId || !config.keySecret) return null;
    return new Razorpay({
        key_id: config.keyId,
        key_secret: config.keySecret
    });
};

const verifyHexSignature = (value, secret, message) => {
    if (typeof value !== "string" || !/^[a-f0-9]{64}$/i.test(value)) {
        return false;
    }

    const expected = crypto.createHmac("sha256", secret).update(message).digest();
    const actual = Buffer.from(value, "hex");
    return actual.length === expected.length && crypto.timingSafeEqual(actual, expected);
};

const getPlans = (req, res) => {
    try {
        const config = getPaymentConfig();
        res.json({
            currency: config.currency,
            paymentMethods: {
                upiManual: Boolean(config.upiVpa),
                razorpay: config.razorpayEnabled,
                razorpayKeyId: config.razorpayEnabled ? config.keyId : ""
            },
            plans: config.plans
        });
    } catch (error) {
        console.error("Unable to load payment plans:", error);
        res.status(500).json({ message: "Payment plan configuration is invalid" });
    }
};

const getSubscriptionDashboard = async (req, res) => {
    try {
        let user = await User.findOne({ firebaseUid: req.user.uid });
        if (!user) {
            return res.status(404).json({ message: "User profile not found" });
        }

        user = await reconcileUserSubscription(user);
        const effectiveSubscription = getEffectiveSubscription(user.subscription);
        const payments = await Payment.find({ userId: user._id })
            .sort({ createdAt: -1 })
            .select(
                "plan billingPeriod changeType renewalPolicy invoiceNumber orderId paymentId lastAttemptPaymentId utr utrSubmittedAt amount currency status failureReason paymentMethod paidAt startsAt expiresAt receiptEmailStatus receiptSentAt createdAt"
            )
            .lean();

        res.json({
            subscription: effectiveSubscription,
            billingHistory: payments,
            renewalPolicy: "manual"
        });
    } catch (error) {
        console.error("Unable to load subscription dashboard:", error);
        res.status(500).json({ message: "Unable to load subscription dashboard" });
    }
};

const createOrder = async (req, res) => {
    const plan = String(req.body?.plan || "").toLowerCase();
    const billingPeriod = String(req.body?.billingPeriod || "").toLowerCase();
    const paymentMethod = String(req.body?.paymentMethod || "upi_manual");
    if (!PAID_PLANS.has(plan)) {
        return res.status(400).json({ message: "Select a valid paid plan" });
    }
    if (!billingPeriods.some((item) => item.period === billingPeriod)) {
        return res.status(400).json({ message: "Select a valid billing period" });
    }

    try {
        let user = await User.findOne({ firebaseUid: req.user.uid });
        if (!user) {
            return res.status(404).json({ message: "User profile not found" });
        }
        user = await reconcileUserSubscription(user);
        if (user.subscription?.pendingPlan?.startsAt) {
            return res.status(409).json({
                message: "A paid plan change is already scheduled. Wait for it to take effect before purchasing another plan."
            });
        }

        const config = getPaymentConfig();
        if (!["upi_manual", "razorpay"].includes(paymentMethod)) {
            return res.status(400).json({ message: "Select a supported payment method" });
        }
        const selectedPlan = config.plans.find((item) => item.plan === plan);
        const selectedPeriod = selectedPlan?.periods.find(
            (item) => item.period === billingPeriod
        );
        if (!selectedPeriod?.amount) {
            return res.status(503).json({
                message: "This plan and billing period are not configured for checkout"
            });
        }

        if (paymentMethod === "upi_manual" && !config.upiVpa) {
            return res.status(503).json({
                message: "Manual UPI payments are not configured on the server"
            });
        }
        if (paymentMethod === "razorpay" && !config.razorpayEnabled) {
            return res.status(503).json({
                message: "Razorpay checkout is not configured on the server"
            });
        }

        const currentPlan = user.subscription?.plan || "free";
        const currentRank = getPlanRank(currentPlan);
        const selectedRank = getPlanRank(plan);
        const changeType = currentPlan === "free"
            ? "new"
            : currentRank === selectedRank
                ? "renewal"
                : selectedRank > currentRank
                    ? "upgrade"
                    : "downgrade";
        const invoiceNumber = `MT-${new Date().toISOString().slice(0, 10).replace(/-/g, "")}-${crypto.randomBytes(4).toString("hex").toUpperCase()}`;
        const gatewayOrder = paymentMethod === "razorpay"
            ? await getGateway(config).orders.create({
                amount: selectedPeriod.amount,
                currency: config.currency,
                receipt: invoiceNumber,
                notes: {
                    firebaseUid: req.user.uid,
                    plan,
                    billingPeriod
                }
            })
            : null;
        const orderId = gatewayOrder?.id || `UPI-${crypto.randomUUID()}`;

        await Payment.create({
            userId: user._id,
            plan,
            billingPeriod,
            changeType,
            renewalPolicy: "manual",
            invoiceNumber,
            orderId,
            amount: selectedPeriod.amount,
            currency: config.currency,
            paymentMethod
        });

        if (paymentMethod === "razorpay") {
            return res.status(201).json({
                paymentMethod,
                orderId,
                amount: selectedPeriod.amount,
                currency: config.currency,
                keyId: config.keyId,
                invoiceNumber,
                plan,
                billingPeriod
            });
        }

        const paymentLink = new URLSearchParams({
            pa: config.upiVpa,
            pn: config.upiPayeeName,
            am: (selectedPeriod.amount / 100).toFixed(2),
            cu: config.currency,
            tn: invoiceNumber,
            tr: orderId
        });
        const paymentQuery = paymentLink.toString();
        res.status(201).json({
            paymentMethod,
            orderId,
            amount: selectedPeriod.amount,
            currency: config.currency,
            upiVpa: config.upiVpa,
            payeeName: config.upiPayeeName,
            googlePayLink: `tez://upi/pay?${paymentQuery}`,
            upiLink: `upi://pay?${paymentQuery}`,
            invoiceNumber,
            plan,
            billingPeriod
        });
    } catch (error) {
        console.error("Unable to create payment order:", error);
        res.status(500).json({ message: "Unable to start checkout" });
    }
};

const submitManualPaymentReference = async (req, res) => {
    const orderId = String(req.params.orderId || "");
    const utr = String(req.body?.utr || "").trim().toUpperCase();
    if (!/^[A-Z0-9]{8,40}$/.test(utr)) {
        return res.status(400).json({ message: "Enter a valid UPI transaction reference (8–40 letters or digits)." });
    }

    try {
        const user = await User.findOne({ firebaseUid: req.user.uid });
        if (!user) return res.status(404).json({ message: "User profile not found" });
        const payment = await Payment.findOneAndUpdate(
            { orderId, userId: user._id, paymentMethod: "upi_manual", status: "pending" },
            { $set: { utr, utrSubmittedAt: new Date(), status: "awaiting_review" } },
            { new: true, runValidators: true }
        );
        if (!payment) {
            const existing = await Payment.findOne({
                orderId,
                userId: user._id,
                paymentMethod: "upi_manual"
            });
            if (!existing) return res.status(404).json({ message: "UPI payment request not found" });
            if (existing.status === "awaiting_review" && existing.utr === utr) {
                return res.json({ message: "Your UPI reference is already awaiting review." });
            }
            return res.status(409).json({ message: "This payment request can no longer be submitted." });
        }
        return res.json({ message: "UPI reference submitted. Your subscription will activate after admin verification." });
    } catch (error) {
        if (error.code === 11000) {
            return res.status(409).json({ message: "This UPI transaction reference was already submitted." });
        }
        console.error("Unable to submit manual UPI payment reference:", error);
        return res.status(500).json({ message: "Unable to submit the UPI transaction reference" });
    }
};

const getPendingManualPayments = async (req, res) => {
    try {
        const payments = await Payment.find({
            paymentMethod: "upi_manual",
            status: "awaiting_review"
        })
            .populate("userId", "name email")
            .sort({ utrSubmittedAt: 1 })
            .select("userId plan billingPeriod invoiceNumber orderId utr utrSubmittedAt amount currency createdAt")
            .lean();
        res.json({ payments });
    } catch (error) {
        console.error("Unable to load UPI payment requests:", error);
        res.status(500).json({ message: "Unable to load UPI payment requests" });
    }
};

const activateSubscription = async (payment, providerPayment, reviewerUid = "") => {
    const paidAt = new Date();
    const claimedPayment = await Payment.findOneAndUpdate(
        {
            _id: payment._id,
            status: reviewerUid
                ? "awaiting_review"
                : { $in: ["pending", "awaiting_review", "failed", "cancelled", "paid"] },
            $or: [{ paymentId: { $exists: false } }, { paymentId: providerPayment.id }]
        },
        {
            $set: {
                status: "paid",
                paymentId: providerPayment.id,
                paymentMethod: providerPayment.method || "",
                paidAt: payment.paidAt || paidAt,
                failureReason: "",
                ...(reviewerUid ? { reviewedBy: reviewerUid, reviewedAt: paidAt } : {})
            }
        },
        { new: true }
    );

    if (!claimedPayment || claimedPayment.paymentId !== providerPayment.id) {
        throw new Error("This order has already been completed by another payment");
    }

    const user = await User.findById(claimedPayment.userId);
    if (!user) throw new Error("Payment user profile no longer exists");

    const alreadyApplied = user.subscription?.lastPaymentId === claimedPayment.paymentId ||
        user.subscription?.pendingPlan?.paymentId === claimedPayment.paymentId;
    if (
        claimedPayment.startsAt &&
        claimedPayment.expiresAt &&
        alreadyApplied
    ) {
        await sendSubscriptionReceipt(claimedPayment, user);
        return { payment: claimedPayment, user };
    }

    const currentSubscription = getEffectiveSubscription(user.subscription);
    const activeExpiry = currentSubscription.expiresAt
        ? new Date(currentSubscription.expiresAt)
        : null;
    const now = new Date();
    const isActive = currentSubscription.plan !== "free" &&
        currentSubscription.status === "active" &&
        activeExpiry &&
        activeExpiry > now;
    const currentRank = getPlanRank(currentSubscription.plan);
    const selectedRank = getPlanRank(claimedPayment.plan);
    const isDeferredDowngrade = isActive && selectedRank < currentRank;
    const startsAt = isDeferredDowngrade || (isActive && selectedRank === currentRank)
        ? activeExpiry
        : now;
    const expiresAt = addBillingPeriod(startsAt, claimedPayment.billingPeriod);

    await Payment.updateOne(
        { _id: claimedPayment._id },
        { $set: { startsAt, expiresAt } }
    );

    const lastPaymentAt = user.subscription?.lastPaymentAt;
    if (lastPaymentAt && new Date(lastPaymentAt) > paidAt) {
        throw new Error("A newer subscription payment has already been applied");
    }

    if (isDeferredDowngrade) {
        user.subscription.set({
            lastPaymentAt: claimedPayment.paidAt,
            lastPaymentId: claimedPayment.paymentId,
            pendingPlan: {
                plan: claimedPayment.plan,
                billingPeriod: claimedPayment.billingPeriod,
                startsAt,
                expiresAt,
                paymentId: claimedPayment.paymentId
            }
        });
    } else {
        user.subscription.set({
            plan: claimedPayment.plan,
            status: "active",
            expiresAt,
            billingPeriod: claimedPayment.billingPeriod,
            lastPaymentAt: claimedPayment.paidAt,
            lastPaymentId: claimedPayment.paymentId,
            renewalEnabled: false,
            cancelAtPeriodEnd: false,
            pendingPlan: undefined
        });
    }
    await user.save();

    const finalPayment = await Payment.findById(claimedPayment._id);
    await sendSubscriptionReceipt(finalPayment, user);
    return { payment: finalPayment, user };
};

const reviewManualPayment = async (req, res) => {
    const decision = req.body?.decision;
    if (!["approve", "reject"].includes(decision)) {
        return res.status(400).json({ message: "Decision must be approve or reject" });
    }

    try {
        const payment = await Payment.findOne({
            orderId: req.params.orderId,
            paymentMethod: "upi_manual",
            status: "awaiting_review"
        });
        if (!payment) return res.status(404).json({ message: "Pending UPI request not found" });

        if (decision === "reject") {
            const rejected = await Payment.findOneAndUpdate(
                { _id: payment._id, status: "awaiting_review" },
                {
                    $set: {
                        status: "failed",
                        failureReason: String(req.body?.reason || "UPI payment could not be verified").slice(0, 250),
                        reviewedBy: req.user.uid,
                        reviewedAt: new Date()
                    }
                },
                { new: true }
            );
            if (!rejected) return res.status(409).json({ message: "This payment request has already been reviewed" });
            return res.json({ message: "UPI payment request rejected" });
        }

        const activation = await activateSubscription(
            payment,
            { id: payment.utr, method: "upi_manual" },
            req.user.uid
        );
        return res.json({
            message: "UPI payment verified and subscription activated",
            invoiceNumber: activation.payment.invoiceNumber,
            subscription: getEffectiveSubscription(activation.user.subscription)
        });
    } catch (error) {
        console.error("Unable to review manual UPI payment:", error);
        return res.status(error.message.includes("already been completed") ? 409 : 500).json({
            message: error.message.includes("already been completed")
                ? error.message
                : "Unable to review UPI payment"
        });
    }
};

const verifyPayment = async (req, res) => {
    const { orderId, paymentId, signature } = req.body || {};
    if (
        typeof orderId !== "string" ||
        typeof paymentId !== "string" ||
        typeof signature !== "string"
    ) {
        return res.status(400).json({ message: "Payment verification details are required" });
    }

    try {
        const user = await User.findOne({ firebaseUid: req.user.uid });
        if (!user) {
            return res.status(404).json({ message: "User profile not found" });
        }

        const payment = await Payment.findOne({ orderId, userId: user._id });
        if (!payment) {
            return res.status(404).json({ message: "Payment order not found" });
        }
        if (payment.paymentMethod === "upi_manual") {
            return res.status(400).json({ message: "Manual UPI payments must be approved by an administrator" });
        }

        const config = getPaymentConfig();
        if (!config.keySecret) {
            return res.status(503).json({ message: "Payment verification is not configured" });
        }

        if (!verifyHexSignature(signature, config.keySecret, `${orderId}|${paymentId}`)) {
            return res.status(400).json({ message: "Payment signature is invalid" });
        }

        const gateway = getGateway(config);
        if (!gateway) {
            return res.status(503).json({ message: "Payment verification is not configured" });
        }

        const providerPayment = await gateway.payments.fetch(paymentId);
        if (
            providerPayment.order_id !== orderId ||
            providerPayment.amount !== payment.amount ||
            providerPayment.currency !== payment.currency ||
            providerPayment.status !== "captured"
        ) {
            return res.status(400).json({ message: "Payment has not been captured successfully" });
        }

        if (payment.status === "paid" && payment.paymentId !== paymentId) {
            return res.status(409).json({ message: "This order has already been paid" });
        }

        const activation = await activateSubscription(payment, providerPayment);
        res.json({
            message: "Payment verified and subscription activated",
            subscription: getEffectiveSubscription(activation.user.subscription),
            invoiceNumber: activation.payment.invoiceNumber,
            receiptEmailStatus: activation.payment.receiptEmailStatus
        });
    } catch (error) {
        console.error("Unable to verify payment:", error);
        res.status(error.message.includes("already been completed") ? 409 : 500).json({
            message: error.message.includes("already been completed")
                ? error.message
                : "Unable to verify payment"
        });
    }
};

const updatePaymentStatus = async (req, res) => {
    const status = req.body?.status;
    if (!["failed", "cancelled"].includes(status)) {
        return res.status(400).json({ message: "Payment status must be failed or cancelled" });
    }

    try {
        const user = await User.findOne({ firebaseUid: req.user.uid });
        if (!user) return res.status(404).json({ message: "User profile not found" });

        const payment = await Payment.findOneAndUpdate(
            { orderId: req.params.orderId, userId: user._id, status: "pending" },
            {
                $set: {
                    status,
                    failureReason: String(req.body?.reason || "").slice(0, 250),
                    lastAttemptPaymentId: String(req.body?.attemptPaymentId || "").slice(0, 100)
                }
            },
            { new: true }
        );
        if (!payment) {
            const existing = await Payment.findOne({
                orderId: req.params.orderId,
                userId: user._id
            });
            if (!existing) return res.status(404).json({ message: "Payment order not found" });
            if (existing.status === "paid") {
                return res.status(409).json({ message: "A verified payment cannot be changed" });
            }
            if (existing.status !== status) {
                return res.status(409).json({
                    message: `Payment is already marked ${existing.status}`
                });
            }
        }

        res.json({ message: `Payment marked ${status}` });
    } catch (error) {
        console.error("Unable to update payment status:", error);
        res.status(500).json({ message: "Unable to update payment status" });
    }
};

const cancelSubscription = async (req, res) => {
    try {
        let user = await User.findOne({ firebaseUid: req.user.uid });
        if (!user) return res.status(404).json({ message: "User profile not found" });

        user = await reconcileUserSubscription(user);
        if (user.subscription.plan === "free") {
            return res.status(400).json({ message: "There is no active paid subscription to cancel" });
        }

        user.subscription.set({
            renewalEnabled: false,
            cancelAtPeriodEnd: true
        });
        await user.save();

        res.json({
            message: "Cancellation is scheduled for the subscription expiry date. Access remains active until then; no automatic renewal is charged.",
            subscription: getEffectiveSubscription(user.subscription)
        });
    } catch (error) {
        console.error("Unable to cancel subscription renewal:", error);
        res.status(500).json({ message: "Unable to cancel subscription renewal" });
    }
};

const handleWebhook = async (req, res) => {
    try {
        const config = getPaymentConfig();
        const signature = req.get("x-razorpay-signature");
        if (!config.webhookSecret) {
            return res.status(503).json({ message: "Payment webhook is not configured" });
        }

        if (
            !Buffer.isBuffer(req.body) ||
            !verifyHexSignature(signature, config.webhookSecret, req.body)
        ) {
            return res.status(400).json({ message: "Payment webhook signature is invalid" });
        }

        const event = JSON.parse(req.body.toString("utf8"));
        if (event.event === "payment.failed") {
            const failedPayment = event.payload?.payment?.entity;
            if (!failedPayment?.order_id || !failedPayment.id) {
                return res.status(400).json({ message: "Failed payment webhook payload is incomplete" });
            }

            const payment = await Payment.findOne({ orderId: failedPayment.order_id });
            if (!payment) return res.status(404).json({ message: "Payment order not found" });
            if (payment.paymentMethod === "upi_manual") {
                return res.status(400).json({ message: "Manual UPI payments are not processed through the gateway webhook" });
            }
            if (
                failedPayment.amount !== payment.amount ||
                failedPayment.currency !== payment.currency
            ) {
                return res.status(400).json({ message: "Failed payment does not match the order" });
            }
            if (payment.status === "paid") return res.sendStatus(200);

            const reason = [
                failedPayment.error_code,
                failedPayment.error_description,
                failedPayment.error_reason
            ].filter(Boolean).join(": ").slice(0, 250);
            await Payment.updateOne(
                { _id: payment._id, status: { $ne: "paid" } },
                {
                    $set: {
                        status: "failed",
                        failureReason: reason,
                        lastAttemptPaymentId: failedPayment.id
                    }
                }
            );
            return res.sendStatus(200);
        }
        if (event.event !== "payment.captured") return res.sendStatus(200);

        const providerPayment = event.payload?.payment?.entity;
        if (!providerPayment?.order_id || !providerPayment.id) {
            return res.status(400).json({ message: "Payment webhook payload is incomplete" });
        }

        const payment = await Payment.findOne({ orderId: providerPayment.order_id });
        if (!payment) return res.status(404).json({ message: "Payment order not found" });
        if (payment.paymentMethod === "upi_manual") {
            return res.status(400).json({ message: "Manual UPI payments are not processed through the gateway webhook" });
        }
        if (
            providerPayment.amount !== payment.amount ||
            providerPayment.currency !== payment.currency ||
            providerPayment.status !== "captured"
        ) {
            return res.status(400).json({ message: "Captured payment does not match the order" });
        }
        if (payment.status === "paid" && payment.paymentId !== providerPayment.id) {
            return res.status(409).json({ message: "Order has already been paid with another payment" });
        }

        await activateSubscription(payment, providerPayment);
        return res.sendStatus(200);
    } catch (error) {
        console.error("Unable to process payment webhook:", error);
        return res.status(500).json({ message: "Unable to process payment webhook" });
    }
};

module.exports = {
    cancelSubscription,
    createOrder,
    getPlans,
    getSubscriptionDashboard,
    getPendingManualPayments,
    handleWebhook,
    reviewManualPayment,
    submitManualPaymentReference,
    updatePaymentStatus,
    verifyPayment
};
