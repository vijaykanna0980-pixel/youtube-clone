
import { useState } from "react";
import { Link } from "react-router-dom";
import { useAuth } from "../context/AuthContext";
import "./Security.css";

const getRegistrationErrorMessage = (error) => {
    const messages = {
        "auth/email-already-in-use": "An account with this email already exists. Sign in instead.",
        "auth/invalid-email": "Enter a valid email address.",
        "auth/operation-not-allowed": "Enable Email link sign-in in Firebase Authentication settings.",
        "auth/unauthorized-domain": "Add this website's domain to Firebase Authentication's authorized domains.",
        "auth/quota-exceeded": "Firebase's email sign-in quota is reached. Wait for it to reset or upgrade the Firebase plan.",
        "auth/too-many-requests": "Too many sign-in links were requested. Wait a little and try again.",
        "auth/network-request-failed": "Could not connect to the sign-up service. Check your connection and try again."
    };
    return messages[error.code] || error.message || "Could not create your account. Please try again.";
};

function Register() {
    const { register, authError } = useAuth();

    const [name, setName] = useState("");
    const [email, setEmail] = useState("");
    const [message, setMessage] = useState("");
    const [busy, setBusy] = useState(false);

    if (authError) {
        return (
            <section className="security-auth-card">
                <h1>Registration unavailable</h1>
                <p role="alert" className="security-error">{authError}</p>
            </section>
        );
    }

    const handleRegister = async (e) => {
        e.preventDefault();
        setBusy(true);
        setMessage("");
        try {
            const result = await register(name, email);
            setMessage(`A secure sign-in link was sent to ${result.email}. Open it on this device to finish creating your account.`);
        } catch (error) {
            setMessage(getRegistrationErrorMessage(error));
        } finally {
            setBusy(false);
        }
    };

    return (
        <section className="security-auth-card">
            <h1>Create your PlayTime account</h1>
            <form className="security-otp-form" onSubmit={handleRegister}>
                <label htmlFor="register-name">Name</label>
                <input
                    id="register-name"
                    placeholder="Name"
                    autoComplete="name"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    disabled={busy}
                    required
                />
                <label htmlFor="register-email">Email</label>
                <input
                    id="register-email"
                    type="email"
                    placeholder="Email"
                    autoComplete="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    disabled={busy}
                    required
                />
                <button className="primary-btn" type="submit" disabled={busy}>
                    {busy ? "Sending link..." : "Email me a sign-in link"}
                </button>
            </form>
            {message && <p role="status" className="security-message">{message}</p>}
            <p>
                Already have an account? <Link className="security-link-button" to="/login">Sign in</Link>
            </p>
        </section>
    );
}

export default Register;