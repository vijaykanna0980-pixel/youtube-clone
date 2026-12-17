const User = require("../models/user");
const {
    DEVICE_COOKIE_NAME,
    getCookieValue,
    getLoginMetadata,
    hashSecret,
    matchesTrustedDevice
} = require("../services/loginSecurity");

const requireTrustedDevice = async (req, res, next) => {
    if (!req.user?.uid) {
        return res.status(401).json({ message: "Authentication required" });
    }

    try {
        const [user, deviceToken] = await Promise.all([
            User.findOne({ firebaseUid: req.user.uid }).select("+trustedDevices.tokenHash"),
            Promise.resolve(getCookieValue(req, DEVICE_COOKIE_NAME))
        ]);
        const tokenHash = deviceToken ? hashSecret(deviceToken) : "";
        const trustedDevice = user?.trustedDevices.find(
            (device) => device.tokenHash === tokenHash
        );
        if (!matchesTrustedDevice(trustedDevice, tokenHash, getLoginMetadata(req))) {
            return res.status(403).json({
                code: "LOGIN_VERIFICATION_REQUIRED",
                message: "Verify this login to continue."
            });
        }

        return next();
    } catch (error) {
        console.error("Unable to validate trusted login device:", error);
        return res.status(500).json({ message: "Unable to validate login security" });
    }
};

requireTrustedDevice.optional = (req, res, next) => {
    if (!req.user?.uid) return next();
    return requireTrustedDevice(req, res, next);
};

module.exports = requireTrustedDevice;
