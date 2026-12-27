
const User = require("../models/user");
const allowedSubscriptionPlans = ["free", "bronze", "silver", "gold"];

const serializeUser = (user) => ({
    firebaseUid: user.firebaseUid,
    name: user.name,
    email: user.email,
    profileImage: user.profileImage,
    role: user.role,
    subscription: user.subscription,
    themePreference: user.themePreference,
    themePreferenceSource: user.themePreferenceSource
});

const createUser = async (req, res) => {
    try {
        const { name, profileImage } = req.body;

        const firebaseUid = req.user.uid;
        const email = req.user.email;

        if (!name || !email) {
            return res.status(400).json({
                message: "Name and email are required"
            });
        }

        const user = await User.findOneAndUpdate(
            { firebaseUid },
            {
                name,
                email,
                profileImage: profileImage || ""
            },
            {
                returnDocument: "after",
                upsert: true,
                runValidators: true
            }
        );

        res.json({
            message: "User saved successfully",
            user: serializeUser(user)
        });

    } catch (error) {
        res.status(500).json({
            message: error.message
        });
    }
};

const getUser = async (req, res) => {
    try {
        const user = await User.findOne({
            firebaseUid: req.user.uid
        });

        if (!user) {
            return res.status(404).json({
                message: "User not found"
            });
        }

        res.json(serializeUser(user));

    } catch (error) {
        res.status(500).json({
            message: error.message
        });
    }
};

const updateSubscription = async (req, res) => {
    const { firebaseUid, plan, expiresAt } = req.body;

    if (!firebaseUid || !allowedSubscriptionPlans.includes(plan)) {
        return res.status(400).json({
            message: "A valid user ID and subscription plan are required"
        });
    }

    let subscriptionExpiry = null;
    if (plan !== "free") {
        subscriptionExpiry = new Date(expiresAt);
        if (!expiresAt || Number.isNaN(subscriptionExpiry.getTime()) || subscriptionExpiry <= new Date()) {
            return res.status(400).json({
                message: "Paid subscriptions require a future expiry date"
            });
        }
    }

    try {
        const user = await User.findOneAndUpdate(
            { firebaseUid },
            {
                $set: {
                    subscription: {
                        plan,
                        status: "active",
                        expiresAt: subscriptionExpiry
                    }
                }
            },
            { new: true, runValidators: true }
        );

        if (!user) {
            return res.status(404).json({ message: "User not found" });
        }

        res.json({
            message: "Subscription updated successfully",
            subscription: user.subscription
        });
    } catch (error) {
        console.error("Unable to update subscription:", error);
        res.status(500).json({ message: "Unable to update subscription" });
    }
};

module.exports = { createUser, getUser, updateSubscription };