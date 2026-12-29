
const express = require("express");
const router = express.Router();

const verifyToken = require("../middleware/authMiddleware");
const verifyAdmin = require("../middleware/adminMiddleware");

const {
    createUser,
    getUser,
    updateSubscription
} = require("../controllers/userController");
const requireTrustedDevice = require("../middleware/trustedDeviceMiddleware");
const {
    getSecurityHistory,
    getLoginOtpDeliveryStatus,
    beginAuthenticatorSetup,
    confirmAuthenticatorEnrollment,
    enableAuthenticator,
    recordFailedPasswordLogin,
    requestEmailOtpSignIn,
    resendLoginOtp,
    revokeTrustedDevice,
    startLogin,
    updateThemePreference,
    verifyEmailOtpSignIn,
    verifyLoginOtp
} = require("../controllers/loginSecurityController");

router.post("/security/attempt", recordFailedPasswordLogin);
router.post("/security/email-code", requestEmailOtpSignIn);
router.post("/security/email-code/verify", verifyEmailOtpSignIn);
router.post("/profile", verifyToken, createUser);
router.post("/security/login", verifyToken, startLogin);
router.get("/security/delivery/:challengeId", verifyToken, getLoginOtpDeliveryStatus);
router.post("/security/authenticator/setup", verifyToken, beginAuthenticatorSetup);
router.post("/security/authenticator/enable", verifyToken, enableAuthenticator);
router.post("/security/authenticator/confirm", verifyToken, confirmAuthenticatorEnrollment);
router.post("/security/verify", verifyToken, verifyLoginOtp);
router.post("/security/resend", verifyToken, resendLoginOtp);
router.get("/security/history", verifyToken, requireTrustedDevice, getSecurityHistory);
router.patch("/preferences/theme", verifyToken, requireTrustedDevice, updateThemePreference);
router.delete(
    "/security/devices/:deviceId",
    verifyToken,
    requireTrustedDevice,
    revokeTrustedDevice
);
router.get("/me", verifyToken, requireTrustedDevice, getUser);
router.patch("/subscription", verifyToken, requireTrustedDevice, verifyAdmin, updateSubscription);

module.exports = router;