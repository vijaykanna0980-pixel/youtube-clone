const crypto = require("crypto");

const ticketSecret = process.env.MEDIA_ACCESS_SECRET ||
    crypto.randomBytes(32).toString("hex");
const ticketLifetimeSeconds = 12 * 60 * 60;

const sign = (payload) =>
    crypto.createHmac("sha256", ticketSecret).update(payload).digest("base64url");

const createMediaTicket = ({ uid, videoId, filename }, now = Date.now()) => {
    const payload = Buffer.from(JSON.stringify({
        uid,
        videoId: String(videoId),
        filename,
        expiresAt: Math.floor(now / 1000) + ticketLifetimeSeconds
    })).toString("base64url");

    return `${payload}.${sign(payload)}`;
};

const verifyMediaTicket = (ticket, { videoId, filename }, now = Date.now()) => {
    if (typeof ticket !== "string") return null;
    const [payload, signature, extra] = ticket.split(".");
    if (!payload || !signature || extra) return null;

    const expected = Buffer.from(sign(payload));
    const actual = Buffer.from(signature);
    if (expected.length !== actual.length || !crypto.timingSafeEqual(expected, actual)) {
        return null;
    }

    try {
        const claims = JSON.parse(Buffer.from(payload, "base64url").toString("utf8"));
        if (
            typeof claims.uid !== "string" ||
            claims.videoId !== String(videoId) ||
            claims.filename !== filename ||
            !Number.isInteger(claims.expiresAt) ||
            claims.expiresAt <= Math.floor(now / 1000)
        ) {
            return null;
        }
        return claims;
    } catch {
        return null;
    }
};

module.exports = { createMediaTicket, verifyMediaTicket };
