
const express = require("express");
const router = express.Router();

const verifyToken = require("../middleware/authMiddleware");

const {
    createUser,
    getUser
} = require("../controllers/userController");

router.post("/profile", verifyToken, createUser);
router.get("/me", verifyToken, getUser);

module.exports = router;