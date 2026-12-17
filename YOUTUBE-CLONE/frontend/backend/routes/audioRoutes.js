const express = require("express");

const verifyToken = require("../middleware/authMiddleware");
const requireTrustedDevice = require("../middleware/trustedDeviceMiddleware");
const { createAudio, getOptions } = require("../controllers/audioController");

const router = express.Router();

router.use(verifyToken, requireTrustedDevice);
router.get("/options", getOptions);
router.post("/generate", createAudio);

module.exports = router;
