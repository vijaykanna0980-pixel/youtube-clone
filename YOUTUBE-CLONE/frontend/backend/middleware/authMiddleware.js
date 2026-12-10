
const app = require("../config/firebaseAdmin");
const { getAuth } = require("firebase-admin/auth");

const verifyToken = async (req, res, next) => {
    try {
        const header = req.headers.authorization;

        if (!header || !header.startsWith("Bearer ")) {
            return res.status(401).json({
                message: "Authentication required"
            });
        }

        const token = header.split(" ")[1];

        const decodedToken = await getAuth(app).verifyIdToken(token);

        req.user = decodedToken;

        next();

    } catch (error) {
        return res.status(401).json({
            message: "Invalid or expired token"
        });
    }
};

module.exports = verifyToken;