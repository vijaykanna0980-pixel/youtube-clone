const crypto = require("crypto");
const nodemailer = require("nodemailer");
const mongoose = require("mongoose");
const LoginChallenge = require("../models/LoginChallenge");
const LoginEvent = require("../models/LoginEvent");
const User = require("../models/user");
const {
    createOtpAuthUrl,
    createRecoveryCodes,
    decryptTotpSecret,
    encryptTotpSecret,
    generateTotpSecret,
    hashRecoveryCode,
    verifyTotpCode
} = require("../services/totp");
const {
    DEVICE_COOKIE_NAME,
    MAX_OTP_ATTEMPTS,
    MAX_OTP_RESENDS,
    OTP_RESEND_DELAY_MS,
    applyAutomaticTheme,
    createOtp,
    createTrustedDeviceCookie,
    getCookieValue,
    getLoginMetadata,
    getOtpExpiryMinutes,
    getTrustPeriodDays,
    hashOtp,
    hashSecret,
    matchesTrustedDevice,
    getThemeForLoginTime,
    verifyOtpHash
} = require("../services/loginSecurity");

const failedPasswordAttempts = new Map();
const MAX_FAILED_PASSWORD_REPORTS_PER_WINDOW = 10;
const FAILED_PASSWORD_WINDOW_MS = 15 * 60 * 1000;
const MAX_LOGIN_CODES_PER_HOUR = 5;
const LOGIN_CODE_WINDOW_MS = 60 * 60 * 1000;

const countRecentLoginCodes = (firebaseUid, now = new Date()) =>
    LoginEvent.countDocuments({
        firebaseUid,
        status: {
            $in: [
                "otp_delivery_pending",
                "otp_required",
                "otp_delivery_failed",
                "authenticator_required"
            ]
        },
        createdAt: { $gte: new Date(now.getTime() - LOGIN_CODE_WINDOW_MS) }
    });

const getEmailDeliveryErrorMessage = (error) => {
    if (error.code === "LOGIN_EMAIL_NOT_CONFIGURED") {
        return "Login email is not configured. Set BREVO_API_KEY and BREVO_FROM for HTTPS delivery, or configure SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASS, and SMTP_FROM.";
    }

    if (error.code === "BREVO_SENDER_MISSING") {
        return "Set BREVO_FROM to a sender address verified in your Brevo account.";
    }

    if (error.code === "BREVO_AUTH_FAILED") {
        return "Brevo rejected BREVO_API_KEY. Check the API key in the backend environment.";
    }

    if (error.code === "BREVO_SENDER_REJECTED") {
        return "Brevo rejected the sender. Verify the sender address in Brevo and set BREVO_FROM to that exact address.";
    }

    if (["BREVO_NETWORK_ERROR", "BREVO_TIMEOUT"].includes(error.code)) {
        return "The backend could not reach Brevo over HTTPS. Check outbound HTTPS access and the Brevo service status.";
    }

    if (error.code === "BREVO_REQUEST_FAILED") {
        return "Brevo could not accept the verification email. Check the sender verification and Brevo account limits.";
    }

    if (error.code === "RESEND_AUTH_FAILED") {
        return "Resend rejected the API key. Check RESEND_API_KEY in the backend environment.";
    }

    if (error.code === "RESEND_ACCESS_DENIED") {
        return "Resend denied this send. The onboarding sender can only send to your Resend account email; verify a domain and use its address in RESEND_FROM to send to other users.";
    }

    if (error.code === "RESEND_SENDER_REJECTED") {
        return "Resend rejected the sender address. Verify the sending domain and set RESEND_FROM to an approved address.";
    }

    if (["RESEND_NETWORK_ERROR", "RESEND_TIMEOUT"].includes(error.code)) {
        return "The backend could not reach Resend over HTTPS. Check outbound HTTPS access and the Resend service status.";
    }

    if (error.code === "RESEND_REQUEST_FAILED") {
        return "Resend could not accept the verification email. Check RESEND_FROM and the Resend account's sending limits.";
    }

    if (error.code === "EAUTH" || error.responseCode === 535) {
        if (/gmail|googlemail/i.test(process.env.SMTP_HOST || "")) {
            return "Gmail rejected the SMTP sign-in. Use your full Gmail address as SMTP_USER and a Google App Password (not your normal Gmail password) as SMTP_PASS. Enable 2-Step Verification, create an App Password in your Google Account, set SMTP_HOST=smtp.gmail.com, SMTP_PORT=587, SMTP_FROM to the same Gmail address, then restart the backend.";
        }
        return "Your SMTP provider rejected the login credentials. Check SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASS, and SMTP_FROM in backend/.env. Use the provider's SMTP/app password, then restart the backend.";
    }

    if (["ETIMEDOUT", "ECONNECTION", "ESOCKET"].includes(error.code)) {
        return "The backend could not connect to the SMTP server. Check SMTP_HOST and SMTP_PORT and confirm the server allows outbound SMTP connections.";
    }

    return "The backend could not send the login verification email. Check the SMTP settings and backend logs, then try again.";
};

const getMailer = () => {
    const { SMTP_HOST, SMTP_USER, SMTP_PASS, SMTP_FROM } = process.env;
    if (!SMTP_HOST || !SMTP_USER || !SMTP_PASS || !SMTP_FROM) {
        const error = new Error("Email OTP delivery is not configured on the backend");
        error.code = "LOGIN_EMAIL_NOT_CONFIGURED";
        throw error;
    }

    return {
        from: SMTP_FROM,
        transporter: nodemailer.createTransport({
            host: SMTP_HOST,
            port: Number(process.env.SMTP_PORT || 587),
            secure: Number(process.env.SMTP_PORT) === 465,
            auth: { user: SMTP_USER, pass: SMTP_PASS }
        })
    };
};

const hasSmtpConfiguration = () => {
    const { SMTP_HOST, SMTP_USER, SMTP_PASS, SMTP_FROM } = process.env;
    return Boolean(SMTP_HOST && SMTP_USER && SMTP_PASS && SMTP_FROM);
};

const sendWithBrevo = async ({ user, subject, text, html }) => {
    const apiKey = process.env.BREVO_API_KEY?.trim();
    if (!apiKey) return false;

    const configuredSender = process.env.BREVO_FROM?.trim();
    if (!configuredSender) {
        const error = new Error("BREVO_FROM is required when Brevo is enabled");
        error.code = "BREVO_SENDER_MISSING";
        throw error;
    }

    const senderMatch = configuredSender.match(/^(.*?)\s*<([^<>]+)>$/);
    const sender = senderMatch
        ? { name: senderMatch[1].replace(/^["']|["']$/g, "").trim(), email: senderMatch[2].trim() }
        : { email: configuredSender };

    let response;
    try {
        response = await fetch("https://api.brevo.com/v3/smtp/email", {
            method: "POST",
            headers: {
                "api-key": apiKey,
                "Content-Type": "application/json"
            },
            body: JSON.stringify({
                sender,
                to: [{ email: user.email, name: user.name }],
                subject,
                textContent: text,
                htmlContent: html
            }),
            signal: AbortSignal.timeout(15000)
        });
    } catch (cause) {
        const error = new Error("Brevo email request failed", { cause });
        error.code = cause.name === "TimeoutError" || cause.name === "AbortError"
            ? "BREVO_TIMEOUT"
            : "BREVO_NETWORK_ERROR";
        throw error;
    }

    if (!response.ok) {
        const error = new Error(`Brevo rejected the verification email with HTTP ${response.status}`);
        error.code = response.status === 401
            ? "BREVO_AUTH_FAILED"
            : [400, 403].includes(response.status)
                ? "BREVO_SENDER_REJECTED"
                : "BREVO_REQUEST_FAILED";
        throw error;
    }
    return true;
};

const escapeHtml = (value) => String(value ?? "").replace(/[&<>"']/g, (character) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    "\"": "&quot;",
    "'": "&#39;"
})[character]);

const sendOtpEmail = async (user, otp, expiryMinutes) => {
    const subject = "PlayTime login verification code";
    const text = `Your PlayTime login code is ${otp}. It expires in ${expiryMinutes} minutes. If you did not request this, secure your account immediately.`;
    const html = `<p>Hello ${escapeHtml(user.name)},</p>
            <p>Your PlayTime login verification code is:</p>
            <p style="font-size:24px;font-weight:bold;letter-spacing:5px">${otp}</p>
            <p>This code expires in ${expiryMinutes} minutes. If you did not request it, secure your account immediately.</p>`;
    if (await sendWithBrevo({ user, subject, text, html })) return;

    const resendApiKey = process.env.RESEND_API_KEY?.trim();
    if (resendApiKey) {
        const from = process.env.RESEND_FROM?.trim();
        if (!from) {
            const error = new Error("RESEND_FROM is required when Resend is enabled");
            error.code = "LOGIN_EMAIL_NOT_CONFIGURED";
            throw error;
        }

        let response;
        try {
            response = await fetch("https://api.resend.com/emails", {
                method: "POST",
                headers: {
                    Authorization: `Bearer ${resendApiKey}`,
                    "Content-Type": "application/json"
                },
                body: JSON.stringify({
                    from,
                    to: user.email,
                    subject,
                    text,
                    html
                }),
                signal: AbortSignal.timeout(15000)
            });
        } catch (cause) {
            const error = new Error("Resend email request failed", { cause });
            error.code = cause.name === "TimeoutError" || cause.name === "AbortError"
                ? "RESEND_TIMEOUT"
                : "RESEND_NETWORK_ERROR";
            throw error;
        }

        if (!response.ok) {
            const error = new Error(`Resend rejected the verification email with HTTP ${response.status}`);
            error.code = response.status === 401
                ? "RESEND_AUTH_FAILED"
                : response.status === 403
                    ? "RESEND_ACCESS_DENIED"
                    : response.status === 422
                        ? "RESEND_SENDER_REJECTED"
                        : "RESEND_REQUEST_FAILED";
            throw error;
        }
        return;
    }

    if (hasSmtpConfiguration()) {
        const { from, transporter } = getMailer();
        await transporter.sendMail({ from, to: user.email, subject, text, html });
        return;
    }

    const { from, transporter } = getMailer();
    await transporter.sendMail({ from, to: user.email, subject, text, html });
};

const deliverLoginOtp = async (challenge, user, otp, expiryMinutes) => {
    try {
        await sendOtpEmail(user, otp, expiryMinutes);
    } catch (error) {
        const deliveryError = getEmailDeliveryErrorMessage(error);
        console.error("Unable to deliver login verification email:", error);
        try {
            const result = await LoginChallenge.updateOne(
                { _id: challenge._id, usedAt: null, lastSentAt: challenge.lastSentAt },
                { $set: { deliveryStatus: "failed", deliveryError } }
            );
            if (result.matchedCount) {
                await LoginEvent.updateOne(
                    { _id: challenge.loginEventId },
                    {
                        $set: {
                            status: "otp_delivery_failed",
                            failureReason: deliveryError
                        }
                    }
                );
            }
        } catch (statusError) {
            console.error("Unable to record login email delivery failure:", statusError);
        }
        return;
    }

    try {
        const result = await LoginChallenge.updateOne(
            { _id: challenge._id, usedAt: null, lastSentAt: challenge.lastSentAt },
            { $set: { deliveryStatus: "sent", deliveryError: "" } }
        );
        if (result.matchedCount) {
            await LoginEvent.updateOne(
                { _id: challenge.loginEventId, status: "otp_delivery_pending" },
                { $set: { status: "otp_required", failureReason: "" } }
            );
        }
    } catch (error) {
        console.error("Unable to record successful login email delivery:", error);
    }
};

const queueLoginOtpDelivery = (challenge, user, otp, expiryMinutes) => {
    setImmediate(() => {
        deliverLoginOtp(challenge, user, otp, expiryMinutes).catch((error) => {
            console.error("Unable to update login verification delivery status:", error);
        });
    });
};

const maskEmail = (email) => {
    const [name, domain] = String(email).split("@");
    if (!name || !domain) return "your registered email";
    return `${name.slice(0, 1)}${"*".repeat(Math.max(2, name.length - 1))}@${domain}`;
};

const getEventMetadata = (metadata) => ({
    ipAddress: metadata.ipAddress,
    browser: metadata.browser,
    operatingSystem: metadata.operatingSystem,
    deviceType: metadata.deviceType,
    deviceModel: metadata.deviceModel,
    city: metadata.city,
    state: metadata.state,
    country: metadata.country,
    approximateLocation: metadata.approximateLocation
});

const setTrustedDevice = async (res, user, metadata, previousToken, now) => {
    const deviceToken = crypto.randomBytes(32).toString("hex");
    const tokenHash = hashSecret(deviceToken);
    const previousHash = previousToken ? hashSecret(previousToken) : "";
    const trustDays = getTrustPeriodDays();
    const deviceDetails = {
        tokenHash,
        browser: metadata.browser,
        operatingSystem: metadata.operatingSystem,
        deviceType: metadata.deviceType,
        deviceModel: metadata.deviceModel,
        ipAddress: metadata.ipAddress,
        city: metadata.city,
        state: metadata.state,
        country: metadata.country,
        trustedAt: now,
        expiresAt: new Date(now.getTime() + trustDays * 24 * 60 * 60 * 1000),
        lastSeenAt: now
    };
    const existingDevice = user.trustedDevices.find(
        (device) => previousHash && device.tokenHash === previousHash
    );

    if (existingDevice) Object.assign(existingDevice, deviceDetails);
    else user.trustedDevices.push(deviceDetails);

    user.trustedDevices = user.trustedDevices
        .filter((device) => device.expiresAt > now)
        .sort((left, right) => right.lastSeenAt - left.lastSeenAt)
        .slice(0, 20);
    await user.save();

    const maxAge = trustDays * 24 * 60 * 60;
    res.setHeader("Set-Cookie", createTrustedDeviceCookie(deviceToken, maxAge));
};

const startLogin = async (req, res) => {
    try {
        const email = String(req.user.email || "").trim().toLowerCase();
        if (!email) {
            return res.status(400).json({ message: "A registered email is required for login verification" });
        }
        const name = String(req.body?.name || req.user.name || "User").trim() || "User";
        const profileImage = typeof req.body?.profileImage === "string"
            ? req.body.profileImage
            : req.user.picture || "";
        const user = await User.findOneAndUpdate(
            { firebaseUid: req.user.uid },
            {
                $set: {
                    name,
                    email,
                    profileImage
                }
            },
            {
                returnDocument: "after",
                upsert: true,
                runValidators: true,
                setDefaultsOnInsert: true
            }
        )
            .select("+trustedDevices.tokenHash");

        const now = new Date();
        const metadata = getLoginMetadata(req);
        const deviceToken = getCookieValue(req, DEVICE_COOKIE_NAME);
        const deviceTokenHash = deviceToken ? hashSecret(deviceToken) : "";
        const trustedDevice = user.trustedDevices.find(
            (device) => device.tokenHash === deviceTokenHash
        );

        if (
            req.body?.forceEmailOtp !== true &&
            matchesTrustedDevice(trustedDevice, deviceTokenHash, metadata, now)
        ) {
            trustedDevice.lastSeenAt = now;
            const themePreference = applyAutomaticTheme(user, now);
            await Promise.all([
                user.save(),
                LoginEvent.create({
                    firebaseUid: user.firebaseUid,
                    status: "trusted_login",
                    ...getEventMetadata(metadata)
                })
            ]);
            return res.json({
                verified: true,
                themePreference,
                themePreferenceSource: user.themePreferenceSource
            });
        }

        const recentChallenges = await countRecentLoginCodes(user.firebaseUid, now);
        if (recentChallenges >= MAX_LOGIN_CODES_PER_HOUR) {
            await LoginEvent.create({
                firebaseUid: user.firebaseUid,
                status: "otp_rate_limited",
                failureReason: "Login verification request limit reached",
                ...getEventMetadata(metadata)
            });
            return res.status(429).json({
                message: "Too many verification requests. Wait before trying again."
            });
        }

        await LoginChallenge.deleteMany({ firebaseUid: user.firebaseUid, usedAt: null });
        const loginEvent = await LoginEvent.create({
            firebaseUid: user.firebaseUid,
            status: "otp_delivery_pending",
            ...getEventMetadata(metadata)
        });
        const otp = createOtp();
        const otpSalt = crypto.randomBytes(16).toString("hex");
        const expiryMinutes = getOtpExpiryMinutes();
        const challenge = await LoginChallenge.create({
            firebaseUid: user.firebaseUid,
            email: user.email,
            loginEventId: loginEvent._id,
            method: "email",
            otpHash: hashOtp(otp, otpSalt),
            otpSalt,
            expiresAt: new Date(now.getTime() + expiryMinutes * 60 * 1000),
            lastSentAt: now
        });
        queueLoginOtpDelivery(challenge, user, otp, expiryMinutes);

        return res.status(202).json({
            verificationRequired: true,
            verificationMethod: "email",
            challengeId: challenge._id,
            maskedEmail: maskEmail(user.email),
            deliveryStatus: "pending",
            expiresAt: challenge.expiresAt
        });
    } catch (error) {
        console.error("Unable to start login verification:", error);
        return res.status(500).json({ message: "Unable to verify this login" });
    }
};

const getLoginOtpDeliveryStatus = async (req, res) => {
    const { challengeId } = req.params || {};
    if (!mongoose.isValidObjectId(challengeId)) {
        return res.status(400).json({ message: "Invalid verification request" });
    }

    try {
        const challenge = await LoginChallenge.findOne({
            _id: challengeId,
            firebaseUid: req.user.uid,
            method: "email",
            usedAt: null,
            expiresAt: { $gt: new Date() }
        }).select("deliveryStatus deliveryError");
        if (!challenge) {
            return res.status(404).json({ message: "This verification request expired. Sign in again." });
        }
        return res.json({
            deliveryStatus: challenge.deliveryStatus || "sent",
            deliveryError: challenge.deliveryError || ""
        });
    } catch (error) {
        console.error("Unable to check login email delivery:", error);
        return res.status(500).json({ message: "Unable to check login email delivery" });
    }
};

const beginAuthenticatorSetup = async (req, res) => {
    try {
        const user = await User.findOne({ firebaseUid: req.user.uid });
        if (!user) return res.status(404).json({ message: "User profile not found" });
        if (user.totpEnabledAt) {
            return res.status(409).json({ message: "An authenticator is already configured" });
        }

        const secret = generateTotpSecret();
        return res.json({
            email: user.email,
            secret,
            otpauthUrl: createOtpAuthUrl(user.email, secret)
        });
    } catch (error) {
        console.error("Unable to start authenticator setup:", error);
        return res.status(500).json({ message: "Unable to start authenticator setup" });
    }
};

const enableAuthenticator = async (req, res) => {
    const secret = String(req.body?.secret || "").trim().toUpperCase();
    const code = String(req.body?.code || "").trim();
    if (!/^[A-Z2-7]{32}$/.test(secret) || !/^\d{6}$/.test(code)) {
        return res.status(400).json({ message: "Enter a valid authenticator secret and six-digit code" });
    }

    try {
        const now = new Date();
        const recentFailures = await LoginEvent.countDocuments({
            firebaseUid: req.user.uid,
            status: "authenticator_setup_failed",
            createdAt: { $gte: new Date(now.getTime() - 15 * 60 * 1000) }
        });
        if (recentFailures >= 5) {
            return res.status(429).json({ message: "Too many setup attempts. Wait before trying again." });
        }

        const counter = verifyTotpCode(secret, code, now);
        if (counter === null) {
            await LoginEvent.create({
                firebaseUid: req.user.uid,
                status: "authenticator_setup_failed",
                failureReason: "Incorrect authenticator setup code",
                ...getEventMetadata(getLoginMetadata(req))
            });
            return res.status(400).json({ message: "Incorrect code. Check your authenticator app and try again." });
        }

        const recoveryCodes = createRecoveryCodes();
        const user = await User.findOneAndUpdate(
            { firebaseUid: req.user.uid, totpEnabledAt: null },
            {
                $set: {
                    totpSecret: encryptTotpSecret(secret),
                    totpEnabledAt: now,
                    totpSetupPendingUntil: new Date(now.getTime() + 10 * 60 * 1000),
                    totpLastCounter: counter,
                    totpRecoveryCodeHashes: recoveryCodes.map(hashRecoveryCode)
                }
            },
            { returnDocument: "after" }
        );
        if (!user) {
            return res.status(409).json({ message: "An authenticator is already configured" });
        }

        await LoginEvent.create({
            firebaseUid: user.firebaseUid,
            status: "authenticator_enrolled",
            ...getEventMetadata(getLoginMetadata(req))
        });
        return res.json({ enabled: true, recoveryCodes });
    } catch (error) {
        if (error.code === "TOTP_ENCRYPTION_KEY_MISSING") {
            return res.status(503).json({
                message: "Authenticator setup is unavailable. Configure TOTP_ENCRYPTION_KEY in the backend environment."
            });
        }
        console.error("Unable to enable authenticator:", error);
        return res.status(500).json({ message: "Unable to enable authenticator" });
    }
};

const confirmAuthenticatorEnrollment = async (req, res) => {
    try {
        const now = new Date();
        const user = await User.findOneAndUpdate(
            {
                firebaseUid: req.user.uid,
                totpEnabledAt: { $ne: null },
                totpSetupPendingUntil: { $gt: now }
            },
            { $set: { totpSetupPendingUntil: null } },
            { returnDocument: "after" }
        ).select("+trustedDevices.tokenHash");
        if (!user) {
            return res.status(409).json({ message: "Authenticator setup expired. Sign in again to verify it." });
        }

        const metadata = getLoginMetadata(req);
        const previousToken = getCookieValue(req, DEVICE_COOKIE_NAME);
        const themePreference = applyAutomaticTheme(user, now);
        await setTrustedDevice(res, user, metadata, previousToken, now);
        await LoginEvent.create({
            firebaseUid: user.firebaseUid,
            status: "verified",
            ...getEventMetadata(metadata)
        });
        return res.json({
            verified: true,
            themePreference,
            themePreferenceSource: user.themePreferenceSource
        });
    } catch (error) {
        console.error("Unable to confirm authenticator enrollment:", error);
        return res.status(500).json({ message: "Unable to finish authenticator setup" });
    }
};

const verifyLoginOtp = async (req, res) => {
    const { challengeId, code } = req.body || {};
    if (!mongoose.isValidObjectId(challengeId)) {
        return res.status(400).json({ message: "Invalid verification request" });
    }

    try {
        const now = new Date();
        const challenge = await LoginChallenge.findOneAndUpdate(
            {
                _id: challengeId,
                firebaseUid: req.user.uid,
                usedAt: null,
                expiresAt: { $gt: now },
                attempts: { $lt: MAX_OTP_ATTEMPTS }
            },
            { $inc: { attempts: 1 } },
            { returnDocument: "after" }
        );
        if (!challenge) {
            return res.status(400).json({
                message: "This verification code expired or can no longer be used. Sign in again to request a new code."
            });
        }

        const submittedCode = String(code || "").trim();
        let codeIsValid = false;
        if (challenge.method === "authenticator") {
            const userWithAuthenticator = await User.findOne({ firebaseUid: req.user.uid })
                .select("+totpSecret +totpLastCounter +totpRecoveryCodeHashes");
            if (userWithAuthenticator?.totpEnabledAt && userWithAuthenticator.totpSecret) {
                const counter = verifyTotpCode(
                    decryptTotpSecret(userWithAuthenticator.totpSecret),
                    submittedCode,
                    now,
                    userWithAuthenticator.totpLastCounter
                );
                if (counter !== null) {
                    const updatedUser = await User.findOneAndUpdate(
                        {
                            firebaseUid: req.user.uid,
                            totpLastCounter: { $lt: counter }
                        },
                        { $set: { totpLastCounter: counter } },
                        { returnDocument: "after" }
                    );
                    codeIsValid = Boolean(updatedUser);
                } else if (/^[A-Fa-f0-9]{18}$/.test(submittedCode.replace(/[\s-]/g, ""))) {
                    const recoveryCodeHash = hashRecoveryCode(submittedCode);
                    const updatedUser = await User.findOneAndUpdate(
                        {
                            firebaseUid: req.user.uid,
                            totpRecoveryCodeHashes: recoveryCodeHash
                        },
                        { $pull: { totpRecoveryCodeHashes: recoveryCodeHash } },
                        { returnDocument: "after" }
                    );
                    codeIsValid = Boolean(updatedUser);
                }
            }
        } else {
            codeIsValid = /^\d{6}$/.test(submittedCode) &&
                verifyOtpHash(submittedCode, challenge.otpSalt, challenge.otpHash);
        }
        if (!codeIsValid) {
            if (challenge.attempts >= MAX_OTP_ATTEMPTS) {
                challenge.usedAt = now;
                await challenge.save();
            }
            await LoginEvent.create({
                firebaseUid: req.user.uid,
                status: challenge.method === "authenticator" ? "authenticator_failed" : "otp_failed",
                relatedEventId: challenge.loginEventId,
                failureReason: "Incorrect verification code",
                ...getEventMetadata(getLoginMetadata(req))
            });
            return res.status(400).json({
                message: challenge.attempts >= MAX_OTP_ATTEMPTS
                    ? "Too many incorrect codes. Sign in again to request a new code."
                    : `Incorrect code. ${MAX_OTP_ATTEMPTS - challenge.attempts} attempt(s) remain.`
            });
        }

        challenge.usedAt = now;
        await challenge.save();
        const user = await User.findOne({ firebaseUid: req.user.uid })
            .select("+trustedDevices.tokenHash +totpSetupPendingUntil");
        if (!user) return res.status(404).json({ message: "User profile not found" });

        const metadata = getLoginMetadata(req);
        const previousToken = getCookieValue(req, DEVICE_COOKIE_NAME);
        user.totpSetupPendingUntil = null;
        const themePreference = applyAutomaticTheme(user, now);
        await setTrustedDevice(res, user, metadata, previousToken, now);
        await LoginEvent.create({
            firebaseUid: user.firebaseUid,
            status: "verified",
            relatedEventId: challenge.loginEventId,
            ...getEventMetadata(metadata)
        });

        return res.json({
            verified: true,
            themePreference,
            themePreferenceSource: user.themePreferenceSource
        });
    } catch (error) {
        console.error("Unable to verify login code:", error);
        return res.status(500).json({ message: "Unable to verify the login code" });
    }
};

const resendLoginOtp = async (req, res) => {
    const { challengeId } = req.body || {};
    if (!mongoose.isValidObjectId(challengeId)) {
        return res.status(400).json({ message: "Invalid verification request" });
    }

    try {
        const challenge = await LoginChallenge.findOne({
            _id: challengeId,
            firebaseUid: req.user.uid,
            usedAt: null,
            expiresAt: { $gt: new Date() }
        });
        if (!challenge) {
            return res.status(400).json({ message: "This verification request expired. Sign in again." });
        }
        if (challenge.method !== "email") {
            return res.status(400).json({ message: "Authenticator codes cannot be resent." });
        }
        if (challenge.resendCount >= MAX_OTP_RESENDS) {
            return res.status(429).json({ message: "No more codes can be sent for this login. Sign in again." });
        }
        const retryAfter = challenge.lastSentAt.getTime() + OTP_RESEND_DELAY_MS - Date.now();
        if (challenge.deliveryStatus !== "failed" && retryAfter > 0) {
            return res.status(429).json({
                message: `Wait ${Math.ceil(retryAfter / 1000)} seconds before requesting another code.`
            });
        }

        const user = await User.findOne({ firebaseUid: req.user.uid })
            .select("+trustedDevices.tokenHash");
        if (!user) return res.status(404).json({ message: "User profile not found" });
        const otp = createOtp();
        const otpSalt = crypto.randomBytes(16).toString("hex");
        const now = new Date();
        const expiryMinutes = getOtpExpiryMinutes();
        challenge.otpSalt = otpSalt;
        challenge.otpHash = hashOtp(otp, otpSalt);
        challenge.attempts = 0;
        challenge.resendCount += 1;
        challenge.lastSentAt = now;
        challenge.expiresAt = new Date(now.getTime() + expiryMinutes * 60 * 1000);
        challenge.deliveryStatus = "pending";
        challenge.deliveryError = "";
        await challenge.save();
        await LoginEvent.updateOne(
            { _id: challenge.loginEventId, firebaseUid: req.user.uid },
            { $set: { status: "otp_delivery_pending", failureReason: "" } }
        );
        queueLoginOtpDelivery(challenge, user, otp, expiryMinutes);

        return res.json({
            expiresAt: challenge.expiresAt,
            deliveryStatus: "pending"
        });
    } catch (error) {
        console.error("Unable to resend login verification:", error);
        return res.status(500).json({ message: "Unable to resend the verification code" });
    }
};

const recordFailedPasswordLogin = async (req, res) => {
    const email = String(req.body?.email || "").trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254) {
        return res.status(202).json({ recorded: false });
    }

    const metadata = getLoginMetadata(req);
    const key = hashSecret(metadata.ipAddress);
    const now = Date.now();
    const priorAttempts = (failedPasswordAttempts.get(key) || [])
        .filter((timestamp) => now - timestamp < FAILED_PASSWORD_WINDOW_MS);
    if (priorAttempts.length >= MAX_FAILED_PASSWORD_REPORTS_PER_WINDOW) {
        return res.status(202).json({ accepted: true });
    }
    priorAttempts.push(now);
    failedPasswordAttempts.set(key, priorAttempts);
    if (failedPasswordAttempts.size > 10000) {
        for (const [attemptKey, timestamps] of failedPasswordAttempts) {
            if (!timestamps.some((timestamp) => now - timestamp < FAILED_PASSWORD_WINDOW_MS)) {
                failedPasswordAttempts.delete(attemptKey);
            }
        }
    }

    try {
        const user = await User.findOne({ email });
        if (user) {
            await LoginEvent.create({
                firebaseUid: user.firebaseUid,
                status: "password_failed",
                failureReason: "Authentication failed",
                ...getEventMetadata(metadata)
            });
        }
        return res.status(202).json({ accepted: true });
    } catch (error) {
        console.error("Unable to record failed login attempt:", error);
        return res.status(500).json({ message: "Unable to record login attempt" });
    }
};

const getSecurityHistory = async (req, res) => {
    try {
        const [user, history] = await Promise.all([
            User.findOne({ firebaseUid: req.user.uid }),
            LoginEvent.find({ firebaseUid: req.user.uid })
                .sort({ createdAt: -1 })
                .limit(100)
                .lean()
        ]);
        if (!user) return res.status(404).json({ message: "User profile not found" });

        return res.json({
            trustedDevices: user.trustedDevices
                .filter((device) => device.expiresAt > new Date())
                .map((device) => ({
                    id: device._id,
                    browser: device.browser,
                    operatingSystem: device.operatingSystem,
                    deviceType: device.deviceType,
                    deviceModel: device.deviceModel,
                    ipAddress: device.ipAddress,
                    city: device.city,
                    state: device.state,
                    country: device.country,
                    trustedAt: device.trustedAt,
                    expiresAt: device.expiresAt,
                    lastSeenAt: device.lastSeenAt
                })),
            history
        });
    } catch (error) {
        console.error("Unable to load account security history:", error);
        return res.status(500).json({ message: "Unable to load account security history" });
    }
};

const updateThemePreference = async (req, res) => {
    const { theme } = req.body || {};
    if (!["automatic", "light", "dark"].includes(theme)) {
        return res.status(400).json({ message: "Theme must be automatic, light, or dark" });
    }

    try {
        const user = await User.findOne({ firebaseUid: req.user.uid });
        if (!user) return res.status(404).json({ message: "User profile not found" });
        if (theme === "automatic") {
            user.themePreferenceSource = "automatic";
            user.themePreference = getThemeForLoginTime();
        } else {
            user.themePreference = theme;
            user.themePreferenceSource = "manual";
        }
        await user.save();
        return res.json({
            themePreference: user.themePreference,
            source: user.themePreferenceSource
        });
    } catch (error) {
        console.error("Unable to save theme preference:", error);
        return res.status(500).json({ message: "Unable to save theme preference" });
    }
};

const revokeTrustedDevice = async (req, res) => {
    if (!mongoose.isValidObjectId(req.params.deviceId)) {
        return res.status(404).json({ message: "Trusted device not found" });
    }

    try {
        const user = await User.findOne({ firebaseUid: req.user.uid })
            .select("+trustedDevices.tokenHash");
        const device = user?.trustedDevices.id(req.params.deviceId);
        if (!user || !device) {
            return res.status(404).json({ message: "Trusted device not found" });
        }

        const currentToken = getCookieValue(req, DEVICE_COOKIE_NAME);
        const wasCurrentDevice = currentToken &&
            device.tokenHash === hashSecret(currentToken);
        await LoginEvent.create({
            firebaseUid: user.firebaseUid,
            status: "device_revoked",
            failureReason: "Trusted device removed by account owner",
            ...getEventMetadata(getLoginMetadata(req))
        });
        device.deleteOne();
        await user.save();

        if (wasCurrentDevice) {
            res.setHeader("Set-Cookie", createTrustedDeviceCookie("", 0));
        }
        return res.json({
            message: "Trusted device removed",
            currentDeviceRevoked: Boolean(wasCurrentDevice)
        });
    } catch (error) {
        console.error("Unable to revoke trusted device:", error);
        return res.status(500).json({ message: "Unable to revoke trusted device" });
    }
};

module.exports = {
    countRecentLoginCodes,
    beginAuthenticatorSetup,
    confirmAuthenticatorEnrollment,
    enableAuthenticator,
    getEmailDeliveryErrorMessage,
    getLoginOtpDeliveryStatus,
    deliverLoginOtp,
    getSecurityHistory,
    recordFailedPasswordLogin,
    resendLoginOtp,
    revokeTrustedDevice,
    sendOtpEmail,
    startLogin,
    updateThemePreference,
    verifyLoginOtp
};
