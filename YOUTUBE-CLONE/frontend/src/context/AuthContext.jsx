import {
    createContext,
    useCallback,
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
    const [securityError, setSecurityError] = useState("");
    const [authError, setAuthError] = useState(authConfigurationError);
    const [theme, setTheme] = useState("dark");
    const [themeSource, setThemeSource] = useState("automatic");
    const processingRef = useRef(null);
    const sessionResultRef = useRef(null);
    const authActionRef = useRef(false);
    const firebaseUserRef = useRef(null);
    const registrationInProgressRef = useRef(false);

    const applyTheme = (nextTheme) => {
        if (!["light", "dark"].includes(nextTheme)) return;
        setTheme(nextTheme);
        applyThemeToDocument(nextTheme);
    };

    const establishSession = async (
        firebaseUser,
        { forceEmailOtp = false, isRegistration = registrationInProgressRef.current } = {}
    ) => {
        if (!forceEmailOtp && sessionResultRef.current?.uid === firebaseUser.uid) {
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
            const token = await firebaseUser.getIdToken();
            const response = await apiFetch(`${API}/security/login`, {
                method: "POST",
                headers: {
                    "Content-Type": "application/json",
                    Authorization: `Bearer ${token}`
                },
                body: JSON.stringify({
                    name: firebaseUser.displayName || "User",
                    profileImage: firebaseUser.photoURL || "",
                    forceEmailOtp
                })
            });
            const data = await response.json();
            if (!response.ok) throw new Error(data.message || "Unable to verify this login");

            if (data.verificationRequired) {
                setUser(null);
                setPendingLogin({ ...data, isRegistration });
                setSessionStatus("verification_required");
                sessionResultRef.current = { uid: firebaseUser.uid, result: data };
                return data;
            }

            setPendingLogin(null);
            setUser(firebaseUser);
            setSessionStatus("verified");
            registrationInProgressRef.current = false;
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
                    registrationInProgressRef.current = false;
                    processingRef.current = null;
                    sessionResultRef.current = null;
                    setUser(null);
                    setPendingLogin(null);
                    setSecurityError("");
                    setSessionStatus("signed_out");
                    setLoading(false);
                    return;
                }

                firebaseUserRef.current = currentUser;
                if (authActionRef.current) return;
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

        const normalizedName = String(name || "").trim();
        const normalizedEmail = String(email || "").trim();
        if (!normalizedName) throw new Error("Enter your name.");
        if (!normalizedEmail) throw new Error("Enter your email address.");

        authActionRef.current = true;
        let firebaseUser;
        try {
            const result = await createUserWithEmailAndPassword(auth, normalizedEmail, password);
            firebaseUser = result.user;
            registrationInProgressRef.current = true;
            try {
                await updateProfile(firebaseUser, { displayName: normalizedName });
            } catch (error) {
                console.error("Could not save the new account display name:", error);
            }
            return await establishSession(firebaseUser, {
                forceEmailOtp: true,
                isRegistration: true
            });
        } finally {
            authActionRef.current = false;
        }
    };

    const login = async (email, password) => {
        if (!auth) throw new Error(authConfigurationError);

        sessionResultRef.current = null;
        processingRef.current = null;
        registrationInProgressRef.current = false;
        authActionRef.current = true;
        try {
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

            const sessionPromise = establishSession(result.user, { forceEmailOtp: true });
            authActionRef.current = false;
            return await sessionPromise;
        } catch (error) {
            throw error;
        } finally {
            authActionRef.current = false;
        }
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
        registrationInProgressRef.current = false;
        setUser(firebaseUserRef.current);
        applyTheme(data.themePreference);
        setThemeSource(data.themePreferenceSource || "automatic");
        sessionResultRef.current = {
            uid: firebaseUserRef.current.uid,
            result: data
        };
        return data;
    };

    const checkLoginOtpDelivery = useCallback(async () => {
        const challengeId = pendingLogin?.challengeId;
        const firebaseUser = firebaseUserRef.current;
        if (!challengeId || !firebaseUser) {
            throw new Error("Sign in again to check email verification delivery.");
        }

        const token = await firebaseUser.getIdToken();
        const response = await apiFetch(
            `${API}/security/delivery/${encodeURIComponent(challengeId)}`,
            { headers: { Authorization: `Bearer ${token}` } }
        );
        const data = await response.json();
        if (!response.ok) throw new Error(data.message || "Unable to check email delivery");
        setPendingLogin((current) => current?.challengeId === challengeId
            ? { ...current, ...data }
            : current);
        return data;
    }, [pendingLogin?.challengeId]);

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
        setPendingLogin((current) => ({
            ...current,
            expiresAt: data.expiresAt,
            deliveryStatus: data.deliveryStatus || "pending",
            deliveryError: ""
        }));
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
        registrationInProgressRef.current = false;
        setUser(null);
        setPendingLogin(null);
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
                securityError,
                authError,
                theme,
                themeSource,
                register,
                login,
                logout,
                verifyLoginOtp,
                checkLoginOtpDelivery,
                resendLoginOtp,
                retryLoginVerification,
                saveThemePreference
            }}
        >
            {children}
        </AuthContext.Provider>
    );
}

export const useAuth = () => useContext(AuthContext);
