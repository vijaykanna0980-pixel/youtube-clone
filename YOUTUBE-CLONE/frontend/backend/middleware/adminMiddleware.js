const User = require("../models/user");

const verifyAdmin = async (req, res, next) => {
    try {
        const user = await User.findOne({
            firebaseUid: req.user.uid
        });

        if (!user || user.role !== "admin") {
            return res.status(403).json({
                message: "Admin access required"
            });
        }

        req.admin = user;
        next();

    } catch (error) {
        res.status(500).json({
            message: "Admin verification failed"
        });
    }
};

module.exports = verifyAdmin;