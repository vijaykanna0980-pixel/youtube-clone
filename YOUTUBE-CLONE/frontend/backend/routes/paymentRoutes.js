const express = require("express");

const verifyToken = require("../middleware/authMiddleware");
const requireTrustedDevice = require("../middleware/trustedDeviceMiddleware");
const verifyAdmin = require("../middleware/adminMiddleware");
const {
    getPlans,
    createOrder,
    submitManualPaymentReference,
    getPendingManualPayments,
    reviewManualPayment,
    verifyPayment,
    getSubscriptionDashboard,
    updatePaymentStatus,
    cancelSubscription
} = require("../controllers/paymentController");

const router = express.Router();

router.get("/plans", getPlans);
router.get("/subscription", verifyToken, requireTrustedDevice, getSubscriptionDashboard);
router.post("/orders", verifyToken, requireTrustedDevice, createOrder);
router.post("/orders/:orderId/upi-reference", verifyToken, requireTrustedDevice, submitManualPaymentReference);
router.get("/admin/manual-payments", verifyToken, requireTrustedDevice, verifyAdmin, getPendingManualPayments);
router.patch("/admin/manual-payments/:orderId", verifyToken, requireTrustedDevice, verifyAdmin, reviewManualPayment);
router.post("/verify", verifyToken, requireTrustedDevice, verifyPayment);
router.patch("/orders/:orderId/status", verifyToken, requireTrustedDevice, updatePaymentStatus);
router.post("/subscription/cancel", verifyToken, requireTrustedDevice, cancelSubscription);

module.exports = router;
