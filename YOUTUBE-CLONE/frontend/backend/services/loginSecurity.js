const crypto = require("crypto");
const net = require("net");
const geoip = require("geoip-lite");

const DEVICE_COOKIE_NAME = "mytube_trusted_device";
const MAX_OTP_ATTEMPTS = 5;
const MAX_OTP_RESENDS = 3;
const OTP_RESEND_DELAY_MS = 60 * 1000;

const parseUserAgent = (userAgent = "") => {
    const ua = String(userAgent);
    const browserPatterns = [
        ["Edge", /(?:EdgA|EdgiOS|Edg|Edge)\/([\d.]+)/i],
        ["Opera", /(?:OPR|Opera)\/([\d.]+)/i],
        ["Samsung Internet", /SamsungBrowser\/([\d.]+)/i],
        ["Firefox", /(?:Firefox|FxiOS)\/([\d.]+)/i],
        ["Chrome", /(?:Chrome|CriOS)\/([\d.]+)/i],
        ["Safari", /Version\/([\d.]+).*Safari/i]
    ];
    const browser = browserPatterns.find(([, pattern]) => pattern.test(ua));
    const browserVersion = browser ? ua.match(browser[1])[1] : "";

    let operatingSystem = "Unknown";
    if (/Windows NT 10\.0/i.test(ua)) operatingSystem = "Windows 10/11";
    else if (/Windows NT 6\.3/i.test(ua)) operatingSystem = "Windows 8.1";
    else if (/Windows NT 6\.1/i.test(ua)) operatingSystem = "Windows 7";
    else if (/Android\s+([\d.]+)/i.test(ua)) operatingSystem = `Android ${ua.match(/Android\s+([\d.]+)/i)[1]}`;
    else if (/(?:iPhone|iPad|iPod).*OS\s([\d_]+)/i.test(ua)) {
        operatingSystem = `iOS ${ua.match(/OS\s([\d_]+)/i)[1].replace(/_/g, ".")}`;
    } else if (/Mac OS X\s?([\d_.]+)?/i.test(ua)) {
        const version = ua.match(/Mac OS X\s?([\d_.]+)?/i)[1];
        operatingSystem = version ? `macOS ${version.replace(/_/g, ".")}` : "macOS";
    } else if (/Linux/i.test(ua)) operatingSystem = "Linux";

    let deviceType = "Desktop";
    if (/iPad|Tablet/i.test(ua) || (/Android/i.test(ua) && !/Mobile/i.test(ua))) {
        deviceType = "Tablet";
    } else if (/Mobi|iPhone|iPod|Android.*Mobile/i.test(ua)) {
        deviceType = "Mobile";
    } else if (!ua) {
        deviceType = "Unknown";
    }

    let deviceModel = "";
    const androidModel = ua.match(/Android[^;)]*;\s*([^;)]+?)(?:\s+Build\/[^;)]+)?[;)]/i);
    if (androidModel) deviceModel = androidModel[1].trim();
    else if (/iPad/i.test(ua)) deviceModel = "iPad";
    else if (/iPhone/i.test(ua)) deviceModel = "iPhone";
    else if (/iPod/i.test(ua)) deviceModel = "iPod";

    return {
        browser: {
            name: browser?.[0] || (ua ? "Other" : "Unknown"),
            version: browserVersion
        },
        operatingSystem,
        deviceType,
        deviceModel
    };
};

const normalizeIp = (ipAddress = "") => {
    const ip = String(ipAddress).replace(/^::ffff:/i, "").trim();
    const normalizedIp = ip === "::1" ? "127.0.0.1" : ip;
    return net.isIP(normalizedIp) ? normalizedIp : "";
};

const getLoginMetadata = (request) => {
    const ipAddress = normalizeIp(request.ip || request.socket?.remoteAddress);
    const userAgent = request.get?.("user-agent") || request.headers?.["user-agent"] || "";
    const parsedAgent = parseUserAgent(userAgent);
    const geo = geoip.lookup(ipAddress);
    const country = geo?.country
        ? new Intl.DisplayNames(["en"], { type: "region" }).of(geo.country) || geo.country
        : "";

    return {
        ipAddress,
        ...parsedAgent,
        city: geo?.city || "",
        state: geo?.region || "",
        country,
        approximateLocation: geo?.ll?.length === 2
            ? {
                latitude: Math.round(geo.ll[0] * 100) / 100,
                longitude: Math.round(geo.ll[1] * 100) / 100
            }
            : null
    };
};

const getCookieValue = (request, name) => {
    const cookieHeader = request.headers?.cookie || "";
    const cookie = cookieHeader.split(";").map((part) => part.trim())
        .find((part) => part.startsWith(`${name}=`));
    if (!cookie) return "";
    try {
        return decodeURIComponent(cookie.slice(name.length + 1));
    } catch (error) {
        return "";
    }
};

const hashSecret = (secret) =>
    crypto.createHash("sha256").update(String(secret)).digest("hex");

const hashOtp = (otp, salt) =>
    crypto.scryptSync(String(otp), salt, 64).toString("hex");

const verifyOtpHash = (otp, salt, expectedHash) => {
    const actual = Buffer.from(hashOtp(otp, salt), "hex");
    const expected = Buffer.from(expectedHash, "hex");
    return actual.length === expected.length &&
        crypto.timingSafeEqual(actual, expected);
};

const createOtp = () => String(crypto.randomInt(100000, 1000000));

const getTrustPeriodDays = () => {
    const configuredDays = Number.parseInt(process.env.LOGIN_TRUST_DAYS || "30", 10);
    return Number.isInteger(configuredDays) && configuredDays >= 1 && configuredDays <= 365
        ? configuredDays
        : 30;
};

const getOtpExpiryMinutes = () => {
    const configuredMinutes = Number.parseInt(process.env.LOGIN_OTP_TTL_MINUTES || "10", 10);
    return Number.isInteger(configuredMinutes) && configuredMinutes >= 5 && configuredMinutes <= 30
        ? configuredMinutes
        : 10;
};

const getThemeForLoginTime = (date = new Date()) => {
    const hour = Number(new Intl.DateTimeFormat("en-US", {
        timeZone: "Asia/Kolkata",
        hour: "2-digit",
        hourCycle: "h23"
    }).format(date));
    return hour >= 5 && hour < 12 ? "light" : "dark";
};

const applyAutomaticTheme = (user, date = new Date()) => {
    if (user.themePreferenceSource !== "manual") {
        user.themePreference = getThemeForLoginTime(date);
        user.themePreferenceSource = "automatic";
    }
    return user.themePreference;
};

const matchesTrustedDevice = (trustedDevice, tokenHash, metadata, now = new Date()) =>
    Boolean(
        trustedDevice &&
        trustedDevice.tokenHash === tokenHash &&
        trustedDevice.expiresAt > now &&
        trustedDevice.ipAddress === metadata.ipAddress &&
        trustedDevice.browser?.name === metadata.browser.name &&
        trustedDevice.browser?.version === metadata.browser.version &&
        trustedDevice.operatingSystem === metadata.operatingSystem &&
        trustedDevice.deviceType === metadata.deviceType &&
        trustedDevice.deviceModel === metadata.deviceModel &&
        trustedDevice.city === metadata.city &&
        trustedDevice.state === metadata.state &&
        trustedDevice.country === metadata.country
    );

const createTrustedDeviceCookie = (token, maxAge) => [
    `${DEVICE_COOKIE_NAME}=${encodeURIComponent(token)}`,
    "Path=/api",
    "HttpOnly",
    `SameSite=${process.env.NODE_ENV === "production" ? "None" : "Lax"}`,
    `Max-Age=${maxAge}`,
    ...(process.env.NODE_ENV === "production" ? ["Secure"] : [])
].join("; ");

module.exports = {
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
    getThemeForLoginTime,
    getTrustPeriodDays,
    hashOtp,
    hashSecret,
    matchesTrustedDevice,
    parseUserAgent,
    verifyOtpHash
};
