import {
    createContext,
    useContext,
    useEffect,
    useRef,
    useState
} from "react";

import {
    onAuthStateChanged,
    createUserWithEmailAndPassword,
    signInWithEmailAndPassword,
    signOut,
    updateProfile
} from "firebase/auth";

import { auth, authConfigurationError } from "../services/firebase";
import { apiFetch } from "../services/apiClient";
import { API_ORIGIN } from "../services/apiOrigin";

const API = `${API_ORIGIN}/api/users`;
const AuthContext = createContext();

const applyThemeToDocument = (theme) => {
    document.documentElement.dataset.theme = theme;
    document.documentElement.style.colorScheme = theme;
};

export function AuthProvider({ children }) {
    const [user, setUser] = useState(null);
    const [loading, setLoading] = useState(true);
    const [sessionStatus, setSessionStatus] = useState("checking");
    const [pendingLogin, setPendingLogin] = useState(null);
    const [authenticatorSetup, setAuthenticatorSetup] = useState(null);
    const [recoveryCodes, setRecoveryCodes] = useState([]);
    const [securityError, setSecurityError] = useState("");
    const [authError, setAuthError] = useState(authConfigurationError);
    const [theme, setTheme] = useState("dark");
    const [themeSource, setThemeSource] = useState("automatic");
    const processingRef = useRef(null);
    const sessionResultRef = useRef(null);
    const registeringRef = useRef(false);
    const firebaseUserRef = useRef(null);

    const applyTheme = (nextTheme) => {
        if (!["light", "dark"].includes(nextTheme)) return;
        setTheme(nextTheme);
        applyThemeToDocument(nextTheme);
    };

    const syncUserProfile = async (firebaseUser) => {
        const token = await firebaseUser.getIdToken();
        const response = await apiFetch(`${API}/profile`, {
            method: "POST",
            headers: {
                "Content-Type": "application/json",
                Authorization: `Bearer ${token}`
            },
            body: JSON.stringify({
                name: firebaseUser.displayName || "User",
                profileImage: firebaseUser.photoURL || ""
            })
        });

        if (!response.ok) {
            throw new Error("Could not save user profile");
        }

        return response.json();
    };

    const establishSession = async (firebaseUser) => {
        if (sessionResultRef.current?.uid === firebaseUser.uid) {
            return sessionResultRef.current.result;
        }
        if (processingRef.current?.uid === firebaseUser.uid) {
            return processingRef.current.promise;
        }

        setLoading(true);
        setSessionStatus("checking");
        setSecurityError("");
        firebaseUserRef.current = firebaseUser;

        const promise = (async () => {
            await syncUserProfile(firebaseUser);
            const token = await firebaseUser.getIdToken();
            const response = await apiFetch(`${API}/security/login`, {
                method: "POST",
                headers: {
                    "Content-Type": "application/json",
                    Authorization: `Bearer ${token}`
                },
                body: JSON.stringify({})
            });
            const data = await response.json();
            if (!response.ok) throw new Error(data.message || "Unable to verify this login");

            if (data.authenticatorSetupRequired) {
                setUser(null);
                setPendingLogin(null);
                setAuthenticatorSetup(null);
                setRecoveryCodes([]);
                setSessionStatus("authenticator_setup_required");
                sessionResultRef.current = { uid: firebaseUser.uid, result: data };
                return data;
            }

            if (data.verificationRequired) {
                setUser(null);
                setPendingLogin(data);
                setSessionStatus("verification_required");
                sessionResultRef.current = { uid: firebaseUser.uid, result: data };
                return data;
            }

            setPendingLogin(null);
            setUser(firebaseUser);
            setSessionStatus("verified");
            applyTheme(data.themePreference);
            setThemeSource(data.themePreferenceSource || "automatic");
            sessionResultRef.current = { uid: firebaseUser.uid, result: data };
            return data;
        })();
        processingRef.current = { uid: firebaseUser.uid, promise };

        try {
            return await promise;
        } catch (error) {
            setUser(null);
            setPendingLogin(null);
            setAuthenticatorSetup(null);
            setRecoveryCodes([]);
            setSessionStatus("error");
            setSecurityError(error.message);
            sessionResultRef.current = null;
            throw error;
        } finally {
            if (processingRef.current?.promise === promise) processingRef.current = null;
            setLoading(false);
        }
    };

    useEffect(() => {
        if (!auth) {
            setSessionStatus("signed_out");
            setLoading(false);
            return;
        }

        const unsubscribe = onAuthStateChanged(
            auth,
            (currentUser) => {
                if (!currentUser) {
                    firebaseUserRef.current = null;
                    processingRef.current = null;
                    sessionResultRef.current = null;
                    setUser(null);
                    setPendingLogin(null);
                    setAuthenticatorSetup(null);
                    setRecoveryCodes([]);
                    setSecurityError("");
                    setSessionStatus("signed_out");
                    setLoading(false);
                    return;
                }

                firebaseUserRef.current = currentUser;
                if (registeringRef.current) return;
                establishSession(currentUser).catch((error) => {
                    console.error("Could not establish a verified login session:", error);
                });
            },
            (error) => {
                console.error("Could not initialize Firebase Authentication:", error);
                setAuthError(error?.code === "auth/invalid-api-key"
                    ? "Firebase Authentication has an invalid API key."
                    : "Firebase Authentication could not be initialized.");
                setSessionStatus("signed_out");
                setLoading(false);
            }
        );

        return unsubscribe;
    }, []);

    const register = async (name, email, password) => {
        if (!auth) throw new Error(authConfigurationError);

        registeringRef.current = true;
        let firebaseUser;
        try {
            const result = await createUserWithEmailAndPassword(auth, email, password);
            firebaseUser = result.user;
            await updateProfile(firebaseUser, { displayName: name });
        } finally {
            registeringRef.current = false;
        }

        return establishSession(firebaseUser);
    };

    const login = async (email, password) => {
        if (!auth) throw new Error(authConfigurationError);

        let result;
        try {
            result = await signInWithEmailAndPassword(auth, email, password);
        } catch (error) {
            try {
                await apiFetch(`${API}/security/attempt`, {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({ email })
                });
            } catch (auditError) {
                console.error("Could not record failed sign-in attempt:", auditError);
            }
            throw error;
        }
        return establishSession(result.user);
    };

    const verifyLoginOtp = async (code) => {
        if (!pendingLogin?.challengeId || !firebaseUserRef.current) {
            throw new Error("Sign in again to request a verification code.");
        }

        const token = await firebaseUserRef.current.getIdToken();
        const response = await apiFetch(`${API}/security/verify`, {
            method: "POST",
            headers: {
                "Content-Type": "application/json",
                Authorization: `Bearer ${token}`
            },
            body: JSON.stringify({ challengeId: pendingLogin.challengeId, code })
        });
        const data = await response.json();
        if (!response.ok) throw new Error(data.message || "Verification failed");

        setPendingLogin(null);
        setSecurityError("");
        setSessionStatus("verified");
        setUser(firebaseUserRef.current);
        applyTheme(data.themePreference);
        setThemeSource(data.themePreferenceSource || "automatic");
        sessionResultRef.current = {
            uid: firebaseUserRef.current.uid,
            result: data
        };
        return data;
    };

    const beginAuthenticatorSetup = async () => {
        if (!firebaseUserRef.current) throw new Error("Sign in again to set up an authenticator");
        const token = await firebaseUserRef.current.getIdToken();
        const response = await apiFetch(`${API}/security/authenticator/setup`, {
            method: "POST",
            headers: { Authorization: `Bearer ${token}` }
        });
        const data = await response.json();
        if (!response.ok) throw new Error(data.message || "Unable to start authenticator setup");
        setAuthenticatorSetup(data);
        return data;
    };

    const enableAuthenticator = async (secret, code) => {
        if (!firebaseUserRef.current) throw new Error("Sign in again to set up an authenticator");
        const token = await firebaseUserRef.current.getIdToken();
        const response = await apiFetch(`${API}/security/authenticator/enable`, {
            method: "POST",
            headers: {
                "Content-Type": "application/json",
                Authorization: `Bearer ${token}`
            },
            body: JSON.stringify({ secret, code })
        });
        const data = await response.json();
        if (!response.ok) throw new Error(data.message || "Unable to enable authenticator");
        setAuthenticatorSetup(null);
        setRecoveryCodes(data.recoveryCodes || []);
        setSessionStatus("recovery_codes");
        return data;
    };

    const confirmAuthenticatorEnrollment = async () => {
        if (!firebaseUserRef.current) throw new Error("Sign in again to finish authenticator setup");
        const token = await firebaseUserRef.current.getIdToken();
        const response = await apiFetch(`${API}/security/authenticator/confirm`, {
            method: "POST",
            headers: { Authorization: `Bearer ${token}` }
        });
        const data = await response.json();
        if (!response.ok) throw new Error(data.message || "Unable to finish authenticator setup");

        setAuthenticatorSetup(null);
        setRecoveryCodes([]);
        setPendingLogin(null);
        setUser(firebaseUserRef.current);
        setSessionStatus("verified");
        applyTheme(data.themePreference);
        setThemeSource(data.themePreferenceSource || "automatic");
        sessionResultRef.current = { uid: firebaseUserRef.current.uid, result: data };
        return data;
    };

    const resendLoginOtp = async () => {
        if (!pendingLogin?.challengeId || !firebaseUserRef.current) {
            throw new Error("Sign in again to request a verification code.");
        }

        const token = await firebaseUserRef.current.getIdToken();
        const response = await apiFetch(`${API}/security/resend`, {
            method: "POST",
            headers: {
                "Content-Type": "application/json",
                Authorization: `Bearer ${token}`
            },
            body: JSON.stringify({ challengeId: pendingLogin.challengeId })
        });
        const data = await response.json();
        if (!response.ok) throw new Error(data.message || "Unable to resend verification code");
        setPendingLogin((current) => ({ ...current, expiresAt: data.expiresAt }));
        return data;
    };

    const retryLoginVerification = async () => {
        if (!firebaseUserRef.current) return;
        sessionResultRef.current = null;
        return establishSession(firebaseUserRef.current);
    };

    const saveThemePreference = async (nextTheme) => {
        if (!user) throw new Error("Sign in to save your theme preference");
        const token = await user.getIdToken();
        const response = await apiFetch(`${API}/preferences/theme`, {
            method: "PATCH",
            headers: {
                "Content-Type": "application/json",
                Authorization: `Bearer ${token}`
            },
            body: JSON.stringify({ theme: nextTheme })
        });
        const data = await response.json();
        if (!response.ok) throw new Error(data.message || "Unable to save theme preference");
        applyTheme(data.themePreference);
        setThemeSource(data.source || "manual");
        return data;
    };

    const logout = async () => {
        if (!auth) throw new Error(authConfigurationError);

        await signOut(auth);
        firebaseUserRef.current = null;
        setUser(null);
        setPendingLogin(null);
        setAuthenticatorSetup(null);
        setRecoveryCodes([]);
        setSecurityError("");
        setSessionStatus("signed_out");
    };

    return (
        <AuthContext.Provider
            value={{
                user,
                loading,
                sessionStatus,
                pendingLogin,
                authenticatorSetup,
                recoveryCodes,
                securityError,
                authError,
                theme,
                themeSource,
                register,
                login,
                logout,
                verifyLoginOtp,
                resendLoginOtp,
                beginAuthenticatorSetup,
                enableAuthenticator,
                confirmAuthenticatorEnrollment,
                retryLoginVerification,
                saveThemePreference
            }}
        >
            {children}
        </AuthContext.Provider>
    );
}

export const useAuth = () => useContext(AuthContext);
