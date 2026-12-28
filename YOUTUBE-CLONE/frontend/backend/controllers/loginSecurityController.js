const crypto = require("crypto");
const nodemailer = require("nodemailer");
const mongoose = require("mongoose");
const { getAuth } = require("firebase-admin/auth");
const firebaseAdminApp = require("../config/firebaseAdmin");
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
const EMAIL_AUTH_MAX_AGE_MS = 60 * 60 * 1000;
const EMAIL_LINK_RATE_WINDOW_MS = 24 * 60 * 60 * 1000;
const EMAIL_LINK_MAX_PER_RECIPIENT_PER_DAY = 5;
let gmailAccessToken = "";
let gmailAccessTokenExpiresAt = 0;
let gmailTokenRequest = null;
const emailLinkRequests = new Map();
const SMTP_CONNECTION_ERROR_CODES = new Set([
    "ETIMEDOUT",
    "ECONNECTION",
    "ECONNECTIONTIMEDOUT",
    "ECONNREFUSED",
    "EHOSTUNREACH",
    "ENETUNREACH",
    "EAI_AGAIN",
    "EDNS",
    "ESOCKET"
]);
const LOGIN_CODE_EVENT_STATUSES = [
    "otp_delivery_pending",
    "otp_required",
    "otp_delivery_failed",
    "authenticator_required"
];

const checkEmailLinkRateLimit = (key, limit, now) => {
    const recentRequests = (emailLinkRequests.get(key) || [])
        .filter((timestamp) => now - timestamp < EMAIL_LINK_RATE_WINDOW_MS);
    emailLinkRequests.set(key, recentRequests);
    if (recentRequests.length >= limit) {
        return {
            allowed: false,
            retryAfterSeconds: Math.max(
                1,
                Math.ceil((recentRequests[0] + EMAIL_LINK_RATE_WINDOW_MS - now) / 1000)
            )
        };
    }
    return { allowed: true, recentRequests };
};

const sendFirebaseEmailLink = async (req, res) => {
    const email = String(req.body?.email || "").trim().toLowerCase();
    if (!isValidEmailAddress(email)) {
        return res.status(400).json({ message: "Enter a valid email address." });
    }

    try {
        if (!getGmailApiConfig()) {
            const error = new Error("Gmail API delivery is not configured");
            error.code = "GMAIL_API_NOT_CONFIGURED";
            error.missingConfiguration = [
                "GMAIL_CLIENT_ID",
                "GMAIL_CLIENT_SECRET",
                "GMAIL_REFRESH_TOKEN",
                "GMAIL_FROM"
            ];
            throw error;
        }
    } catch (error) {
        console.error("Firebase sign-in link delivery is not configured:", error.code || error.message);
        return res.status(503).json({ message: getEmailDeliveryErrorMessage(error) });
    }

    const now = Date.now();
    const key = `email:${hashSecret(email)}`;
    const rateLimit = checkEmailLinkRateLimit(
        key,
        EMAIL_LINK_MAX_PER_RECIPIENT_PER_DAY,
        now
    );
    if (!rateLimit.allowed) {
        return res.status(429).json({
            message: `Too many sign-in links requested. Try again in ${Math.ceil(rateLimit.retryAfterSeconds / 3600)} hour(s).`
        });
    }
    rateLimit.recentRequests.push(now);
    emailLinkRequests.set(key, rateLimit.recentRequests);
    if (emailLinkRequests.size > 20000) {
        for (const [key, timestamps] of emailLinkRequests) {
            const recentRequests = timestamps.filter(
                (timestamp) => now - timestamp < EMAIL_LINK_RATE_WINDOW_MS
            );
            if (recentRequests.length) emailLinkRequests.set(key, recentRequests);
            else emailLinkRequests.delete(key);
        }
    }

    try {
        const configuredFrontendOrigin = process.env.FRONTEND_ORIGIN
            ?.split(",")[0]
            .trim();
        const frontendOrigin = new URL(
            configuredFrontendOrigin || "https://youtube-clone-11.onrender.com"
        ).origin;
        const link = await getAuth(firebaseAdminApp).generateSignInWithEmailLink(
            email,
            { url: frontendOrigin, handleCodeInApp: true }
        );
        const subject = "Your PlayTime sign-in link";
        const text = `Use this secure link to sign in to PlayTime:\n\n${link}\n\nIf you did not request this link, you can ignore this email.`;
        const html = `<p>Use this secure link to sign in to PlayTime:</p><p><a href="${escapeHtml(link)}">Sign in to PlayTime</a></p><p>If you did not request this link, you can ignore this email.</p>`;
        await sendWithGmailApi({
            user: { email },
            subject,
            text,
            html
        });
        return res.status(202).json({
            message: "If this email can sign in, a link has been sent."
        });
    } catch (error) {
        const deliveryMessage = getEmailDeliveryErrorMessage(error);
        console.error("Unable to send Firebase sign-in link:", error.code || error.message);
        const statusCode = error.code === "GMAIL_API_NOT_CONFIGURED" ? 503 : 500;
        return res.status(statusCode).json({
            message: error.code === "GMAIL_API_NOT_CONFIGURED"
                ? deliveryMessage
                : "Unable to send a sign-in link. Check the Firebase and Gmail API settings."
        });
    }
};

const countRecentLoginCodes = (firebaseUid, now = new Date()) =>
    LoginEvent.countDocuments({
        firebaseUid,
        status: { $in: LOGIN_CODE_EVENT_STATUSES },
        createdAt: { $gte: new Date(now.getTime() - LOGIN_CODE_WINDOW_MS) }
    });

const getLoginCodeRetryAfterSeconds = async (firebaseUid, now = new Date()) => {
    const oldestRequest = await LoginEvent.findOne({
        firebaseUid,
        status: { $in: LOGIN_CODE_EVENT_STATUSES },
        createdAt: { $gte: new Date(now.getTime() - LOGIN_CODE_WINDOW_MS) }
    }).sort({ createdAt: 1 }).select("createdAt").lean();
    if (!oldestRequest) return Math.ceil(LOGIN_CODE_WINDOW_MS / 1000);
    return Math.max(
        1,
        Math.ceil((oldestRequest.createdAt.getTime() + LOGIN_CODE_WINDOW_MS - now.getTime()) / 1000)
    );
};

const getEmailDeliveryErrorMessage = (error) => {
    if (error.code === "GMAIL_API_NOT_CONFIGURED") {
        return `Gmail API is not configured. Missing backend setting(s): ${error.missingConfiguration.join(", ")}.`;
    }

    if (error.code === "SMTP_EMAIL_NOT_CONFIGURED") {
        return `SMTP fallback is not configured. Missing backend setting(s): ${error.missingConfiguration.join(", ")}. Configure Gmail API OAuth credentials instead if the host blocks SMTP.`;
    }

    if (error.code === "GMAIL_OAUTH_FAILED") {
        return "Google rejected the Gmail OAuth credentials. Check the client ID, client secret, refresh token, and gmail.send permission.";
    }

    if (error.code === "GMAIL_API_AUTH_FAILED" || error.code === "GMAIL_API_FORBIDDEN") {
        return "Gmail API denied the send request. Re-authorize the Gmail account with the gmail.send permission and check its sending limits.";
    }

    if (error.code === "GMAIL_INVALID_ADDRESS") {
        return "GMAIL_FROM and the registered recipient email must be valid email addresses without line breaks.";
    }

    if (["GMAIL_NETWORK_ERROR", "GMAIL_TIMEOUT"].includes(error.code)) {
        return "The backend could not reach Google's Gmail API over HTTPS. Check outbound HTTPS access and Google API status.";
    }

    if (error.code === "GMAIL_API_REQUEST_FAILED") {
        return "Gmail did not accept the verification email. Check the Gmail account, OAuth permission, and sending limits.";
    }

    if (error.code === "EAUTH" || error.responseCode === 535) {
        if (/gmail|googlemail/i.test(process.env.SMTP_HOST || "")) {
            return "Gmail rejected the SMTP sign-in. Use your full Gmail address as SMTP_USER and SMTP_FROM, and a Google App Password (not your normal Gmail password) as SMTP_PASS. Enable 2-Step Verification, create an App Password in your Google Account, then set SMTP_HOST=smtp.gmail.com and SMTP_PORT=587 in the backend deployment.";
        }
        return "Your SMTP provider rejected the login credentials. Check SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASS, and SMTP_FROM in backend/.env. Use the provider's SMTP/app password, then restart the backend.";
    }

    if (SMTP_CONNECTION_ERROR_CODES.has(error.code)) {
        return "The backend cannot reach its SMTP server. This host may block outbound SMTP. Configure Gmail API OAuth credentials in Render to send OTP email over HTTPS.";
    }

    return "The backend could not send the login verification email. Check the Gmail API or SMTP settings and backend logs, then try again.";
};

const getMailer = () => {
    const SMTP_HOST = process.env.SMTP_HOST?.trim();
    const SMTP_USER = process.env.SMTP_USER?.trim();
    const isGmail = /^(smtp\.)?(gmail|googlemail)\.com$/i.test(SMTP_HOST || "");
    const configuredPassword = process.env.SMTP_PASS?.trim();
    const SMTP_PASS = isGmail ? configuredPassword?.replace(/\s/g, "") : configuredPassword;
    const SMTP_FROM = process.env.SMTP_FROM?.trim() || (isGmail ? SMTP_USER : "");
    const missingConfiguration = [
        ["SMTP_HOST", SMTP_HOST],
        ["SMTP_USER", SMTP_USER],
        ["SMTP_PASS", SMTP_PASS],
        ["SMTP_FROM", SMTP_FROM]
    ].filter(([, value]) => !value).map(([key]) => key);
    if (missingConfiguration.length) {
        const error = new Error("Email OTP delivery is not configured on the backend");
        error.code = "SMTP_EMAIL_NOT_CONFIGURED";
        error.missingConfiguration = missingConfiguration;
        throw error;
    }

    const port = Number(process.env.SMTP_PORT || 587);
    return {
        from: SMTP_FROM,
        transporter: nodemailer.createTransport({
            host: SMTP_HOST,
            port,
            secure: port === 465,
            requireTLS: isGmail && port === 587,
            connectionTimeout: 10000,
            greetingTimeout: 10000,
            socketTimeout: 15000,
            auth: { user: SMTP_USER, pass: SMTP_PASS }
        })
    };
};

const escapeHtml = (value) => String(value ?? "").replace(/[&<>"']/g, (character) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    "\"": "&quot;",
    "'": "&#39;"
})[character]);

const getGmailApiConfig = () => {
    const config = {
        clientId: process.env.GMAIL_CLIENT_ID?.trim(),
        clientSecret: process.env.GMAIL_CLIENT_SECRET?.trim(),
        refreshToken: process.env.GMAIL_REFRESH_TOKEN?.trim(),
        from: process.env.GMAIL_FROM?.trim()
    };
    const settingNames = {
        clientId: "GMAIL_CLIENT_ID",
        clientSecret: "GMAIL_CLIENT_SECRET",
        refreshToken: "GMAIL_REFRESH_TOKEN",
        from: "GMAIL_FROM"
    };
    const configured = Object.values(config).some(Boolean);
    if (!configured) return null;
    const missingConfiguration = Object.entries(config)
        .filter(([, value]) => !value)
        .map(([key]) => settingNames[key]);
    if (missingConfiguration.length) {
        const error = new Error("Gmail API credentials are incomplete");
        error.code = "GMAIL_API_NOT_CONFIGURED";
        error.missingConfiguration = missingConfiguration;
        throw error;
    }
    return config;
};

const isValidEmailAddress = (email) =>
    typeof email === "string" &&
    email.length <= 254 &&
    /^[^\s<>@\r\n]+@[^\s<>@\r\n]+\.[^\s<>@\r\n]+$/.test(email);

const getGmailAccessToken = async ({ clientId, clientSecret, refreshToken }) => {
    if (gmailAccessToken && gmailAccessTokenExpiresAt > Date.now() + 60_000) {
        return gmailAccessToken;
    }
    if (!gmailTokenRequest) {
        gmailTokenRequest = (async () => {
            let response;
            try {
                response = await fetch("https://oauth2.googleapis.com/token", {
                    method: "POST",
                    headers: { "Content-Type": "application/x-www-form-urlencoded" },
                    body: new URLSearchParams({
                        client_id: clientId,
                        client_secret: clientSecret,
                        refresh_token: refreshToken,
                        grant_type: "refresh_token"
                    }),
                    signal: AbortSignal.timeout(10000)
                });
            } catch (cause) {
                const error = new Error("Gmail OAuth token request failed", { cause });
                error.code = cause.name === "TimeoutError" || cause.name === "AbortError"
                    ? "GMAIL_TIMEOUT"
                    : "GMAIL_NETWORK_ERROR";
                throw error;
            }

            if (!response.ok) {
                const error = new Error(`Google rejected the Gmail OAuth token request with HTTP ${response.status}`);
                error.code = [400, 401].includes(response.status)
                    ? "GMAIL_OAUTH_FAILED"
                    : "GMAIL_API_REQUEST_FAILED";
                throw error;
            }

            let result;
            try {
                result = await response.json();
            } catch (cause) {
                const error = new Error("Google returned an invalid OAuth response", { cause });
                error.code = "GMAIL_API_REQUEST_FAILED";
                throw error;
            }
            if (typeof result?.access_token !== "string" || !result.access_token) {
                const error = new Error("Google OAuth response did not contain an access token");
                error.code = "GMAIL_OAUTH_FAILED";
                throw error;
            }
            gmailAccessToken = result.access_token;
            gmailAccessTokenExpiresAt = Date.now() + (Number(result.expires_in) || 3600) * 1000;
            return gmailAccessToken;
        })();
    }

    const request = gmailTokenRequest;
    try {
        return await request;
    } finally {
        if (gmailTokenRequest === request) gmailTokenRequest = null;
    }
};

const createGmailRawMessage = ({ from, to, subject, text, html }) => {
    const boundary = `gmail-otp-${crypto.randomBytes(12).toString("hex")}`;
    const encodeMimeBody = (body) =>
        Buffer.from(body, "utf8").toString("base64").replace(/.{1,76}/g, "$&\r\n").trim();
    const mimeMessage = [
        `From: ${from}`,
        `To: ${to}`,
        `Subject: ${subject}`,
        "MIME-Version: 1.0",
        `Content-Type: multipart/alternative; boundary="${boundary}"`,
        "",
        `--${boundary}`,
        "Content-Type: text/plain; charset=UTF-8",
        "Content-Transfer-Encoding: base64",
        "",
        encodeMimeBody(text),
        `--${boundary}`,
        "Content-Type: text/html; charset=UTF-8",
        "Content-Transfer-Encoding: base64",
        "",
        encodeMimeBody(html),
        `--${boundary}--`
    ].join("\r\n");
    return Buffer.from(mimeMessage, "utf8").toString("base64url");
};

const sendWithGmailApi = async ({ user, subject, text, html }) => {
    const config = getGmailApiConfig();
    if (!config) return false;
    if (!isValidEmailAddress(config.from) || !isValidEmailAddress(user.email)) {
        const error = new Error("Gmail sender or recipient email address is invalid");
        error.code = "GMAIL_INVALID_ADDRESS";
        throw error;
    }

    const accessToken = await getGmailAccessToken(config);
    let response;
    try {
        response = await fetch("https://gmail.googleapis.com/gmail/v1/users/me/messages/send", {
            method: "POST",
            headers: {
                Authorization: `Bearer ${accessToken}`,
                "Content-Type": "application/json"
            },
            body: JSON.stringify({
                raw: createGmailRawMessage({
                    from: config.from,
                    to: user.email,
                    subject,
                    text,
                    html
                })
            }),
            signal: AbortSignal.timeout(15000)
        });
    } catch (cause) {
        const error = new Error("Gmail API send request failed", { cause });
        error.code = cause.name === "TimeoutError" || cause.name === "AbortError"
            ? "GMAIL_TIMEOUT"
            : "GMAIL_NETWORK_ERROR";
        throw error;
    }

    if (!response.ok) {
        const error = new Error(`Gmail API rejected the verification email with HTTP ${response.status}`);
        error.code = response.status === 401
            ? "GMAIL_API_AUTH_FAILED"
            : response.status === 403
                ? "GMAIL_API_FORBIDDEN"
                : "GMAIL_API_REQUEST_FAILED";
        if (response.status === 401) {
            gmailAccessToken = "";
            gmailAccessTokenExpiresAt = 0;
        }
        throw error;
    }

    let result;
    try {
        result = await response.json();
    } catch (cause) {
        const error = new Error("Gmail API returned an invalid response", { cause });
        error.code = "GMAIL_API_REQUEST_FAILED";
        throw error;
    }
    if (typeof result?.id !== "string" || !result.id) {
        const error = new Error("Gmail API did not confirm the verification email");
        error.code = "GMAIL_API_REQUEST_FAILED";
        throw error;
    }
    return true;
};

const sendOtpEmail = async (user, otp, expiryMinutes) => {
    const subject = "PlayTime login verification code";
    const text = `Your PlayTime login code is ${otp}. It expires in ${expiryMinutes} minutes. If you did not request this, secure your account immediately.`;
    const html = `<p>Hello ${escapeHtml(user.name)},</p>
            <p>Your PlayTime login verification code is:</p>
            <p style="font-size:24px;font-weight:bold;letter-spacing:5px">${otp}</p>
            <p>This code expires in ${expiryMinutes} minutes. If you did not request it, secure your account immediately.</p>`;
    if (await sendWithGmailApi({ user, subject, text, html })) return;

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
    setImmediate(async () => {
        try {
            await deliverLoginOtp(challenge, user, otp, expiryMinutes);
        } catch (error) {
            console.error("Unable to update login verification delivery status:", error);
        }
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
        const forceEmailOtp = req.body?.forceEmailOtp === true;
        const [user, recentChallengesAtStart] = await Promise.all([
            User.findOneAndUpdate(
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
            ).select("+trustedDevices.tokenHash"),
            forceEmailOtp
                ? countRecentLoginCodes(req.user.uid)
                : Promise.resolve(null)
        ]);

        const now = new Date();
        const metadata = getLoginMetadata(req);
        const deviceToken = getCookieValue(req, DEVICE_COOKIE_NAME);
        const deviceTokenHash = deviceToken ? hashSecret(deviceToken) : "";
        const trustedDevice = user.trustedDevices.find(
            (device) => device.tokenHash === deviceTokenHash
        );

        if (
            !forceEmailOtp &&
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

        const emailLinkAuthTime = Number(req.user.auth_time) * 1000;
        const hasRecentVerifiedEmailAuth =
            req.user.email_verified === true &&
            req.user.firebase?.sign_in_provider === "password" &&
            Number.isFinite(emailLinkAuthTime) &&
            emailLinkAuthTime <= now.getTime() &&
            now.getTime() - emailLinkAuthTime <= EMAIL_AUTH_MAX_AGE_MS;
        if (hasRecentVerifiedEmailAuth) {
            const themePreference = applyAutomaticTheme(user, now);
            await setTrustedDevice(res, user, metadata, deviceToken, now);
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
        }

        if (!forceEmailOtp) {
            await LoginEvent.create({
                firebaseUid: user.firebaseUid,
                status: "email_link_required",
                ...getEventMetadata(metadata)
            });
            return res.status(202).json({
                verificationRequired: true,
                verificationMethod: "email_link",
                maskedEmail: maskEmail(user.email)
            });
        }

        const recentChallenges = recentChallengesAtStart ??
            await countRecentLoginCodes(user.firebaseUid, now);
        if (recentChallenges >= MAX_LOGIN_CODES_PER_HOUR) {
            const activeChallenge = await LoginChallenge.findOne({
                firebaseUid: user.firebaseUid,
                method: "email",
                usedAt: null,
                expiresAt: { $gt: now }
            }).sort({ createdAt: -1 });
            if (activeChallenge) {
                return res.status(202).json({
                    verificationRequired: true,
                    verificationMethod: "email",
                    challengeId: activeChallenge._id,
                    maskedEmail: maskEmail(activeChallenge.email),
                    deliveryStatus: activeChallenge.deliveryStatus || "pending",
                    deliveryError: activeChallenge.deliveryError || "",
                    expiresAt: activeChallenge.expiresAt
                });
            }

            await LoginEvent.create({
                firebaseUid: user.firebaseUid,
                status: "otp_rate_limited",
                failureReason: "Login verification request limit reached",
                ...getEventMetadata(metadata)
            });
            const retryAfterSeconds = await getLoginCodeRetryAfterSeconds(user.firebaseUid, now);
            return res.status(429).json({
                message: `Too many verification requests. Wait ${Math.ceil(retryAfterSeconds / 60)} minute(s) before trying again.`,
                retryAfterSeconds
            });
        }

        const [, loginEvent] = await Promise.all([
            LoginChallenge.deleteMany({ firebaseUid: user.firebaseUid, usedAt: null }),
            LoginEvent.create({
                firebaseUid: user.firebaseUid,
                status: "otp_delivery_pending",
                ...getEventMetadata(metadata)
            })
        ]);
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
        await Promise.all([
            LoginEvent.updateOne(
                { _id: challenge.loginEventId, firebaseUid: user.firebaseUid },
                { $set: { status: "verified", failureReason: "" } }
            ),
            LoginEvent.create({
                firebaseUid: user.firebaseUid,
                status: "verified",
                relatedEventId: challenge.loginEventId,
                ...getEventMetadata(metadata)
            })
        ]);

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
            method: "email",
            usedAt: null,
            expiresAt: { $gt: new Date() }
        });
        if (!challenge) {
            return res.status(400).json({ message: "This verification request expired. Sign in again." });
        }
        const resendCount = Number(challenge.resendCount || 0);
        if (resendCount >= MAX_OTP_RESENDS) {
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
        challenge.resendCount = resendCount + 1;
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
    getSecurityHistory,
    recordFailedPasswordLogin,
    resendLoginOtp,
    revokeTrustedDevice,
    sendFirebaseEmailLink,
    sendOtpEmail,
    startLogin,
    updateThemePreference,
    verifyLoginOtp
};
