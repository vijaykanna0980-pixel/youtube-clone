const assert = require("node:assert/strict");
const nodemailer = require("nodemailer");
const {
    DEVICE_COOKIE_NAME,
    applyAutomaticTheme,
    getCookieValue,
    getLoginMetadata,
    getThemeForLoginTime,
    hashOtp,
    hashSecret,
    matchesTrustedDevice,
    parseUserAgent,
    verifyOtpHash
} = require("../services/loginSecurity");
const User = require("../models/user");
const LoginEvent = require("../models/LoginEvent");
const LoginChallenge = require("../models/LoginChallenge");
const requireTrustedDevice = require("../middleware/trustedDeviceMiddleware");
const {
    countRecentLoginCodes,
    deliverLoginOtp,
    getEmailDeliveryErrorMessage,
    sendOtpEmail,
    startLogin
} = require("../controllers/loginSecurityController");
const {
    createRecoveryCodes,
    decryptTotpSecret,
    encryptTotpSecret,
    generateTotpCode,
    generateTotpSecret,
    hashRecoveryCode,
    verifyTotpCode
} = require("../services/totp");

const originalResendApiKey = process.env.RESEND_API_KEY;
delete process.env.RESEND_API_KEY;
assert.match(
    getEmailDeliveryErrorMessage({ code: "LOGIN_EMAIL_NOT_CONFIGURED" }),
    /SMTP_HOST/
);
const originalSmtpHost = process.env.SMTP_HOST;
process.env.SMTP_HOST = "smtp.gmail.com";
assert.match(
    getEmailDeliveryErrorMessage({ code: "EAUTH", responseCode: 535 }),
    /Google App Password/
);
if (originalSmtpHost === undefined) delete process.env.SMTP_HOST;
else process.env.SMTP_HOST = originalSmtpHost;
assert.match(
    getEmailDeliveryErrorMessage({ code: "ETIMEDOUT" }),
    /SMTP server/
);
if (originalResendApiKey === undefined) delete process.env.RESEND_API_KEY;
else process.env.RESEND_API_KEY = originalResendApiKey;

const automaticPreference = { themePreference: "dark", themePreferenceSource: "automatic" };
assert.equal(applyAutomaticTheme(automaticPreference, new Date("2026-12-14T23:30:00.000Z")), "light");
const manualPreference = { themePreference: "light", themePreferenceSource: "manual" };
assert.equal(applyAutomaticTheme(manualPreference, new Date("2026-12-15T12:00:00.000Z")), "light");
assert.equal(manualPreference.themePreferenceSource, "manual");

assert.equal(getThemeForLoginTime(new Date("2026-12-14T23:29:59.000Z")), "dark");
assert.equal(getThemeForLoginTime(new Date("2026-12-14T23:30:00.000Z")), "light");
assert.equal(getThemeForLoginTime(new Date("2026-12-15T06:29:59.000Z")), "light");
assert.equal(getThemeForLoginTime(new Date("2026-12-15T06:30:00.000Z")), "dark");

const edge = parseUserAgent(
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131.0.0.0 Safari/537.36 Edg/131.0.0.0"
);
assert.deepEqual(edge.browser, { name: "Edge", version: "131.0.0.0" });
assert.equal(edge.operatingSystem, "Windows 10/11");
assert.equal(edge.deviceType, "Desktop");

const firefox = parseUserAgent(
    "Mozilla/5.0 (X11; Linux x86_64; rv:133.0) Gecko/20100101 Firefox/133.0"
);
assert.deepEqual(firefox.browser, { name: "Firefox", version: "133.0" });
assert.equal(firefox.operatingSystem, "Linux");

const iphone = parseUserAgent(
    "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 Version/18.1 Mobile/15E148 Safari/604.1"
);
assert.equal(iphone.deviceType, "Mobile");
assert.equal(iphone.deviceModel, "iPhone");

const android = parseUserAgent(
    "Mozilla/5.0 (Linux; Android 13; Pixel 7 Build/TQ3A.230805.001) AppleWebKit/537.36 Chrome/131.0.0.0 Mobile Safari/537.36"
);
assert.equal(android.deviceType, "Mobile");
assert.equal(android.deviceModel, "Pixel 7");

const salt = "test-salt";
const hash = hashOtp("123456", salt);
assert.equal(verifyOtpHash("123456", salt, hash), true);
assert.equal(verifyOtpHash("654321", salt, hash), false);
assert.notEqual(hashSecret("device-token"), "device-token");

const originalTotpEncryptionKey = process.env.TOTP_ENCRYPTION_KEY;
delete process.env.TOTP_ENCRYPTION_KEY;
assert.throws(
    () => encryptTotpSecret("test-secret"),
    { code: "TOTP_ENCRYPTION_KEY_MISSING" }
);
process.env.TOTP_ENCRYPTION_KEY = "login-security-test-key";
const totpSecret = generateTotpSecret();
assert.match(totpSecret, /^[A-Z2-7]{32}$/);
const totpNow = new Date("2026-12-17T12:00:00.000Z");
const totpCounter = Math.floor(totpNow.getTime() / 30_000);
const totpCode = generateTotpCode(totpSecret, totpCounter);
assert.equal(generateTotpCode("GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ", 1), "287082");
assert.equal(verifyTotpCode(totpSecret, totpCode, totpNow), totpCounter);
assert.equal(verifyTotpCode(totpSecret, totpCode, totpNow, totpCounter), null);
assert.equal(verifyTotpCode(totpSecret, "invalid", totpNow), null);
const encryptedTotpSecret = encryptTotpSecret(totpSecret);
assert.notEqual(encryptedTotpSecret, totpSecret);
assert.equal(decryptTotpSecret(encryptedTotpSecret), totpSecret);
const recoveryCodes = createRecoveryCodes();
assert.equal(recoveryCodes.length, 10);
assert.equal(new Set(recoveryCodes).size, recoveryCodes.length);
assert.match(recoveryCodes[0], /^[A-F0-9]{6}(-[A-F0-9]{6}){2}$/);
assert.equal(hashRecoveryCode(recoveryCodes[0]), hashRecoveryCode(recoveryCodes[0].toLowerCase()));
if (originalTotpEncryptionKey === undefined) delete process.env.TOTP_ENCRYPTION_KEY;
else process.env.TOTP_ENCRYPTION_KEY = originalTotpEncryptionKey;

assert.equal(
    getCookieValue(
        { headers: { cookie: `${DEVICE_COOKIE_NAME}=trusted%3Dtoken; other=value` } },
        DEVICE_COOKIE_NAME
    ),
    "trusted=token"
);

const metadata = {
    ipAddress: "203.0.113.10",
    browser: { name: "Chrome", version: "131.0" },
    operatingSystem: "Windows 10/11",
    deviceType: "Desktop",
    deviceModel: "",
    city: "Example City",
    state: "CA",
    country: "United States"
};
const trustedDevice = {
    tokenHash: hashSecret("trusted-token"),
    ...metadata,
    expiresAt: new Date("2027-01-01T00:00:00.000Z")
};
const now = new Date("2026-12-15T00:00:00.000Z");
assert.equal(
    matchesTrustedDevice(trustedDevice, trustedDevice.tokenHash, metadata, now),
    true
);
assert.equal(
    matchesTrustedDevice(
        trustedDevice,
        trustedDevice.tokenHash,
        { ...metadata, ipAddress: "203.0.113.11" },
        now
    ),
    false
);
assert.equal(
    matchesTrustedDevice(
        trustedDevice,
        trustedDevice.tokenHash,
        { ...metadata, browser: { name: "Firefox", version: "133" } },
        now
    ),
    false
);

const runMiddlewareTests = async () => {
const originalFetch = global.fetch;
const originalResendFrom = process.env.RESEND_FROM;
const originalApiKey = process.env.RESEND_API_KEY;
const mailEnvironmentKeys = [
    "BREVO_API_KEY",
    "BREVO_FROM",
    "SMTP_HOST",
    "SMTP_PORT",
    "SMTP_USER",
    "SMTP_PASS",
    "SMTP_FROM"
];
const smtpEnvironment = Object.fromEntries(
    mailEnvironmentKeys.map((key) => [key, process.env[key]])
);
const originalCreateTransport = nodemailer.createTransport;
let resendRequest;
let brevoRequest;
let smtpMessage;
process.env.RESEND_API_KEY = "test-api-key";
process.env.RESEND_FROM = "PlayTime <login@example.com>";
const successfulEmailFetch = async (url, options) => {
    if (url === "https://api.brevo.com/v3/smtp/email") brevoRequest = { url, options };
    else resendRequest = { url, options };
    return { ok: true, status: 200 };
};
global.fetch = successfulEmailFetch;
try {
    process.env.BREVO_API_KEY = "test-brevo-key";
    process.env.BREVO_FROM = "PlayTime <verified@example.com>";
    await sendOtpEmail({ name: "User", email: "user@example.com" }, "123456", 10);
    assert.equal(brevoRequest.url, "https://api.brevo.com/v3/smtp/email");
    assert.equal(brevoRequest.options.headers["api-key"], "test-brevo-key");
    const brevoPayload = JSON.parse(brevoRequest.options.body);
    assert.deepEqual(brevoPayload.sender, { name: "PlayTime", email: "verified@example.com" });
    assert.deepEqual(brevoPayload.to, [{ email: "user@example.com", name: "User" }]);
    assert.match(brevoPayload.textContent, /123456/);
    global.fetch = async () => ({ ok: false, status: 401 });
    await assert.rejects(
        sendOtpEmail({ name: "User", email: "user@example.com" }, "123456", 10),
        { code: "BREVO_AUTH_FAILED" }
    );
    assert.match(getEmailDeliveryErrorMessage({ code: "BREVO_AUTH_FAILED" }), /BREVO_API_KEY/);
    global.fetch = async () => ({ ok: false, status: 400 });
    await assert.rejects(
        sendOtpEmail({ name: "User", email: "user@example.com" }, "123456", 10),
        { code: "BREVO_SENDER_REJECTED" }
    );
    delete process.env.BREVO_API_KEY;
    global.fetch = successfulEmailFetch;

    process.env.SMTP_HOST = "smtp.gmail.com";
    process.env.SMTP_PORT = "587";
    process.env.SMTP_USER = "sender@gmail.com";
    process.env.SMTP_PASS = "test-app-password";
    process.env.SMTP_FROM = "sender@gmail.com";
    nodemailer.createTransport = () => ({
        sendMail: async (message) => { smtpMessage = message; }
    });
    await sendOtpEmail({ name: "User", email: "user@example.com" }, "123456", 10);
    assert.equal(smtpMessage.to, "user@example.com");
    assert.match(smtpMessage.text, /123456/);
    assert.equal(resendRequest, undefined);

    for (const key of Object.keys(smtpEnvironment)) delete process.env[key];
    nodemailer.createTransport = originalCreateTransport;
    await sendOtpEmail({ name: "<User>", email: "user@example.com" }, "123456", 10);
    assert.equal(resendRequest.url, "https://api.resend.com/emails");
    assert.equal(resendRequest.options.headers.Authorization, "Bearer test-api-key");
    const resendPayload = JSON.parse(resendRequest.options.body);
    assert.equal(resendPayload.to, "user@example.com");
    assert.match(resendPayload.html, /&lt;User&gt;/);

    global.fetch = async () => ({ ok: false, status: 401 });
    await assert.rejects(
        sendOtpEmail({ name: "User", email: "user@example.com" }, "123456", 10),
        { code: "RESEND_AUTH_FAILED" }
    );

    global.fetch = async () => ({ ok: false, status: 403 });
    await assert.rejects(
        sendOtpEmail({ name: "User", email: "user@example.com" }, "123456", 10),
        { code: "RESEND_ACCESS_DENIED" }
    );
    assert.match(
        getEmailDeliveryErrorMessage({ code: "RESEND_ACCESS_DENIED" }),
        /onboarding sender/
    );
} finally {
    global.fetch = originalFetch;
    nodemailer.createTransport = originalCreateTransport;
    for (const [key, value] of Object.entries(smtpEnvironment)) {
        if (value === undefined) delete process.env[key];
        else process.env[key] = value;
    }
    if (originalResendFrom === undefined) delete process.env.RESEND_FROM;
    else process.env.RESEND_FROM = originalResendFrom;
    if (originalApiKey === undefined) delete process.env.RESEND_API_KEY;
    else process.env.RESEND_API_KEY = originalApiKey;
}

const originalStartUserFindOneAndUpdate = User.findOneAndUpdate;
const originalStartCountDocuments = LoginEvent.countDocuments;
const originalEventCreate = LoginEvent.create;
const originalEventUpdateOne = LoginEvent.updateOne;
const originalChallengeDeleteMany = LoginChallenge.deleteMany;
const originalChallengeCreate = LoginChallenge.create;
const originalChallengeUpdateOne = LoginChallenge.updateOne;
const originalStartCreateTransport = nodemailer.createTransport;
const originalSetImmediate = global.setImmediate;
const startSmtpEnvironment = Object.fromEntries(
    mailEnvironmentKeys.map((key) => [key, process.env[key]])
);
const startResendApiKey = process.env.RESEND_API_KEY;
const startBrevoApiKey = process.env.BREVO_API_KEY;
const startBrevoFrom = process.env.BREVO_FROM;
let sentLoginEmail;
let createdChallenge;
let updatedLoginEvent;
let updatedChallenge;
let synchronizedProfile;
const startUser = {
    firebaseUid: "email-otp-user",
    email: "registered@example.com",
    name: "Test User",
    trustedDevices: [],
    totpEnabledAt: null,
    themePreference: "dark",
    themePreferenceSource: "automatic"
};
const knownDeviceToken = "known-device-token";
const startRequest = {
    user: { uid: startUser.firebaseUid, email: startUser.email },
    body: {
        name: startUser.name,
        profileImage: "https://example.com/avatar.png",
        forceEmailOtp: true
    },
    ip: "127.0.0.1",
    headers: {
        cookie: `${DEVICE_COOKIE_NAME}=${knownDeviceToken}`,
        "user-agent": "Mozilla/5.0 Chrome/131.0.0.0"
    }
};
startUser.trustedDevices = [{
    tokenHash: hashSecret(knownDeviceToken),
    ...getLoginMetadata(startRequest),
    trustedAt: new Date(),
    lastSeenAt: new Date(),
    expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000)
}];
assert.equal(
    matchesTrustedDevice(
        startUser.trustedDevices[0],
        hashSecret(knownDeviceToken),
        getLoginMetadata(startRequest)
    ),
    true
);
User.findOneAndUpdate = (filter, update, options) => {
    synchronizedProfile = { filter, update, options };
    return { select: async () => startUser };
};
LoginEvent.countDocuments = async () => 0;
LoginEvent.create = async (event) => ({ ...event, _id: "email-otp-login-event" });
LoginEvent.updateOne = async (filter, update) => {
    updatedLoginEvent = { filter, update };
};
LoginChallenge.deleteMany = async () => {};
LoginChallenge.create = async (challenge) => {
    createdChallenge = { ...challenge, _id: "507f1f77bcf86cd799439011" };
    return { ...createdChallenge, deleteOne: async () => {} };
};
LoginChallenge.updateOne = async (filter, update) => {
    updatedChallenge = { filter, update };
    return { matchedCount: 1 };
};
process.env.SMTP_HOST = "smtp.gmail.com";
process.env.SMTP_PORT = "587";
process.env.SMTP_USER = "sender@gmail.com";
process.env.SMTP_PASS = "test-app-password";
process.env.SMTP_FROM = "sender@gmail.com";
delete process.env.RESEND_API_KEY;
delete process.env.BREVO_API_KEY;
delete process.env.BREVO_FROM;
nodemailer.createTransport = () => ({
    sendMail: async (message) => { sentLoginEmail = message; }
});
global.setImmediate = (callback) => {
    global.queuedLoginDelivery = callback;
    return 0;
};
const loginResponse = {
    statusCode: 200,
    status(code) {
        this.statusCode = code;
        return this;
    },
    json(payload) {
        this.payload = payload;
        return this;
    }
};
try {
    await startLogin(startRequest, loginResponse);
    assert.equal(loginResponse.statusCode, 202);
    assert.equal(loginResponse.payload.verificationMethod, "email");
    assert.equal(loginResponse.payload.maskedEmail, "r*********@example.com");
    assert.equal(loginResponse.payload.deliveryStatus, "pending");
    assert.equal(synchronizedProfile.filter.firebaseUid, startUser.firebaseUid);
    assert.equal(synchronizedProfile.update.$set.email, startUser.email);
    assert.equal(synchronizedProfile.update.$set.profileImage, "https://example.com/avatar.png");
    assert.equal(synchronizedProfile.options.upsert, true);
    assert.equal(sentLoginEmail, undefined);
    assert.equal(createdChallenge.method, "email");
    assert.equal(LoginChallenge.schema.path("deliveryStatus").defaultValue, "pending");
    assert.equal(updatedLoginEvent, undefined);
    await deliverLoginOtp(createdChallenge, startUser, "123456", 10);
    assert.equal(sentLoginEmail.to, startUser.email);
    assert.equal(
        verifyOtpHash("123456", createdChallenge.otpSalt, createdChallenge.otpHash),
        true
    );
    assert.equal(updatedChallenge.update.$set.deliveryStatus, "sent");
    assert.equal(updatedLoginEvent.update.$set.status, "otp_required");
} finally {
    User.findOneAndUpdate = originalStartUserFindOneAndUpdate;
    LoginEvent.countDocuments = originalStartCountDocuments;
    LoginEvent.create = originalEventCreate;
    LoginEvent.updateOne = originalEventUpdateOne;
    LoginChallenge.deleteMany = originalChallengeDeleteMany;
    LoginChallenge.create = originalChallengeCreate;
    LoginChallenge.updateOne = originalChallengeUpdateOne;
    nodemailer.createTransport = originalStartCreateTransport;
    global.setImmediate = originalSetImmediate;
    delete global.queuedLoginDelivery;
    for (const [key, value] of Object.entries(startSmtpEnvironment)) {
        if (value === undefined) delete process.env[key];
        else process.env[key] = value;
    }
    if (startResendApiKey === undefined) delete process.env.RESEND_API_KEY;
    else process.env.RESEND_API_KEY = startResendApiKey;
    if (startBrevoApiKey === undefined) delete process.env.BREVO_API_KEY;
    else process.env.BREVO_API_KEY = startBrevoApiKey;
    if (startBrevoFrom === undefined) delete process.env.BREVO_FROM;
    else process.env.BREVO_FROM = startBrevoFrom;
}

const originalCountDocuments = LoginEvent.countDocuments;
let loginEventQuery;
LoginEvent.countDocuments = (query) => {
    loginEventQuery = query;
    return Promise.resolve(2);
};
try {
    const fixedNow = new Date("2026-12-17T12:00:00.000Z");
    assert.equal(await countRecentLoginCodes("test-user", fixedNow), 2);
    assert.equal(loginEventQuery.firebaseUid, "test-user");
    assert.deepEqual(loginEventQuery.status.$in, [
        "otp_delivery_pending",
        "otp_required",
        "otp_delivery_failed",
        "authenticator_required"
    ]);
    assert.deepEqual(loginEventQuery.createdAt.$gte, new Date("2026-12-17T11:00:00.000Z"));
    assert(LoginEvent.schema.path("status").enumValues.includes("otp_delivery_pending"));
    assert(LoginEvent.schema.path("status").enumValues.includes("authenticator_enrolled"));
} finally {
    LoginEvent.countDocuments = originalCountDocuments;
}

const originalFindOne = User.findOne;
assert.equal(User.schema.path("trustedDevices.tokenHash").options.select, false);
const trustedToken = "http-only-device-token";
const trustedMetadata = getLoginMetadata({
    ip: "127.0.0.1",
    headers: {
        cookie: `${DEVICE_COOKIE_NAME}=${trustedToken}`,
        "user-agent": "Mozilla/5.0 (X11; Linux x86_64; rv:133.0) Gecko/20100101 Firefox/133.0"
    }
});
User.findOne = () => ({
    select: async () => ({
        trustedDevices: [{
            tokenHash: hashSecret(trustedToken),
            ...trustedMetadata,
            expiresAt: new Date(Date.now() + 60_000)
        }]
    })
});

const response = {
    statusCode: 200,
    status(code) {
        this.statusCode = code;
        return this;
    },
    json(payload) {
        this.payload = payload;
        return this;
    }
};
let passed = false;
await requireTrustedDevice(
    {
        user: { uid: "test-user" },
        ip: "127.0.0.1",
        headers: {
            cookie: `${DEVICE_COOKIE_NAME}=${trustedToken}`,
            "user-agent": "Mozilla/5.0 (X11; Linux x86_64; rv:133.0) Gecko/20100101 Firefox/133.0"
        }
    },
    response,
    () => { passed = true; }
);
assert.equal(passed, true);

passed = false;
const untrustedResponse = { ...response, statusCode: 200, payload: undefined };
await requireTrustedDevice(
    {
        user: { uid: "test-user" },
        ip: "127.0.0.1",
        headers: {
            cookie: `${DEVICE_COOKIE_NAME}=different-token`,
            "user-agent": "Mozilla/5.0 (X11; Linux x86_64; rv:133.0) Gecko/20100101 Firefox/133.0"
        }
    },
    untrustedResponse,
    () => { passed = true; }
);
assert.equal(passed, false);
assert.equal(untrustedResponse.statusCode, 403);
assert.equal(untrustedResponse.payload.code, "LOGIN_VERIFICATION_REQUIRED");
User.findOne = originalFindOne;

console.log("Login security tests passed");
};

runMiddlewareTests().catch((error) => {
    console.error(error);
    process.exitCode = 1;
});
