const nodemailer = require("nodemailer");
const Payment = require("../models/Payment");

const escapeHtml = (value) => String(value ?? "").replace(/[&<>"']/g, (character) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    "\"": "&quot;",
    "'": "&#39;"
})[character]);

const sendSubscriptionReceipt = async (payment, user) => {
    if (payment.receiptSentAt || payment.receiptEmailStatus === "sent") return;

    const smtpHost = process.env.SMTP_HOST;
    const smtpUser = process.env.SMTP_USER;
    const smtpPass = process.env.SMTP_PASS;
    const from = process.env.SMTP_FROM;
    if (!smtpHost || !smtpUser || !smtpPass || !from) {
        await Payment.updateOne(
            { _id: payment._id, receiptEmailStatus: { $ne: "sent" } },
            { $set: { receiptEmailStatus: "not_configured" } }
        );
        console.warn(`Subscription receipt ${payment.invoiceNumber} was not emailed: SMTP is not configured`);
        return;
    }

    const staleSendingBefore = new Date(Date.now() - 5 * 60 * 1000);
    const claimed = await Payment.findOneAndUpdate(
        {
            _id: payment._id,
            receiptSentAt: null,
            $or: [
                { receiptEmailStatus: { $in: ["not_sent", "not_configured", "failed"] } },
                {
                    receiptEmailStatus: "sending",
                    receiptEmailAttemptedAt: { $lt: staleSendingBefore }
                }
            ]
        },
        {
            $set: {
                receiptEmailStatus: "sending",
                receiptEmailAttemptedAt: new Date()
            }
        },
        { new: true }
    );
    if (!claimed) return;

    const transporter = nodemailer.createTransport({
        host: smtpHost,
        port: Number(process.env.SMTP_PORT || 587),
        secure: Number(process.env.SMTP_PORT) === 465,
        auth: { user: smtpUser, pass: smtpPass }
    });
    const supportEmail = process.env.SUPPORT_EMAIL || from;
    const paidOn = new Date(payment.paidAt).toLocaleString("en-IN", {
        timeZone: "Asia/Kolkata"
    });
    const expiry = new Date(payment.expiresAt).toLocaleDateString("en-IN", {
        timeZone: "Asia/Kolkata"
    });
    const amount = new Intl.NumberFormat("en-IN", {
        style: "currency",
        currency: payment.currency
    }).format(payment.amount / 100);

    try {
        await transporter.sendMail({
            from,
            to: user.email,
            subject: `PlayTime ${payment.plan} subscription receipt - ${payment.invoiceNumber}`,
            html: `<h1>Subscription payment confirmed</h1>
                <p>Hello ${escapeHtml(user.name)}, your ${escapeHtml(payment.plan)} plan is active.</p>
                <h2>Invoice ${escapeHtml(payment.invoiceNumber)}</h2>
                <p>Plan: ${escapeHtml(payment.plan)} (${escapeHtml(payment.billingPeriod)})</p>
                <p>Subscription change: ${escapeHtml(payment.changeType || "new")}</p>
                <p>Amount paid: ${escapeHtml(amount)} ${escapeHtml(payment.currency)}</p>
                <p>Payment ID: ${escapeHtml(payment.paymentId)}</p>
                <p>Order ID: ${escapeHtml(payment.orderId)}</p>
                <p>Payment date: ${escapeHtml(paidOn)}</p>
                <p>Subscription validity: ${escapeHtml(new Date(payment.startsAt).toLocaleDateString("en-IN", { timeZone: "Asia/Kolkata" }))} to ${escapeHtml(expiry)}</p>
                <p>Renewal policy: ${escapeHtml(payment.renewalPolicy || "manual")}; no automatic charge will be made.</p>
                <p>For help, contact <a href="mailto:${escapeHtml(supportEmail)}">${escapeHtml(supportEmail)}</a>.</p>`
        });

        await Payment.updateOne(
            { _id: payment._id, receiptEmailStatus: "sending" },
            { $set: { receiptEmailStatus: "sent", receiptSentAt: new Date() } }
        );
    } catch (error) {
        await Payment.updateOne(
            { _id: payment._id, receiptEmailStatus: "sending" },
            { $set: { receiptEmailStatus: "failed" } }
        );
        console.error(`Unable to email subscription receipt ${payment.invoiceNumber}:`, error);
    }
};

module.exports = { sendSubscriptionReceipt };
