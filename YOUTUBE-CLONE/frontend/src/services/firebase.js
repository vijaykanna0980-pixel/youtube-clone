
import { initializeApp } from "firebase/app";
import { getAuth } from "firebase/auth";

const firebaseConfig = {
    apiKey: import.meta.env.VITE_FIREBASE_API_KEY,
    authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN,
    projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID,
    appId: import.meta.env.VITE_FIREBASE_APP_ID,
    ...(import.meta.env.VITE_FIREBASE_STORAGE_BUCKET
        ? { storageBucket: import.meta.env.VITE_FIREBASE_STORAGE_BUCKET }
        : {}),
    ...(import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID
        ? { messagingSenderId: import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID }
        : {})
};

const hasFirebaseConfig = [
    firebaseConfig.apiKey,
    firebaseConfig.authDomain,
    firebaseConfig.projectId,
    firebaseConfig.appId
].every(
    (value) => typeof value === "string" && value.trim().length > 0
);

let app = null;
let auth = null;

if (hasFirebaseConfig) {
    try {
        app = initializeApp(firebaseConfig);
        auth = getAuth(app);
    } catch (error) {
        if (error?.code !== "auth/invalid-api-key") throw error;
    }
}

export const authConfigurationError = auth
    ? ""
    : hasFirebaseConfig
        ? "Firebase Authentication has an invalid API key."
        : "Firebase Authentication is not configured for this deployment.";

export { auth };
export default app;