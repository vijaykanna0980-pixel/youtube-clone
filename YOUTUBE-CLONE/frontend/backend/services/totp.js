const crypto = require("crypto");

const BASE32_ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
const RECOVERY_CODE_COUNT = 10;
const TOTP_PERIOD_SECONDS = 30;

const encodeBase32 = (buffer) => {
    let bits = 0;
    let value = 0;
    let result = "";

    for (const byte of buffer) {
        value = (value << 8) | byte;
        bits += 8;
        while (bits >= 5) {
            bits -= 5;
            result += BASE32_ALPHABET[(value >> bits) & 31];
        }
        value &= (1 << bits) - 1;
    }

    if (bits > 0) result += BASE32_ALPHABET[(value << (5 - bits)) & 31];
    return result;
};

const decodeBase32 = (value) => {
    const normalized = String(value).toUpperCase().replace(/=+$/, "");
    if (!normalized || !/^[A-Z2-7]+$/.test(normalized)) {
        throw new Error("Invalid authenticator secret");
    }

    let bits = 0;
    let buffer = 0;
    const bytes = [];
    for (const character of normalized) {
        buffer = (buffer << 5) | BASE32_ALPHABET.indexOf(character);
        bits += 5;
        if (bits >= 8) {
            bits -= 8;
            bytes.push((buffer >> bits) & 255);
            buffer &= (1 << bits) - 1;
        }
    }
    return Buffer.from(bytes);
};

const generateTotpSecret = () => encodeBase32(crypto.randomBytes(20));

const generateTotpCode = (secret, counter) => {
    const counterBuffer = Buffer.alloc(8);
    counterBuffer.writeBigUInt64BE(BigInt(counter));
    const digest = crypto.createHmac("sha1", decodeBase32(secret)).update(counterBuffer).digest();
    const offset = digest[digest.length - 1] & 0x0f;
    const binary = (
        ((digest[offset] & 0x7f) << 24) |
        ((digest[offset + 1] & 0xff) << 16) |
        ((digest[offset + 2] & 0xff) << 8) |
        (digest[offset + 3] & 0xff)
    );
    return String(binary % 1_000_000).padStart(6, "0");
};

const verifyTotpCode = (secret, code, now = new Date(), lastAcceptedCounter = -1) => {
    const submittedCode = String(code || "").trim();
    if (!/^\d{6}$/.test(submittedCode)) return null;

    const currentCounter = Math.floor(Number(now) / (TOTP_PERIOD_SECONDS * 1000));
    const submitted = Buffer.from(submittedCode);
    for (let counter = currentCounter - 1; counter <= currentCounter + 1; counter += 1) {
        if (counter <= lastAcceptedCounter || counter < 0) continue;
        const expected = Buffer.from(generateTotpCode(secret, counter));
        if (crypto.timingSafeEqual(submitted, expected)) return counter;
    }
    return null;
};

const getEncryptionKey = () => {
    const configuredKey = process.env.TOTP_ENCRYPTION_KEY?.trim();
    if (!configuredKey) {
        const error = new Error("TOTP_ENCRYPTION_KEY is not configured");
        error.code = "TOTP_ENCRYPTION_KEY_MISSING";
        throw error;
    }
    return crypto.createHash("sha256").update(configuredKey).digest();
};

const encryptTotpSecret = (secret) => {
    const iv = crypto.randomBytes(12);
    const cipher = crypto.createCipheriv("aes-256-gcm", getEncryptionKey(), iv);
    const ciphertext = Buffer.concat([cipher.update(secret, "utf8"), cipher.final()]);
    return [
        iv.toString("base64url"),
        cipher.getAuthTag().toString("base64url"),
        ciphertext.toString("base64url")
    ].join(".");
};

const decryptTotpSecret = (encryptedSecret) => {
    const [encodedIv, encodedTag, encodedCiphertext] = String(encryptedSecret).split(".");
    if (!encodedIv || !encodedTag || !encodedCiphertext) {
        throw new Error("Stored authenticator secret is invalid");
    }

    const decipher = crypto.createDecipheriv(
        "aes-256-gcm",
        getEncryptionKey(),
        Buffer.from(encodedIv, "base64url")
    );
    decipher.setAuthTag(Buffer.from(encodedTag, "base64url"));
    return Buffer.concat([
        decipher.update(Buffer.from(encodedCiphertext, "base64url")),
        decipher.final()
    ]).toString("utf8");
};

const createRecoveryCodes = () => Array.from(
    { length: RECOVERY_CODE_COUNT },
    () => crypto.randomBytes(9).toString("hex").toUpperCase().match(/.{1,6}/g).join("-")
);

const hashRecoveryCode = (code) => crypto.createHash("sha256")
    .update(String(code).replace(/[\s-]/g, "").toUpperCase())
    .digest("hex");

const createOtpAuthUrl = (email, secret) => {
    const label = encodeURIComponent(`PlayTime:${email}`);
    const issuer = encodeURIComponent("PlayTime");
    return `otpauth://totp/${label}?secret=${secret}&issuer=${issuer}&algorithm=SHA1&digits=6&period=${TOTP_PERIOD_SECONDS}`;
};

module.exports = {
    createOtpAuthUrl,
    createRecoveryCodes,
    decryptTotpSecret,
    encryptTotpSecret,
    generateTotpCode,
    generateTotpSecret,
    hashRecoveryCode,
    verifyTotpCode
};
