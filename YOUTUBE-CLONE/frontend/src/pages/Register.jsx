
import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useAuth } from "../context/AuthContext";
import "./Security.css";

const getRegistrationErrorMessage = (error) => {
    const messages = {
        "auth/email-already-in-use": "An account with this email already exists. Sign in instead.",
        "auth/invalid-email": "Enter a valid email address.",
        "auth/weak-password": "Choose a stronger password with at least six characters.",
        "auth/operation-not-allowed": "Email and password sign-up is not enabled for this app.",
        "auth/network-request-failed": "Could not connect to the sign-up service. Check your connection and try again."
    };
    return messages[error.code] || error.message || "Could not create your account. Please try again.";
};

function Register() {
    const { register, authError } = useAuth();
    const navigate = useNavigate();

    const [name, setName] = useState("");
    const [email, setEmail] = useState("");
    const [password, setPassword] = useState("");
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
            await register(name, email, password);
            navigate("/", { replace: true });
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
                <label htmlFor="register-password">Password</label>
                <input
                    id="register-password"
                    type="password"
                    placeholder="Password"
                    autoComplete="new-password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    minLength="6"
                    disabled={busy}
                    required
                />
                <button className="primary-btn" type="submit" disabled={busy}>
                    {busy ? "Creating account..." : "Create account"}
                </button>
            </form>
            {message && <p role="alert" className="security-error">{message}</p>}
            <p>
                Already have an account? <Link className="security-link-button" to="/login">Sign in</Link>
            </p>
        </section>
    );
}

export default Register;