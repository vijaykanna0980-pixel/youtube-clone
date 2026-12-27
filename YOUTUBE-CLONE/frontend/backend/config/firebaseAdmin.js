
const { applicationDefault, cert, getApp, getApps, initializeApp } = require("firebase-admin/app");
const fs = require("fs");
const path = require("path");

if (getApps().length > 0) {
    module.exports = getApp();
} else {
    const configuredServiceAccountPath = process.env.FIREBASE_SERVICE_ACCOUNT_PATH;
    const serviceAccountPath = configuredServiceAccountPath
        ? path.resolve(__dirname, "..", configuredServiceAccountPath)
        : path.join(__dirname, "..", "serviceAccountKey.json");
    let serviceAccount = null;

    if (process.env.FIREBASE_SERVICE_ACCOUNT_JSON) {
        try {
            serviceAccount = JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT_JSON);
        } catch (error) {
            console.error("FIREBASE_SERVICE_ACCOUNT_JSON is invalid:", error.message);
        }
    } else if (fs.existsSync(serviceAccountPath)) {
        serviceAccount = require(serviceAccountPath);
    }

    const privateKey = process.env.FIREBASE_PRIVATE_KEY?.replace(/\\n/g, "\n");
    const clientEmail = process.env.FIREBASE_CLIENT_EMAIL || serviceAccount?.client_email;
    const projectId = process.env.FIREBASE_PROJECT_ID || serviceAccount?.project_id;
    const credential = privateKey && clientEmail
        ? cert({ projectId, clientEmail, privateKey })
        : serviceAccount
            ? cert(serviceAccount)
            : applicationDefault();

    module.exports = initializeApp({
        credential,
        projectId
    });
}
