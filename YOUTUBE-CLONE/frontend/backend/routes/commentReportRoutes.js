
const express = require("express");
const router = express.Router();

const verifyToken = require("../middleware/authMiddleware");

const {
    reportComment
} = require("../controllers/commentReportController");

router.post("/", verifyToken, reportComment);

module.exports = router;
