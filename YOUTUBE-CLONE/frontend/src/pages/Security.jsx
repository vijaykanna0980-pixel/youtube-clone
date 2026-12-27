import { useCallback, useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useAuth } from "../context/AuthContext";
import { apiFetch } from "../services/apiClient";
import { API_ORIGIN } from "../services/apiOrigin";
import "./Security.css";

const API = `${API_ORIGIN}/api/users`;

const statusLabels = {
    password_failed: "Password sign-in failed",
    otp_required: "New login verification requested",
    otp_delivery_failed: "Verification email delivery failed",
    otp_rate_limited: "Login verification rate limit reached",
    otp_failed: "Incorrect verification code",
    authenticator_setup_required: "Authenticator setup required",
    authenticator_setup_failed: "Authenticator setup failed",
    authenticator_enrolled: "Authenticator enrolled",
    authenticator_required: "New login authenticator check",
    authenticator_failed: "Incorrect authenticator code",
    authenticator_rate_limited: "Authenticator verification rate limit reached",
    verified: "New login verified",
    trusted_login: "Trusted device signed in",
    device_revoked: "Trusted device removed"
};

const formatDate = (date) => new Date(date).toLocaleString("en-IN", {
    timeZone: "Asia/Kolkata",
    dateStyle: "medium",
    timeStyle: "short"
});

const locationLabel = (record) => {
    const location = record.approximateLocation;
    const approximateCoordinates = location
        ? `Approx. ${location.latitude}, ${location.longitude}`
        : "";
    return [
        record.city,
        record.state,
        record.country,
        approximateCoordinates
    ].filter(Boolean).join(", ") || "Location unavailable";
};

function Security() {
    const { user, theme, themeSource, saveThemePreference, logout } = useAuth();
    const navigate = useNavigate();
    const [history, setHistory] = useState(null);
    const [devices, setDevices] = useState(null);
    const [authenticatorEnabled, setAuthenticatorEnabled] = useState(false);
    const loading = history === null || devices === null;
    const [savingTheme, setSavingTheme] = useState(false);
    const [busyDeviceId, setBusyDeviceId] = useState("");
    const [message, setMessage] = useState("");
    const [error, setError] = useState("");

    const loadSecurityHistory = useCallback(async () => {
        const token = await user.getIdToken();
        const response = await apiFetch(`${API}/security/history`, {
            headers: { Authorization: `Bearer ${token}` }
        });
        const data = await response.json();
        if (!response.ok) throw new Error(data.message || "Unable to load account security history");
        setHistory(data.history || []);
        setDevices(data.trustedDevices || []);
        setAuthenticatorEnabled(Boolean(data.authenticatorEnabled));
    }, [user]);

    useEffect(() => {
        let active = true;
        loadSecurityHistory()
            .catch((loadError) => {
                if (active) {
                    setError(loadError.message);
                    setHistory([]);
                    setDevices([]);
                }
            });
        return () => {
            active = false;
        };
    }, [loadSecurityHistory]);

    const handleThemeChange = async (nextTheme) => {
        setSavingTheme(true);
        setError("");
        setMessage("");
        try {
            await saveThemePreference(nextTheme);
            setMessage(`Your ${nextTheme} theme preference is saved to your account.`);
        } catch (saveError) {
            setError(saveError.message);
        } finally {
            setSavingTheme(false);
        }
    };

    const handleRevokeDevice = async (device) => {
        if (!window.confirm(`Remove trust for ${device.browser.name} on this device?`)) return;
        setBusyDeviceId(String(device.id));
        setError("");
        setMessage("");
        try {
            const token = await user.getIdToken();
            const response = await apiFetch(`${API}/security/devices/${device.id}`, {
                method: "DELETE",
                headers: { Authorization: `Bearer ${token}` }
            });
            const data = await response.json();
            if (!response.ok) throw new Error(data.message || "Unable to remove trusted device");
            setMessage(data.message);
            if (data.currentDeviceRevoked) {
                await logout();
                navigate("/login", { replace: true });
                return;
            }
            await loadSecurityHistory();
        } catch (revokeError) {
            setError(revokeError.message);
        } finally {
            setBusyDeviceId("");
        }
    };

    return (
        <section className="security-page">
            <header className="security-page-header">
                <p className="security-eyebrow">Account</p>
                <h1>Security and appearance</h1>
                <p>Review sign-ins, manage trusted devices, and set your theme.</p>
            </header>

            {error && <p role="alert" className="security-error">{error}</p>}
            {message && <p role="status" className="security-message">{message}</p>}

            <section className="security-panel">
                <h2>Appearance</h2>
                <p>
                    If you keep the automatic setting, sign-ins from 5:00 AM to
                    noon IST use light theme; other sign-in times use dark theme.
                    Choosing a theme here saves a manual preference across devices.
                </p>
                <div className="theme-options" role="group" aria-label="Theme preference">
                    <button
                        type="button"
                        aria-pressed={themeSource === "automatic"}
                        className={themeSource === "automatic" ? "selected" : ""}
                        onClick={() => handleThemeChange("automatic")}
                        disabled={savingTheme}
                    >
                        Automatic
                    </button>
                    <button
                        type="button"
                        aria-pressed={themeSource === "manual" && theme === "light"}
                        className={themeSource === "manual" && theme === "light" ? "selected" : ""}
                        onClick={() => handleThemeChange("light")}
                        disabled={savingTheme}
                    >
                        Light
                    </button>
                    <button
                        type="button"
                        aria-pressed={themeSource === "manual" && theme === "dark"}
                        className={themeSource === "manual" && theme === "dark" ? "selected" : ""}
                        onClick={() => handleThemeChange("dark")}
                        disabled={savingTheme}
                    >
                        Dark
                    </button>
                </div>
            </section>

            <section className="security-panel">
                <h2>Authenticator app</h2>
                <p>
                    {loading
                        ? "Checking authenticator status..."
                        : authenticatorEnabled
                            ? "Enabled. New or untrusted devices need an authenticator code or a one-time recovery code."
                            : "Not enabled. Sign in to enroll an authenticator before continuing."}
                </p>
                {authenticatorEnabled && (
                    <p>Recovery codes work once each. Store them somewhere private and separate from your device.</p>
                )}
            </section>

            <section className="security-panel">
                <h2>Trusted devices</h2>
                <p>Trust lasts for the configured period. Removing a device requires an authenticator code the next time it signs in.</p>
                {loading ? <p>Loading trusted devices...</p> : devices.length === 0 ? (
                    <p>No trusted devices yet.</p>
                ) : (
                    <ul className="security-record-list">
                        {devices.map((device) => (
                            <li className="security-record" key={device.id}>
                                <div>
                                    <strong>{device.browser.name} {device.browser.version}</strong>
                                    <p>{device.deviceType}{device.deviceModel ? ` · ${device.deviceModel}` : ""} · {device.operatingSystem}</p>
                                    <p>{locationLabel(device)} · IP {device.ipAddress || "Unavailable"}</p>
                                    <p>Last active {formatDate(device.lastSeenAt)} · Trusted until {formatDate(device.expiresAt)}</p>
                                </div>
                                <button
                                    type="button"
                                    onClick={() => handleRevokeDevice(device)}
                                    disabled={Boolean(busyDeviceId)}
                                >
                                    {busyDeviceId === String(device.id) ? "Removing..." : "Remove"}
                                </button>
                            </li>
                        ))}
                    </ul>
                )}
            </section>

            <section className="security-panel">
                <h2>Recent login activity</h2>
                <p>Up to 100 recent successful and failed login/verification events.</p>
                {loading ? <p>Loading login history...</p> : history.length === 0 ? (
                    <p>No login activity recorded yet.</p>
                ) : (
                    <ul className="security-record-list">
                        {history.map((event) => (
                            <li className="security-record" key={event._id}>
                                <div>
                                    <strong>{statusLabels[event.status] || event.status}</strong>
                                    <p>{event.browser?.name || "Unknown browser"} {event.browser?.version || ""} · {event.operatingSystem || "Unknown OS"}</p>
                                    <p>{event.deviceType || "Unknown device"}{event.deviceModel ? ` · ${event.deviceModel}` : ""}</p>
                                    <p>{locationLabel(event)} · IP {event.ipAddress || "Unavailable"}</p>
                                    <p>{formatDate(event.createdAt)}</p>
                                    {event.failureReason && <p className="security-record-note">{event.failureReason}</p>}
                                </div>
                            </li>
                        ))}
                    </ul>
                )}
            </section>
        </section>
    );
}

export default Security;
