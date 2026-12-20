
const { applicationDefault, cert, initializeApp } = require("firebase-admin/app");
const fs = require("fs");
const path = require("path");

const configuredServiceAccountPath = process.env.FIREBASE_SERVICE_ACCOUNT_PATH;
const serviceAccountPath = configuredServiceAccountPath
    ? path.resolve(__dirname, "..", configuredServiceAccountPath)
    : path.join(__dirname, "..", "serviceAccountKey.json");
let serviceAccount = null;
if (process.env.FIREBASE_SERVICE_ACCOUNT_JSON) {
    try {
        serviceAccount = JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT_JSON);
    } catch {
        throw new Error("FIREBASE_SERVICE_ACCOUNT_JSON must contain valid JSON");
    }
} else if (fs.existsSync(serviceAccountPath)) {
    serviceAccount = require(serviceAccountPath);
}
const credential = serviceAccount ? cert(serviceAccount) : applicationDefault();

module.exports = initializeApp({
    credential,
    projectId: process.env.FIREBASE_PROJECT_ID || serviceAccount?.project_id
});
