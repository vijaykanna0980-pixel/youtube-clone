import { useEffect, useState } from "react";
import { useAuth } from "../context/AuthContext";
import "./Security.css";

function Login() {
    const {
        login,
        pendingLogin,
        sessionStatus,
        securityError,
        authError,
        checkLoginOtpDelivery,
        verifyLoginOtp,
        resendLoginOtp,
        retryLoginVerification,
        logout
    } = useAuth();

    const [email, setEmail] = useState("");
    const [password, setPassword] = useState("");
    const [code, setCode] = useState("");
    const [message, setMessage] = useState("");
    const [busy, setBusy] = useState(false);

    useEffect(() => {
        if (!pendingLogin?.challengeId) return undefined;

        if (pendingLogin.deliveryStatus === "sent") {
            setMessage(`A verification code was sent to ${pendingLogin.maskedEmail || "your registered email"}.`);
            return undefined;
        }
        if (pendingLogin.deliveryStatus === "failed") {
            setMessage(pendingLogin.deliveryError || "Email delivery failed. Sign out and sign in again to restart verification.");
            return undefined;
        }

        let active = true;
        let timer;
        const checkDelivery = async () => {
            try {
                const result = await checkLoginOtpDelivery();
                if (!active) return;
                if (result.deliveryStatus === "sent") {
                    setMessage(`A verification code was sent to ${pendingLogin.maskedEmail || "your registered email"}.`);
                } else if (result.deliveryStatus === "failed") {
                    setMessage(result.deliveryError || "Email delivery failed. Sign out and sign in again to restart verification.");
                } else {
                    timer = window.setTimeout(checkDelivery, 1500);
                }
            } catch (error) {
                if (!active) return;
                setMessage(error.message);
                timer = window.setTimeout(checkDelivery, 4000);
            }
        };
        timer = window.setTimeout(checkDelivery, 1000);
        return () => {
            active = false;
            window.clearTimeout(timer);
        };
    }, [
        pendingLogin?.challengeId,
        pendingLogin?.deliveryStatus,
        pendingLogin?.deliveryError,
        pendingLogin?.maskedEmail,
        checkLoginOtpDelivery
    ]);

    if (authError) {
        return (
            <section className="security-auth-card">
                <h1>Sign in unavailable</h1>
                <p role="alert" className="security-error">{authError}</p>
            </section>
        );
    }

    const handleLogin = async (event) => {
        event.preventDefault();
        setBusy(true);
        setMessage("");
        try {
            const result = await login(email, password);
            setMessage(result.verificationRequired
                ? `Sending a verification code to ${result.maskedEmail || "your registered email"}...`
                : "Login successful.");
        } catch (error) {
            setMessage(error.message);
        } finally {
            setBusy(false);
        }
    };

    const handleVerify = async (event) => {
        event.preventDefault();
        setBusy(true);
        setMessage("");
        try {
            await verifyLoginOtp(code);
            setCode("");
            setMessage("Login verified successfully.");
        } catch (error) {
            setMessage(error.message);
        } finally {
            setBusy(false);
        }
    };

    const handleResend = async () => {
        setBusy(true);
        setMessage("");
        try {
            await resendLoginOtp();
            setCode("");
            setMessage("Sending a new verification code...");
        } catch (error) {
            setMessage(error.message);
        } finally {
            setBusy(false);
        }
    };

    const handleRetry = async () => {
        setBusy(true);
        setMessage("");
        try {
            const result = await retryLoginVerification();
            if (result.verificationRequired) {
                setMessage(`Sending a verification code to ${result.maskedEmail || "your registered email"}...`);
            }
        } catch (error) {
            setMessage(error.message);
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

    if (pendingLogin || sessionStatus === "verification_required") {
        return (
            <section className="security-auth-card">
                <h1>{pendingLogin?.isRegistration ? "Verify your account" : "Verify this login"}</h1>
                <p>
                    {pendingLogin?.deliveryStatus === "pending"
                        ? `Sending a six-digit code to ${pendingLogin.maskedEmail || "your registered email"}...`
                        : pendingLogin?.deliveryStatus === "failed"
                            ? "We couldn't deliver the code. Review the delivery message below. Sign out, then sign in again to restart verification."
                            : `Enter the six-digit code sent to ${pendingLogin?.maskedEmail || "your registered email"} to ${pendingLogin?.isRegistration ? "finish creating your account" : "finish signing in"}.`}
                </p>
                <form onSubmit={handleVerify} className="security-otp-form">
                    <label htmlFor="login-otp">Email verification code</label>
                    <input
                        id="login-otp"
                        inputMode="numeric"
                        autoComplete="one-time-code"
                        pattern="[0-9]{6}"
                        maxLength={6}
                        value={code}
                        onChange={(event) => setCode(event.target.value.replace(/\D/g, ""))}
                        required
                    />
                    <button className="primary-btn" type="submit" disabled={busy || code.length !== 6}>
                        {busy
                            ? "Verifying..."
                            : pendingLogin?.isRegistration
                                ? "Verify and create account"
                                : "Verify and sign in"}
                    </button>
                </form>
                <button
                    className="security-link-button"
                    type="button"
                    onClick={handleResend}
                    disabled={busy || pendingLogin?.deliveryStatus === "pending"}
                >
                    {busy ? "Sending..." : "Resend code"}
                </button>
                <button className="security-link-button" type="button" onClick={handleLogout} disabled={busy}>
                    Cancel and sign out
                </button>
                {message && <p role="status" className="security-message">{message}</p>}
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
                {message && <p role="status" className="security-message">{message}</p>}
            </section>
        );
    }

    return (
        <section className="security-auth-card">
            <h1>Login to PlayTime</h1>
            <form onSubmit={handleLogin} className="security-otp-form">
                <label htmlFor="login-email">Email</label>
                <input
                    id="login-email"
                    type="email"
                    autoComplete="username"
                    placeholder="Email"
                    value={email}
                    onChange={(event) => setEmail(event.target.value)}
                    required
                />
                <label htmlFor="login-password">Password</label>
                <input
                    id="login-password"
                    type="password"
                    autoComplete="current-password"
                    placeholder="Password"
                    value={password}
                    onChange={(event) => setPassword(event.target.value)}
                    required
                />
                <button className="primary-btn" type="submit" disabled={busy}>
                    {busy ? "Signing in..." : "Login"}
                </button>
            </form>
            {message && <p role="status" className="security-message">{message}</p>}
        </section>
    );
}

export default Login;
