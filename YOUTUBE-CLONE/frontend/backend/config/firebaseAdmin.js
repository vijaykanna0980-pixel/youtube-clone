
const { applicationDefault, cert, initializeApp } = require("firebase-admin/app");
const fs = require("fs");
const path = require("path");

const configuredServiceAccountPath = process.env.FIREBASE_SERVICE_ACCOUNT_PATH;
const serviceAccountPath = configuredServiceAccountPath
    ? path.resolve(__dirname, "..", configuredServiceAccountPath)
    : path.join(__dirname, "..", "serviceAccountKey.json");
const serviceAccount = fs.existsSync(serviceAccountPath)
    ? require(serviceAccountPath)
    : null;
const credential = serviceAccount ? cert(serviceAccount) : applicationDefault();

module.exports = initializeApp({
    credential,
    projectId: process.env.FIREBASE_PROJECT_ID || serviceAccount?.project_id
});
