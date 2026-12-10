import { BrowserRouter, Link, Navigate, Route, Routes, useNavigate } from "react-router-dom";
import "./App.css";

import { useAuth } from "./context/AuthContext";
import Home from "./pages/Home";
import Login from "./pages/Login";
import Register from "./pages/Register";
import Upload from "./pages/Upload";
import Watch from "./pages/Watch";

function AppLayout() {
    const { user, loading, logout } = useAuth();
    const navigate = useNavigate();

    const handleLogout = async () => {
        await logout();
        navigate("/");
    };

    return (
        <div className="app-shell">
            <header className="app-header">
                <Link className="app-brand" to="/">MyTube</Link>
                <nav className="app-nav" aria-label="Main navigation">
                    <Link to="/">Home</Link>
                    <Link to="/upload">Upload</Link>
                    {!loading && (
                        user ? (
                            <button type="button" onClick={handleLogout}>
                                Sign out
                            </button>
                        ) : (
                            <>
                                <Link to="/login">Login</Link>
                                <Link to="/register">Register</Link>
                            </>
                        )
                    )}
                </nav>
            </header>

            <main className="app-content">
                <Routes>
                    <Route path="/" element={<Home />} />
                    <Route path="/upload" element={<Upload />} />
                    <Route path="/watch/:id" element={<Watch />} />
                    <Route path="/login" element={<Login />} />
                    <Route path="/register" element={<Register />} />
                    <Route path="*" element={<Navigate to="/" replace />} />
                </Routes>
            </main>
        </div>
    );
}

function App() {
    return (
        <BrowserRouter>
            <AppLayout />
        </BrowserRouter>
    );
}

export default App;
