import { useEffect, useState } from "react";
import { isSignInWithEmailLink } from "firebase/auth";
import { useNavigate } from "react-router-dom";
import { useAuth } from "../context/AuthContext";
import { auth } from "../services/firebase";
import { apiFetch } from "../services/apiClient";
import { API_ORIGIN } from "../services/apiOrigin";
import "./Security.css";

const API = `${API_ORIGIN}/api/users`;

const getEmailLinkErrorMessage = (error) => {
    const messages = {
        "auth/invalid-email": "Enter a valid email address.",
        "auth/operation-not-allowed": "Enable Email link sign-in in Firebase Authentication settings.",
        "auth/unauthorized-domain": "Add this website's domain to Firebase Authentication's authorized domains.",
        "auth/expired-action-code": "This sign-in link expired. Request a new one.",
        "auth/invalid-action-code": "This sign-in link is invalid or already used. Request a new one.",
        "auth/quota-exceeded": "Firebase's email sign-in quota is reached. Wait for it to reset or upgrade the Firebase plan.",
        "auth/too-many-requests": "Too many sign-in links were requested. Wait a little and try again."
    };
    return messages[error.code] || error.message || "Could not complete email sign-in.";
};

function Login() {
    const {
        login,
        pendingLogin,
        sessionStatus,
        securityError,
        authError,
        completeEmailLinkSignIn,
        completeEmailOtpSignIn,
        resendEmailLink,
        retryLoginVerification,
        logout
    } = useAuth();
    const navigate = useNavigate();

    const [email, setEmail] = useState("");
    const [message, setMessage] = useState("");
    const [busy, setBusy] = useState(false);
    const [emailLinkReturn, setEmailLinkReturn] = useState(false);
    const [otpChallengeId, setOtpChallengeId] = useState("");
    const [otpCode, setOtpCode] = useState("");

    useEffect(() => {
        if (!auth || !isSignInWithEmailLink(auth, window.location.href)) return undefined;
        setEmailLinkReturn(true);
        const savedEmail = window.localStorage.getItem("emailForSignIn") || "";
        setEmail(savedEmail);
        if (!savedEmail) return undefined;

        let active = true;
        setBusy(true);
        completeEmailLinkSignIn(savedEmail)
            .then(() => navigate("/", { replace: true }))
            .catch((error) => {
                if (active) {
                    setMessage(getEmailLinkErrorMessage(error));
                }
            })
            .finally(() => {
                if (active) setBusy(false);
            });
        return () => {
            active = false;
        };
    }, []);

    if (authError) {
        return (
            <section className="security-auth-card">
                <h1>Sign in unavailable</h1>
                <p role="alert" className="security-error">{authError}</p>
            </section>
        );
    }

    const handleSendLink = async (event) => {
        event.preventDefault();
        setBusy(true);
        setMessage("");
        try {
            const result = await login(email);
            setEmail(result.email);
            setMessage(`A secure sign-in link was sent to ${result.email}. Open it on this device to continue, or use an email code if the link does not work.`);
        } catch (error) {
            setMessage(getEmailLinkErrorMessage(error));
        } finally {
            setBusy(false);
        }
    };

    const handleRequestEmailOtp = async () => {
        setBusy(true);
        setMessage("");
        try {
            const response = await apiFetch(`${API}/security/email-code`, {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ email })
            });
            const data = await response.json();
            if (!response.ok) throw new Error(data.message || "Unable to send an email code.");
            setOtpChallengeId(data.challengeId);
            setOtpCode("");
            setMessage(data.message || "If an account exists for this address, a security code has been sent.");
        } catch (error) {
            setMessage(error.message);
        } finally {
            setBusy(false);
        }
    };

    const handleVerifyEmailOtp = async (event) => {
        event.preventDefault();
        setBusy(true);
        setMessage("");
        try {
            const response = await apiFetch(`${API}/security/email-code/verify`, {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ challengeId: otpChallengeId, code: otpCode })
            });
            const data = await response.json();
            if (!response.ok) throw new Error(data.message || "Unable to verify the email code.");
            await completeEmailOtpSignIn(data.customToken);
            navigate("/", { replace: true });
        } catch (error) {
            setMessage(error.message);
        } finally {
            setBusy(false);
        }
    };

    const handleCompleteLink = async (event) => {
        event.preventDefault();
        setBusy(true);
        setMessage("");
        try {
            await completeEmailLinkSignIn(email);
            navigate("/", { replace: true });
        } catch (error) {
            setMessage(getEmailLinkErrorMessage(error));
        } finally {
            setBusy(false);
        }
    };

    const handleResend = async () => {
        setBusy(true);
        setMessage("");
        try {
            const result = pendingLogin
                ? await resendEmailLink()
                : await login(email);
            setEmail(result.email);
            setMessage(`A new sign-in link was sent to ${result.email}.`);
        } catch (error) {
            setMessage(getEmailLinkErrorMessage(error));
        } finally {
            setBusy(false);
        }
    };

    const handleRetry = async () => {
        setBusy(true);
        setMessage("");
        try {
            await retryLoginVerification();
        } catch (error) {
            setMessage(getEmailLinkErrorMessage(error));
        } finally {
            setBusy(false);
        }
    };

    const handleLogout = async () => {
        setBusy(true);
        try {
            await logout();
        } catch (error) {
            setMessage(error.message);
            setBusy(false);
        }
    };

    if (otpChallengeId) {
        return (
            <section className="security-auth-card">
                <h1>Enter your email code</h1>
                <p>If an account exists for {email}, a six-digit security code was sent. The code expires soon.</p>
                <form onSubmit={handleVerifyEmailOtp} className="security-otp-form">
                    <label htmlFor="email-login-code">Security code</label>
                    <input
                        id="email-login-code"
                        type="text"
                        inputMode="numeric"
                        autoComplete="one-time-code"
                        pattern="[0-9]{6}"
                        maxLength={6}
                        value={otpCode}
                        onChange={(event) => setOtpCode(event.target.value.replace(/\D/g, "").slice(0, 6))}
                        required
                    />
                    <button className="primary-btn" type="submit" disabled={busy || otpCode.length !== 6}>
                        {busy ? "Verifying..." : "Verify code and sign in"}
                    </button>
                </form>
                <button className="security-link-button" type="button" onClick={handleRequestEmailOtp} disabled={busy}>
                    Resend email code
                </button>
                {message && <p role="alert" className="security-error">{message}</p>}
            </section>
        );
    }

    if (emailLinkReturn) {
        return (
            <section className="security-auth-card">
                <h1>Complete email sign-in</h1>
                <p>Enter the email address that received this link. For security, the link must be completed with its original email address.</p>
                <form onSubmit={handleCompleteLink} className="security-otp-form">
                    <label htmlFor="email-link-address">Email</label>
                    <input
                        id="email-link-address"
                        type="email"
                        autoComplete="email"
                        value={email}
                        onChange={(event) => setEmail(event.target.value)}
                        required
                    />
                    <button className="primary-btn" type="submit" disabled={busy}>
                        {busy ? "Signing in..." : "Complete sign-in"}
                    </button>
                </form>
                <button className="security-link-button" type="button" onClick={handleResend} disabled={busy || !email}>
                    Resend sign-in link
                </button>
                <button className="security-link-button" type="button" onClick={handleRequestEmailOtp} disabled={busy || !email}>
                    Sign-in link not working? Use an email code
                </button>
                {(message || securityError) && (
                    <p role="alert" className="security-error">{message || getEmailLinkErrorMessage({ message: securityError })}</p>
                )}
            </section>
        );
    }

    if (pendingLogin || sessionStatus === "verification_required") {
        return (
            <section className="security-auth-card">
                <h1>{pendingLogin?.isRegistration ? "Check your email to finish signing up" : "Check your email to sign in"}</h1>
                <p>
                    We sent a secure sign-in link to {pendingLogin?.maskedEmail || "your registered email"}.
                    Open the link to verify your email and continue.
                </p>
                <button className="primary-btn" type="button" onClick={handleResend} disabled={busy}>
                    {busy ? "Sending..." : "Resend sign-in link"}
                </button>
                <button className="security-link-button" type="button" onClick={handleLogout} disabled={busy}>
                    Cancel and sign out
                </button>
                {message && <p role="alert" className="security-error">{message}</p>}
            </section>
        );
    }

    if (sessionStatus === "error") {
        return (
            <section className="security-auth-card">
                <h1>Login verification unavailable</h1>
                <p role="alert" className="security-error">
                    {securityError || "We could not verify this login. Access remains blocked for your protection."}
                </p>
                <button className="primary-btn" type="button" onClick={handleRetry} disabled={busy}>
                    {busy ? "Retrying..." : "Retry"}
                </button>
                <button className="security-link-button" type="button" onClick={handleLogout} disabled={busy}>
                    Sign out
                </button>
                {message && <p role="alert" className="security-error">{message}</p>}
            </section>
        );
    }

    return (
        <section className="security-auth-card">
            <h1>Login to PlayTime</h1>
            <p>We’ll email you a secure sign-in link. If it does not work, you can use an email code instead.</p>
            <form onSubmit={handleSendLink} className="security-otp-form">
                <label htmlFor="login-email">Email</label>
                <input
                    id="login-email"
                    type="email"
                    autoComplete="email"
                    placeholder="Email"
                    value={email}
                    onChange={(event) => setEmail(event.target.value)}
                    required
                />
                <button className="primary-btn" type="submit" disabled={busy}>
                    {busy ? "Sending link..." : "Email me a sign-in link"}
                </button>
            </form>
            <button className="security-link-button" type="button" onClick={handleRequestEmailOtp} disabled={busy || !email}>
                Use an email code instead
            </button>
            {message && <p role="status" className="security-message">{message}</p>}
        </section>
    );
}

export default Login;
