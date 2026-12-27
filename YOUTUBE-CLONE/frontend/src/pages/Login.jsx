import { useState } from "react";
import { useAuth } from "../context/AuthContext";
import "./Security.css";

function Login() {
    const {
        login,
        pendingLogin,
        sessionStatus,
        authenticatorSetup,
        recoveryCodes,
        securityError,
        authError,
        verifyLoginOtp,
        resendLoginOtp,
        beginAuthenticatorSetup,
        enableAuthenticator,
        confirmAuthenticatorEnrollment,
        retryLoginVerification,
        logout
    } = useAuth();

    const [email, setEmail] = useState("");
    const [password, setPassword] = useState("");
    const [code, setCode] = useState("");
    const [recoveryCodesSaved, setRecoveryCodesSaved] = useState(false);
    const [message, setMessage] = useState("");
    const [busy, setBusy] = useState(false);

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
                ? result.verificationMethod === "authenticator"
                    ? "Enter a code from your authenticator app."
                    : `A verification code was sent to ${result.maskedEmail}.`
                : result.authenticatorSetupRequired
                    ? "Set up an authenticator to secure your account."
                : "Login successful.");
        } catch (error) {
            setMessage(error.message);
        } finally {
            setBusy(false);
        }
    };

    const handleStartAuthenticatorSetup = async () => {
        setBusy(true);
        setMessage("");
        try {
            await beginAuthenticatorSetup();
        } catch (error) {
            setMessage(error.message);
        } finally {
            setBusy(false);
        }
    };

    const handleEnableAuthenticator = async (event) => {
        event.preventDefault();
        setBusy(true);
        setMessage("");
        try {
            await enableAuthenticator(authenticatorSetup.secret, code);
            setCode("");
            setRecoveryCodesSaved(false);
        } catch (error) {
            setMessage(error.message);
        } finally {
            setBusy(false);
        }
    };

    const handleConfirmRecoveryCodes = async () => {
        setBusy(true);
        setMessage("");
        try {
            await confirmAuthenticatorEnrollment();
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
            setMessage("A new verification code was sent.");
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
                setMessage(result.verificationMethod === "authenticator"
                    ? "Enter a code from your authenticator app."
                    : `A verification code was sent to ${result.maskedEmail}.`);
            } else if (result.authenticatorSetupRequired) {
                setMessage("Set up an authenticator to secure your account.");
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

    if (sessionStatus === "authenticator_setup_required") {
        return (
            <section className="security-auth-card">
                <h1>Secure your account</h1>
                <p>
                    Set up an authenticator app before continuing. This first
                    setup follows your password sign-in and does not require email.
                </p>
                {!authenticatorSetup ? (
                    <button
                        className="primary-btn"
                        type="button"
                        onClick={handleStartAuthenticatorSetup}
                        disabled={busy}
                    >
                        {busy ? "Preparing setup..." : "Set up authenticator"}
                    </button>
                ) : (
                    <>
                        <p>
                            In your authenticator app, add an account using the
                            setup key below. Enter it as a time-based code (TOTP).
                        </p>
                        <p><strong>Account:</strong> {authenticatorSetup.email}</p>
                        <p className="authenticator-secret">{authenticatorSetup.secret}</p>
                        <form onSubmit={handleEnableAuthenticator} className="security-otp-form">
                            <label htmlFor="authenticator-setup-code">Six-digit authenticator code</label>
                            <input
                                id="authenticator-setup-code"
                                inputMode="numeric"
                                autoComplete="one-time-code"
                                pattern="[0-9]{6}"
                                maxLength={6}
                                value={code}
                                onChange={(event) => setCode(event.target.value.replace(/\D/g, ""))}
                                required
                            />
                            <button className="primary-btn" type="submit" disabled={busy || code.length !== 6}>
                                {busy ? "Verifying..." : "Enable authenticator"}
                            </button>
                        </form>
                    </>
                )}
                <button className="security-link-button" type="button" onClick={handleLogout} disabled={busy}>
                    Sign out
                </button>
                {message && <p role="status" className="security-message">{message}</p>}
            </section>
        );
    }

    if (sessionStatus === "recovery_codes") {
        return (
            <section className="security-auth-card">
                <h1>Save your recovery codes</h1>
                <p>
                    Each code works once if you lose access to your authenticator.
                    Save these now; they cannot be shown again.
                </p>
                <ul className="authenticator-recovery-codes">
                    {recoveryCodes.map((recoveryCode) => (
                        <li key={recoveryCode}><code>{recoveryCode}</code></li>
                    ))}
                </ul>
                <label className="recovery-codes-confirm">
                    <input
                        type="checkbox"
                        checked={recoveryCodesSaved}
                        onChange={(event) => setRecoveryCodesSaved(event.target.checked)}
                    />
                    I saved these recovery codes
                </label>
                <button
                    className="primary-btn"
                    type="button"
                    onClick={handleConfirmRecoveryCodes}
                    disabled={busy || !recoveryCodesSaved}
                >
                    {busy ? "Finishing setup..." : "Continue"}
                </button>
                <button className="security-link-button" type="button" onClick={handleLogout} disabled={busy}>
                    Sign out
                </button>
                {message && <p role="alert" className="security-error">{message}</p>}
            </section>
        );
    }

    if (pendingLogin || sessionStatus === "verification_required") {
        const isAuthenticator = pendingLogin?.verificationMethod === "authenticator";
        const normalizedCode = code.replace(/[\s-]/g, "");
        const canSubmitCode = isAuthenticator
            ? /^\d{6}$/.test(normalizedCode) || /^[A-F0-9]{18}$/i.test(normalizedCode)
            : code.length === 6;
        return (
            <section className="security-auth-card">
                <h1>{isAuthenticator ? "Verify with authenticator" : "Verify this login"}</h1>
                <p>
                    {isAuthenticator
                        ? "This device is new or untrusted. Enter a six-digit code from your authenticator app or one of your recovery codes."
                        : `This browser, device, network, or location is new. Enter the six-digit code sent to ${pendingLogin?.maskedEmail || "your registered email"}.`}
                </p>
                <form onSubmit={handleVerify} className="security-otp-form">
                    <label htmlFor="login-otp">{isAuthenticator ? "Authenticator or recovery code" : "Email verification code"}</label>
                    <input
                        id="login-otp"
                        inputMode={isAuthenticator ? "text" : "numeric"}
                        autoComplete="one-time-code"
                        maxLength={isAuthenticator ? 20 : 6}
                        value={code}
                        onChange={(event) => setCode(
                            isAuthenticator ? event.target.value.toUpperCase() : event.target.value.replace(/\D/g, "")
                        )}
                        required
                    />
                    <button className="primary-btn" type="submit" disabled={busy || !canSubmitCode}>
                        {busy ? "Verifying..." : "Verify and sign in"}
                    </button>
                </form>
                {!isAuthenticator && (
                    <button className="security-link-button" type="button" onClick={handleResend} disabled={busy}>
                        Resend code
                    </button>
                )}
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
