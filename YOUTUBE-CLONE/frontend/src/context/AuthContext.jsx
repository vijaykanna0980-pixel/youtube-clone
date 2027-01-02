import {
    createContext,
    useContext,
    useEffect,
    useRef,
    useState
} from "react";

import {
    onAuthStateChanged,
    isSignInWithEmailLink,
    sendSignInLinkToEmail,
    signInWithCustomToken,
    signInWithEmailLink,
    signOut,
    updateProfile
} from "firebase/auth";

import { auth, authConfigurationError } from "../services/firebase";
import { apiFetch } from "../services/apiClient";
import { API_ORIGIN } from "../services/apiOrigin";

const API = `${API_ORIGIN}/api/users`;
const EMAIL_LINK_EMAIL_KEY = "emailForSignIn";
const EMAIL_LINK_NAME_KEY = "playtime.emailLink.name";
const EMAIL_LINK_REGISTRATION_KEY = "playtime.emailLink.registration";
const AuthContext = createContext();

const applyThemeToDocument = (theme) => {
    document.documentElement.dataset.theme = theme;
    document.documentElement.style.colorScheme = theme;
};

export function AuthProvider({ children }) {
    const [user, setUser] = useState(null);
    const [account, setAccount] = useState(null);
    const [accountError, setAccountError] = useState("");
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
    const emailLinkCompletionRef = useRef(null);
    const firebaseUserRef = useRef(null);
    const registrationInProgressRef = useRef(false);

    const fetchAccount = async (firebaseUser) => {
        const token = await firebaseUser.getIdToken();
        const response = await apiFetch(`${API}/me`, {
            headers: { Authorization: `Bearer ${token}` }
        });
        const data = await response.json();
        if (!response.ok) {
            throw new Error(data.message || "Unable to load your account");
        }
        setAccount(data);
        setAccountError("");
        return data;
    };

    const applyTheme = (nextTheme) => {
        if (!["light", "dark"].includes(nextTheme)) return;
        setTheme(nextTheme);
        applyThemeToDocument(nextTheme);
    };

    const requestEmailLink = async (email, { name = "", isRegistration = false } = {}) => {
        const normalizedEmail = String(email || "").trim();
        if (!normalizedEmail) throw new Error("Enter your email address.");
        if (!auth) throw new Error(authConfigurationError);

        await sendSignInLinkToEmail(auth, normalizedEmail, {
            url: `${window.location.origin}${import.meta.env.BASE_URL}`,
            handleCodeInApp: true
        });

        window.localStorage.setItem(EMAIL_LINK_EMAIL_KEY, normalizedEmail);
        window.localStorage.setItem(EMAIL_LINK_REGISTRATION_KEY, String(isRegistration));
        if (name) window.localStorage.setItem(EMAIL_LINK_NAME_KEY, name);
        else window.localStorage.removeItem(EMAIL_LINK_NAME_KEY);
        return { emailLinkSent: true, email: normalizedEmail };
    };

    const establishSession = async (
        firebaseUser,
        { isRegistration = registrationInProgressRef.current } = {}
    ) => {
        if (sessionResultRef.current?.uid === firebaseUser.uid) {
            return sessionResultRef.current.result;
        }
        if (processingRef.current?.uid === firebaseUser.uid) {
            return processingRef.current.promise;
        }

        setLoading(true);
        setSessionStatus("checking");
        setSecurityError("");
        setAccountError("");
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
                    profileImage: firebaseUser.photoURL || ""
                })
            });
            const data = await response.json();
            if (!response.ok) throw new Error(data.message || "Unable to verify this login");

            if (data.verificationRequired) {
                if (data.verificationMethod === "email_link") {
                    await requestEmailLink(firebaseUser.email, {
                        name: firebaseUser.displayName || "",
                        isRegistration
                    });
                }
                setUser(null);
                setAccount(null);
                setAccountError("");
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
            fetchAccount(firebaseUser).catch((error) => {
                setAccount(null);
                setAccountError(error.message || "Unable to load your account");
            });
            return data;
        })();
        processingRef.current = { uid: firebaseUser.uid, promise };

        try {
            return await promise;
        } catch (error) {
            setUser(null);
            setAccount(null);
            setAccountError("");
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

        if (isSignInWithEmailLink(auth, window.location.href)) {
            authActionRef.current = true;
            setSessionStatus("signed_out");
            setLoading(false);
        }

        const unsubscribe = onAuthStateChanged(
            auth,
            (currentUser) => {
                if (authActionRef.current) return;
                if (!currentUser) {
                    firebaseUserRef.current = null;
                    registrationInProgressRef.current = false;
                    processingRef.current = null;
                    sessionResultRef.current = null;
                    setUser(null);
                    setAccount(null);
                    setAccountError("");
                    setPendingLogin(null);
                    setSecurityError("");
                    setSessionStatus("signed_out");
                    setLoading(false);
                    return;
                }

                firebaseUserRef.current = currentUser;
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

    const register = async (name, email) => {
        const normalizedName = String(name || "").trim();
        const normalizedEmail = String(email || "").trim();
        if (!normalizedName) throw new Error("Enter your name.");
        if (!normalizedEmail) throw new Error("Enter your email address.");

        return requestEmailLink(normalizedEmail, {
            name: normalizedName,
            isRegistration: true
        });
    };

    const login = async (email) => {
        return requestEmailLink(email);
    };

    const completeEmailLinkSignIn = async (email) => {
        if (!auth || !isSignInWithEmailLink(auth, window.location.href)) {
            throw new Error("This sign-in link is invalid or has expired. Request a new link.");
        }
        const normalizedEmail = String(email || "").trim();
        if (!normalizedEmail) throw new Error("Enter the email address that received the link.");
        if (emailLinkCompletionRef.current) return emailLinkCompletionRef.current;

        const completion = (async () => {
            const isRegistration = window.localStorage.getItem(EMAIL_LINK_REGISTRATION_KEY) === "true";
            const name = window.localStorage.getItem(EMAIL_LINK_NAME_KEY) || "";
            sessionResultRef.current = null;
            processingRef.current = null;
            authActionRef.current = true;
            setLoading(true);
            setSecurityError("");
            try {
                const result = await signInWithEmailLink(auth, normalizedEmail, window.location.href);
                if (name && !result.user.displayName) {
                    try {
                        await updateProfile(result.user, { displayName: name });
                    } catch (error) {
                        console.error("Could not save the new account display name:", error);
                    }
                }
                window.localStorage.removeItem(EMAIL_LINK_EMAIL_KEY);
                window.localStorage.removeItem(EMAIL_LINK_NAME_KEY);
                window.localStorage.removeItem(EMAIL_LINK_REGISTRATION_KEY);
                registrationInProgressRef.current = isRegistration;
                window.history.replaceState(
                    window.history.state,
                    "",
                    `${window.location.pathname}${window.location.hash}`
                );
                const resultData = await establishSession(result.user, { isRegistration });
                authActionRef.current = false;
                return resultData;
            } catch (error) {
                authActionRef.current = false;
                window.localStorage.removeItem(EMAIL_LINK_EMAIL_KEY);
                setSecurityError(error.message);
                setLoading(false);
                throw error;
            }
        })();
        emailLinkCompletionRef.current = completion;
        try {
            return await completion;
        } finally {
            if (emailLinkCompletionRef.current === completion) {
                emailLinkCompletionRef.current = null;
            }
        }
    };

    const completeEmailOtpSignIn = async (customToken) => {
        if (!auth) throw new Error(authConfigurationError);
        if (!customToken) throw new Error("The email code could not be verified. Request a new code.");

        authActionRef.current = true;
        setLoading(true);
        setSecurityError("");
        try {
            const result = await signInWithCustomToken(auth, customToken);
            registrationInProgressRef.current = false;
            sessionResultRef.current = null;
            processingRef.current = null;
            firebaseUserRef.current = result.user;
            return await establishSession(result.user, { isRegistration: false });
        } finally {
            authActionRef.current = false;
        }
    };

    const resendEmailLink = async () => {
        const email = firebaseUserRef.current?.email ||
            window.localStorage.getItem(EMAIL_LINK_EMAIL_KEY);
        if (!email) throw new Error("Enter your email address to request a new sign-in link.");
        return requestEmailLink(email, {
            name: window.localStorage.getItem(EMAIL_LINK_NAME_KEY) || "",
            isRegistration: window.localStorage.getItem(EMAIL_LINK_REGISTRATION_KEY) === "true"
        });
    };

    const retryLoginVerification = async () => {
        if (!firebaseUserRef.current) return;
        sessionResultRef.current = null;
        return establishSession(firebaseUserRef.current);
    };

    const retryAccountFetch = async () => {
        if (!user) throw new Error("Sign in to load your account");
        try {
            return await fetchAccount(user);
        } catch (error) {
            setAccount(null);
            setAccountError(error.message || "Unable to load your account");
            throw error;
        }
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
        setAccount(null);
        setAccountError("");
        setPendingLogin(null);
        setSecurityError("");
        setSessionStatus("signed_out");
    };

    return (
        <AuthContext.Provider
            value={{
                user,
                account,
                accountError,
                loading,
                sessionStatus,
                pendingLogin,
                securityError,
                authError,
                theme,
                themeSource,
                register,
                login,
                completeEmailLinkSignIn,
                completeEmailOtpSignIn,
                logout,
                resendEmailLink,
                retryLoginVerification,
                retryAccountFetch,
                saveThemePreference
            }}
        >
            {children}
        </AuthContext.Provider>
    );
}

export const useAuth = () => useContext(AuthContext);
