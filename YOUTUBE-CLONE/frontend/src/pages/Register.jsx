
import { useState } from "react";
import { useAuth } from "../context/AuthContext";

function Register() {
    const { register, authError } = useAuth();

    const [name, setName] = useState("");
    const [email, setEmail] = useState("");
    const [password, setPassword] = useState("");
    const [message, setMessage] = useState("");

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

        try {
            await register(name, email, password);
            setMessage("Account created successfully!");
        } catch (error) {
            setMessage(error.message);
        }
    };

    return (
        <div>
            <h2>Create your PlayTime account</h2>

            <form onSubmit={handleRegister}>
                <input
                    placeholder="Name"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    required
                />

                <input
                    type="email"
                    placeholder="Email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    required
                />

                <input
                    type="password"
                    placeholder="Password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    minLength="6"
                    required
                />

                <button type="submit">Register</button>
            </form>

            <p>{message}</p>
        </div>
    );
}

export default Register;