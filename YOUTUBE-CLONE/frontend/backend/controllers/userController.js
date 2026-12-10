
const User = require("../models/user");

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
                new: true,
                upsert: true,
                runValidators: true
            }
        );

        res.json({
            message: "User saved successfully",
            user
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

        res.json(user);

    } catch (error) {
        res.status(500).json({
            message: error.message
        });
    }
};

module.exports = { createUser, getUser };