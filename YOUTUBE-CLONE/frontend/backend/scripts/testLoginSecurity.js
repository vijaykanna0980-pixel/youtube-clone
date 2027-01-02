const assert = require("node:assert/strict");
const nodemailer = require("nodemailer");
const {
    DEVICE_COOKIE_NAME,
    applyAutomaticTheme,
    createTrustedDeviceCookie,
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
const firebaseAdminApp = require("../config/firebaseAdmin");
const { getAuth } = require("firebase-admin/auth");
const requireTrustedDevice = require("../middleware/trustedDeviceMiddleware");
const {
    countRecentLoginCodes,
    getEmailDeliveryErrorMessage,
    requestEmailOtpSignIn,
    resendLoginOtp,
    sendOtpEmail,
    startLogin,
    verifyEmailOtpSignIn,
    verifyLoginOtp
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

const smtpEnvironmentKeys = [
    "SMTP_HOST",
    "SMTP_PORT",
    "SMTP_USER",
    "SMTP_PASS",
    "SMTP_FROM"
];
const originalSmtpEnvironment = Object.fromEntries(
    smtpEnvironmentKeys.map((key) => [key, process.env[key]])
);
for (const key of smtpEnvironmentKeys) delete process.env[key];
process.env.SMTP_HOST = "smtp.gmail.com";
assert.match(
    getEmailDeliveryErrorMessage({ code: "EAUTH", responseCode: 535 }),
    /Google App Password/
);
for (const code of [
    "ETIMEDOUT",
    "ECONNECTION",
    "ECONNECTIONTIMEDOUT",
    "ECONNREFUSED",
    "EHOSTUNREACH",
    "ENETUNREACH",
    "EAI_AGAIN",
    "EDNS",
    "ESOCKET"
]) {
    assert.match(
        getEmailDeliveryErrorMessage({ code }),
        /use Firebase email-link sign-in/
    );
}
for (const [key, value] of Object.entries(originalSmtpEnvironment)) {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
}

const originalNodeEnvironment = process.env.NODE_ENV;
process.env.NODE_ENV = "production";
const productionDeviceCookie = createTrustedDeviceCookie("trusted-token", 3600);
assert.match(productionDeviceCookie, /SameSite=None/);
assert.match(productionDeviceCookie, /; Secure/);
process.env.NODE_ENV = "development";
const developmentDeviceCookie = createTrustedDeviceCookie("trusted-token", 3600);
assert.match(developmentDeviceCookie, /SameSite=Lax/);
assert.doesNotMatch(developmentDeviceCookie, /; Secure/);
if (originalNodeEnvironment === undefined) delete process.env.NODE_ENV;
else process.env.NODE_ENV = originalNodeEnvironment;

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
const mailEnvironment = Object.fromEntries(
    smtpEnvironmentKeys.map((key) => [key, process.env[key]])
);
const originalCreateTransport = nodemailer.createTransport;
let smtpMessage;
let smtpOptions;
try {
    process.env.SMTP_HOST = "smtp.gmail.com";
    process.env.SMTP_PORT = "587";
    process.env.SMTP_USER = "sender@gmail.com";
    process.env.SMTP_PASS = "test app password";
    delete process.env.SMTP_FROM;
    nodemailer.createTransport = (options) => {
        smtpOptions = options;
        return {
        sendMail: async (message) => { smtpMessage = message; }
        };
    };
    await sendOtpEmail({ name: "User", email: "user@example.com" }, "123456", 10);
    assert.equal(smtpMessage.to, "user@example.com");
    assert.equal(smtpMessage.from, "sender@gmail.com");
    assert.match(smtpMessage.text, /123456/);
    assert.equal(smtpOptions.host, "smtp.gmail.com");
    assert.equal(smtpOptions.port, 587);
    assert.equal(smtpOptions.secure, false);
    assert.equal(smtpOptions.requireTLS, true);
    assert.equal(smtpOptions.auth.pass, "testapppassword");

    process.env.SMTP_FROM = "different@gmail.com";
    await assert.rejects(
        sendOtpEmail({ name: "User", email: "user@example.com" }, "123456", 10),
        { code: "SMTP_FROM_MISMATCH" }
    );
    assert.match(
        getEmailDeliveryErrorMessage({ code: "SMTP_FROM_MISMATCH" }),
        /SMTP_FROM must be the same email address as SMTP_USER/
    );

    for (const key of Object.keys(mailEnvironment)) delete process.env[key];
    nodemailer.createTransport = originalCreateTransport;
    process.env.SMTP_HOST = "smtp.gmail.com";
    process.env.SMTP_USER = "sender@gmail.com";
    delete process.env.SMTP_PASS;
    await assert.rejects(
        sendOtpEmail({ name: "User", email: "user@example.com" }, "123456", 10),
        { code: "SMTP_EMAIL_NOT_CONFIGURED" }
    );
    assert.match(
        getEmailDeliveryErrorMessage({
            code: "SMTP_EMAIL_NOT_CONFIGURED",
            missingConfiguration: ["SMTP_PASS"]
        }),
        /SMTP_PASS/
    );

} finally {
    nodemailer.createTransport = originalCreateTransport;
    for (const [key, value] of Object.entries(mailEnvironment)) {
        if (value === undefined) delete process.env[key];
        else process.env[key] = value;
    }
}

const originalStartUserFindOneAndUpdate = User.findOneAndUpdate;
const originalStartUserFindOne = User.findOne;
const originalStartCountDocuments = LoginEvent.countDocuments;
const originalEventCreate = LoginEvent.create;
const originalEventUpdateOne = LoginEvent.updateOne;
const originalChallengeDeleteMany = LoginChallenge.deleteMany;
const originalChallengeCreate = LoginChallenge.create;
const originalChallengeUpdateOne = LoginChallenge.updateOne;
const originalStartChallengeFindOneAndUpdate = LoginChallenge.findOneAndUpdate;
const originalStartCreateTransport = nodemailer.createTransport;
const originalSetImmediate = global.setImmediate;
const firebaseAuth = getAuth(firebaseAdminApp);
const originalFirebaseAuthMethods = {
    getUserByEmail: firebaseAuth.getUserByEmail,
    getUser: firebaseAuth.getUser,
    createCustomToken: firebaseAuth.createCustomToken,
    updateUser: firebaseAuth.updateUser
};
const startSmtpEnvironment = Object.fromEntries(
    smtpEnvironmentKeys.map((key) => [key, process.env[key]])
);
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
    await global.queuedLoginDelivery();
    assert.equal(sentLoginEmail.to, startUser.email);
    const emailedOtp = sentLoginEmail.text.match(/\b\d{6}\b/)?.[0];
    assert.equal(
        verifyOtpHash(emailedOtp, createdChallenge.otpSalt, createdChallenge.otpHash),
        true
    );
    assert.equal(updatedChallenge.update.$set.deliveryStatus, "sent");
    assert.equal(updatedLoginEvent.update.$set.status, "otp_required");

    const savedTrustedDevices = startUser.trustedDevices;
    startUser.trustedDevices = [];
    startUser.save = async () => {};
    const linkResponse = {
        ...loginResponse,
        statusCode: 200,
        headers: {},
        setHeader(name, value) {
            this.headers[name] = value;
        }
    };
    const emailLinkRequest = {
        ...startRequest,
        user: {
            ...startRequest.user,
            email_verified: true,
            auth_time: Math.floor(Date.now() / 1000),
            firebase: { sign_in_provider: "password" }
        },
        body: { ...startRequest.body, forceEmailOtp: false }
    };
    const previousChallenge = createdChallenge;
    await startLogin(emailLinkRequest, linkResponse);
    assert.equal(linkResponse.statusCode, 202);
    assert.equal(linkResponse.payload.verificationRequired, true);
    assert.equal(linkResponse.payload.verificationMethod, "email_link");
    assert.equal(createdChallenge, previousChallenge);

    for (const verifiedProvider of ["emailLink", "custom"]) {
        const verifiedResponse = {
            ...loginResponse,
            statusCode: 200,
            payload: undefined,
            headers: {},
            setHeader(name, value) {
                this.headers[name] = value;
            }
        };
        await startLogin({
            ...emailLinkRequest,
            user: {
                ...emailLinkRequest.user,
                ...(verifiedProvider === "custom" ? { emailOtpVerified: true } : {}),
                firebase: { sign_in_provider: verifiedProvider }
            }
        }, verifiedResponse);
        assert.equal(verifiedResponse.statusCode, 200);
        assert.equal(verifiedResponse.payload.verified, true);
        assert.match(verifiedResponse.headers["Set-Cookie"], /HttpOnly/i);
        assert.equal(createdChallenge, previousChallenge);
    }

    const staleLinkResponse = { ...loginResponse, statusCode: 200, payload: undefined };
    await startLogin({
        ...emailLinkRequest,
        user: {
            ...emailLinkRequest.user,
            auth_time: Math.floor(Date.now() / 1000) - 60 * 60 - 1
        }
    }, staleLinkResponse);
    assert.equal(staleLinkResponse.statusCode, 202);
    assert.equal(staleLinkResponse.payload.verificationMethod, "email_link");
    assert.equal(createdChallenge, previousChallenge);

    const externalProviderResponse = { ...loginResponse, statusCode: 200, payload: undefined };
    await startLogin({
        ...emailLinkRequest,
        user: {
            ...emailLinkRequest.user,
            firebase: { sign_in_provider: "google.com" }
        }
    }, externalProviderResponse);
    assert.equal(externalProviderResponse.statusCode, 202);
    assert.equal(externalProviderResponse.payload.verificationMethod, "email_link");

    const mockStartFindOneAndUpdate = User.findOneAndUpdate;
    const mockStartFindOne = User.findOne;
    const existingEmailUser = {
        _id: "existing-user-record",
        firebaseUid: "previous-firebase-uid",
        email: startUser.email,
        name: "Previous Name",
        profileImage: "https://example.com/previous-avatar.png",
        trustedDevices: [{ tokenHash: "old-device" }],
        themePreference: "dark",
        themePreferenceSource: "automatic",
        save: async () => {}
    };
    const linkedUser = {
        ...existingEmailUser,
        firebaseUid: "current-firebase-uid",
        trustedDevices: []
    };
    let userSyncCall = 0;
    let linkedUserUpdate;
    User.findOne = (filter) => {
        if (filter.firebaseUid) return Promise.resolve(null);
        return { select: async () => existingEmailUser };
    };
    User.findOneAndUpdate = (filter, update) => {
        userSyncCall += 1;
        if (userSyncCall === 1) {
            return {
                select: async () => {
                    const error = new Error("Duplicate email");
                    error.code = 11000;
                    throw error;
                }
            };
        }
        linkedUserUpdate = { filter, update };
        return { select: async () => linkedUser };
    };
    const migratedLoginResponse = {
        ...loginResponse,
        statusCode: 200,
        payload: undefined,
        headers: {},
        setHeader(name, value) {
            this.headers[name] = value;
        }
    };
    await startLogin({
        ...emailLinkRequest,
        body: { ...emailLinkRequest.body, name: "", profileImage: "" },
        user: {
            ...emailLinkRequest.user,
            uid: "current-firebase-uid",
            firebase: { sign_in_provider: "emailLink" }
        }
    }, migratedLoginResponse);
    assert.equal(migratedLoginResponse.statusCode, 200);
    assert.equal(linkedUserUpdate.update.$set.firebaseUid, "current-firebase-uid");
    assert.equal(linkedUserUpdate.update.$set.name, "Previous Name");
    assert.equal(linkedUserUpdate.update.$set.profileImage, "https://example.com/previous-avatar.png");
    assert.deepEqual(linkedUserUpdate.update.$set.trustedDevices, []);
    User.findOneAndUpdate = mockStartFindOneAndUpdate;
    User.findOne = mockStartFindOne;

    firebaseAuth.getUserByEmail = async (email) => ({
        uid: startUser.firebaseUid,
        email,
        emailVerified: true,
        disabled: false,
        displayName: startUser.name
    });
    const otpRequestResponse = { ...loginResponse, statusCode: 200, payload: undefined };
    await requestEmailOtpSignIn({
        body: { email: startUser.email },
        ip: "127.0.0.1",
        headers: { "user-agent": "Mozilla/5.0 Chrome/131.0.0.0" }
    }, otpRequestResponse);
    assert.equal(otpRequestResponse.statusCode, 202);
    assert.equal(createdChallenge.email, startUser.email);
    const fallbackOtp = sentLoginEmail.text.match(/\b\d{6}\b/)?.[0];
    assert.equal(
        verifyOtpHash(fallbackOtp, createdChallenge.otpSalt, createdChallenge.otpHash),
        true
    );

    firebaseAuth.getUser = async (uid) => ({
        uid,
        email: startUser.email,
        emailVerified: true,
        disabled: false
    });
    firebaseAuth.createCustomToken = async (uid, claims) => {
        assert.equal(uid, startUser.firebaseUid);
        assert.equal(claims.emailOtpVerified, true);
        return "test-email-otp-custom-token";
    };
    LoginChallenge.findOneAndUpdate = async () => ({
        ...createdChallenge,
        attempts: 1,
        usedAt: null,
        save: async () => {}
    });
    const otpVerifyResponse = { ...loginResponse, statusCode: 200, payload: undefined };
    await verifyEmailOtpSignIn({
        body: { challengeId: createdChallenge._id, code: fallbackOtp },
        ip: "127.0.0.1",
        headers: { "user-agent": "Mozilla/5.0 Chrome/131.0.0.0" }
    }, otpVerifyResponse);
    assert.equal(otpVerifyResponse.statusCode, 200);
    assert.equal(otpVerifyResponse.payload.customToken, "test-email-otp-custom-token");

    firebaseAuth.getUserByEmail = async () => {
        const error = new Error("Missing Firebase Admin credentials");
        error.code = "app/invalid-credential";
        throw error;
    };
    const adminConfigResponse = { ...loginResponse, statusCode: 200, payload: undefined };
    await requestEmailOtpSignIn({
        body: { email: startUser.email },
        ip: "127.0.0.1",
        headers: { "user-agent": "Mozilla/5.0 Chrome/131.0.0.0" }
    }, adminConfigResponse);
    assert.equal(adminConfigResponse.statusCode, 503);
    assert.match(adminConfigResponse.payload.message, /FIREBASE_SERVICE_ACCOUNT_JSON/);
    startUser.trustedDevices = savedTrustedDevices;
} finally {
    User.findOneAndUpdate = originalStartUserFindOneAndUpdate;
    User.findOne = originalStartUserFindOne;
    LoginEvent.countDocuments = originalStartCountDocuments;
    LoginEvent.create = originalEventCreate;
    LoginEvent.updateOne = originalEventUpdateOne;
    LoginChallenge.deleteMany = originalChallengeDeleteMany;
    LoginChallenge.create = originalChallengeCreate;
    LoginChallenge.updateOne = originalChallengeUpdateOne;
    LoginChallenge.findOneAndUpdate = originalStartChallengeFindOneAndUpdate;
    nodemailer.createTransport = originalStartCreateTransport;
    global.setImmediate = originalSetImmediate;
    Object.assign(firebaseAuth, originalFirebaseAuthMethods);
    delete global.queuedLoginDelivery;
    for (const [key, value] of Object.entries(startSmtpEnvironment)) {
        if (value === undefined) delete process.env[key];
        else process.env[key] = value;
    }
}

const originalResendChallengeFindOne = LoginChallenge.findOne;
const originalResendChallengeUpdateOne = LoginChallenge.updateOne;
const originalResendUserFindOne = User.findOne;
const originalResendEventUpdateOne = LoginEvent.updateOne;
const originalResendCreateTransport = nodemailer.createTransport;
const originalResendSetImmediate = global.setImmediate;
const resendSmtpEnvironment = Object.fromEntries(
    smtpEnvironmentKeys.map((key) => [key, process.env[key]])
);
let resendEmail;
let resendEventUpdate;
let resendChallengeUpdate;
let queuedResendDelivery;
const resendChallenge = {
    _id: "507f1f77bcf86cd799439011",
    firebaseUid: "email-otp-user",
    loginEventId: "email-otp-login-event",
    method: "email",
    deliveryStatus: "sent",
    deliveryError: "",
    otpHash: "old-hash",
    otpSalt: "old-salt",
    attempts: 2,
    resendCount: 0,
    lastSentAt: new Date(Date.now() - 61_000),
    expiresAt: new Date(Date.now() + 60_000),
    usedAt: null,
    save: async () => {}
};
LoginChallenge.findOne = async () => resendChallenge;
LoginChallenge.updateOne = async (filter, update) => {
    resendChallengeUpdate = { filter, update };
    return { matchedCount: 1 };
};
User.findOne = () => ({ select: async () => startUser });
LoginEvent.updateOne = async (filter, update) => {
    resendEventUpdate = { filter, update };
};
process.env.SMTP_HOST = "smtp.gmail.com";
process.env.SMTP_PORT = "587";
process.env.SMTP_USER = "sender@gmail.com";
process.env.SMTP_PASS = "test-app-password";
process.env.SMTP_FROM = "sender@gmail.com";
nodemailer.createTransport = () => ({
    sendMail: async (message) => { resendEmail = message; }
});
global.setImmediate = (callback) => {
    queuedResendDelivery = callback;
    return 0;
};
const resendResponse = {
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
    await resendLoginOtp(
        { user: { uid: "email-otp-user" }, body: { challengeId: resendChallenge._id } },
        resendResponse
    );
    assert.equal(resendResponse.statusCode, 200);
    assert.equal(resendResponse.payload.deliveryStatus, "pending");
    assert.equal(resendChallenge.resendCount, 1);
    assert.equal(resendChallenge.attempts, 0);
    assert.equal(resendChallenge.deliveryStatus, "pending");
    assert.equal(resendEventUpdate.update.$set.status, "otp_delivery_pending");
    await queuedResendDelivery();
    assert.equal(resendEmail.to, startUser.email);
    const resentOtp = resendEmail.text.match(/\b\d{6}\b/)?.[0];
    assert.equal(verifyOtpHash(resentOtp, resendChallenge.otpSalt, resendChallenge.otpHash), true);
    assert.equal(resendChallengeUpdate.update.$set.deliveryStatus, "sent");
    assert.equal(resendEventUpdate.update.$set.status, "otp_required");

    resendChallenge.lastSentAt = new Date();
    resendChallenge.deliveryStatus = "sent";
    const rateLimitedResponse = {
        ...resendResponse,
        statusCode: 200,
        payload: undefined
    };
    await resendLoginOtp(
        { user: { uid: "email-otp-user" }, body: { challengeId: resendChallenge._id } },
        rateLimitedResponse
    );
    assert.equal(rateLimitedResponse.statusCode, 429);
} finally {
    LoginChallenge.findOne = originalResendChallengeFindOne;
    LoginChallenge.updateOne = originalResendChallengeUpdateOne;
    User.findOne = originalResendUserFindOne;
    LoginEvent.updateOne = originalResendEventUpdateOne;
    nodemailer.createTransport = originalResendCreateTransport;
    global.setImmediate = originalResendSetImmediate;
    for (const [key, value] of Object.entries(resendSmtpEnvironment)) {
        if (value === undefined) delete process.env[key];
        else process.env[key] = value;
    }
}

const originalVerifyChallengeFindOneAndUpdate = LoginChallenge.findOneAndUpdate;
const originalVerifyUserFindOne = User.findOne;
const originalVerifyEventUpdateOne = LoginEvent.updateOne;
const originalVerifyEventCreate = LoginEvent.create;
const verifyChallenge = {
    _id: "507f1f77bcf86cd799439011",
    firebaseUid: "verified-user",
    loginEventId: "verified-login-event",
    method: "email",
    otpHash: hashOtp("123456", "verify-test-salt"),
    otpSalt: "verify-test-salt",
    attempts: 1,
    save: async () => {}
};
let verifiedParentEvent;
LoginChallenge.findOneAndUpdate = async () => verifyChallenge;
User.findOne = () => ({
    select: async () => ({
        firebaseUid: verifyChallenge.firebaseUid,
        trustedDevices: [],
        themePreference: "dark",
        themePreferenceSource: "automatic",
        save: async () => {}
    })
});
LoginEvent.updateOne = async (filter, update) => {
    verifiedParentEvent = { filter, update };
};
LoginEvent.create = async () => ({});
const verifyResponse = {
    statusCode: 200,
    headers: {},
    setHeader(name, value) {
        this.headers[name] = value;
    },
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
    await verifyLoginOtp(
        {
            user: { uid: verifyChallenge.firebaseUid },
            body: { challengeId: verifyChallenge._id, code: "123456" },
            ip: "127.0.0.1",
            headers: { "user-agent": "Mozilla/5.0 Chrome/131.0.0.0" }
        },
        verifyResponse
    );
    assert.equal(verifyResponse.statusCode, 200);
    assert.equal(verifiedParentEvent.filter._id, verifyChallenge.loginEventId);
    assert.equal(verifiedParentEvent.update.$set.status, "verified");
} finally {
    LoginChallenge.findOneAndUpdate = originalVerifyChallengeFindOneAndUpdate;
    User.findOne = originalVerifyUserFindOne;
    LoginEvent.updateOne = originalVerifyEventUpdateOne;
    LoginEvent.create = originalVerifyEventCreate;
}

const originalRateLimitUserFindOneAndUpdate = User.findOneAndUpdate;
const originalRateLimitCountDocuments = LoginEvent.countDocuments;
const originalRateLimitEventCreate = LoginEvent.create;
const originalRateLimitEventFindOne = LoginEvent.findOne;
const originalRateLimitChallengeFindOne = LoginChallenge.findOne;
const originalRateLimitChallengeDeleteMany = LoginChallenge.deleteMany;
let rateLimitEventCreate;
let rateLimitChallengeDeleted = false;
const unexpiredChallenge = {
    _id: "507f1f77bcf86cd799439011",
    email: "registered@example.com",
    deliveryStatus: "sent",
    expiresAt: new Date(Date.now() + 60_000)
};
User.findOneAndUpdate = () => ({ select: async () => startUser });
LoginEvent.countDocuments = async () => 5;
LoginEvent.create = async (event) => {
    rateLimitEventCreate = event;
    return event;
};
LoginChallenge.findOne = () => ({
    sort: async () => unexpiredChallenge
});
LoginChallenge.deleteMany = async () => {
    rateLimitChallengeDeleted = true;
};
const rateLimitedLoginResponse = {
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
    await startLogin(startRequest, rateLimitedLoginResponse);
    assert.equal(rateLimitedLoginResponse.statusCode, 202);
    assert.equal(rateLimitedLoginResponse.payload.challengeId, unexpiredChallenge._id);
    assert.equal(rateLimitedLoginResponse.payload.deliveryStatus, "sent");
    assert.equal(rateLimitEventCreate, undefined);
    assert.equal(rateLimitChallengeDeleted, false);

    LoginChallenge.findOne = () => ({
        sort: async () => null
    });
    LoginEvent.findOne = () => ({
        sort() { return this; },
        select() { return this; },
        lean: async () => ({ createdAt: new Date(Date.now() - 30 * 60 * 1000) })
    });
    const expiredChallengeResponse = {
        ...rateLimitedLoginResponse,
        statusCode: 200,
        payload: undefined
    };
    await startLogin(startRequest, expiredChallengeResponse);
    assert.equal(expiredChallengeResponse.statusCode, 429);
    assert(expiredChallengeResponse.payload.retryAfterSeconds > 0);
    assert.match(expiredChallengeResponse.payload.message, /minute/);
} finally {
    User.findOneAndUpdate = originalRateLimitUserFindOneAndUpdate;
    LoginEvent.countDocuments = originalRateLimitCountDocuments;
    LoginEvent.create = originalRateLimitEventCreate;
    LoginEvent.findOne = originalRateLimitEventFindOne;
    LoginChallenge.findOne = originalRateLimitChallengeFindOne;
    LoginChallenge.deleteMany = originalRateLimitChallengeDeleteMany;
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
    assert(LoginEvent.schema.path("status").enumValues.includes("email_link_required"));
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
