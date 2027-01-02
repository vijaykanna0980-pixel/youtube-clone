import { useEffect, useState } from "react";
import { BrowserRouter, HashRouter, Link, NavLink, Navigate, Route, Routes, useLocation, useNavigate } from "react-router-dom";
import { isSignInWithEmailLink } from "firebase/auth";
import "./App.css";

import { useAuth } from "./context/AuthContext";
import { auth } from "./services/firebase";
import Home from "./pages/Home";
import Login from "./pages/Login";
import Register from "./pages/Register";
import Upload from "./pages/Upload";
import Watch from "./pages/Watch";
import WatchLater from "./pages/WatchLater";
import Downloads from "./pages/Downloads";
import Plans from "./pages/Plans";
import Subscription from "./pages/Subscription";
import Security from "./pages/Security";
import Call from "./pages/Call";
import Search from "./pages/Search";
import AdminPayments from "./pages/AdminPayments";
import AudioStudio from "./pages/AudioStudio";

const iconShapes = {
    bookmark: <path d="M6 4.5A1.5 1.5 0 0 1 7.5 3h9A1.5 1.5 0 0 1 18 4.5V21l-6-4-6 4V4.5Z" />,
    compass: <><circle cx="12" cy="12" r="9" /><path d="m16.2 7.8-2.7 5.7-5.7 2.7 2.7-5.7 5.7-2.7Z" /></>,
    audio: <path d="M2 10v4m4-8v12m4-15v18m4-14v10m4-14v18m4-11v4" />,
    download: <><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" /><path d="m7 10 5 5 5-5M12 15V3" /></>,
    logout: <><path d="M10 17l5-5-5-5M15 12H3" /><path d="M12 3h7a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-7" /></>,
    menu: <><path d="M4 6h16M4 12h16M4 18h16" /></>,
    play: <path d="M7 4.8a1 1 0 0 1 1.5-.86l10.2 6.2a2.2 2.2 0 0 1 0 3.72l-10.2 6.2A1 1 0 0 1 7 19.2V4.8Z" />,
    search: <><circle cx="10.8" cy="10.8" r="6.8" /><path d="m16 16 4.5 4.5" /></>,
    shield: <path d="M12 22s8-4 8-11V5l-8-3-8 3v6c0 7 8 11 8 11Z" />,
    sparkles: <><path d="m12 3 1.9 5.8L20 11l-6.1 2.2L12 19l-1.9-5.8L4 11l6.1-2.2L12 3Z" /><path d="m19 14 1.2 2.8L23 18l-2.8 1.2L19 22l-1.2-2.8L15 18l2.8-1.2L19 14Z" /></>,
    upload: <><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" /><path d="m17 8-5-5-5 5M12 3v12" /></>,
    video: <><rect x="3" y="5" width="13" height="14" rx="2" /><path d="m16 10 5-3v10l-5-3" /></>,
    close: <><path d="m18 6-12 12M6 6l12 12" /></>
};

const Router = import.meta.env.VITE_GITHUB_PAGES === "true" ? HashRouter : BrowserRouter;

function AppIcon({ name, size = 18, className }) {
    return (
        <svg
            aria-hidden="true"
            className={className}
            fill={name === "play" ? "currentColor" : "none"}
            height={size}
            stroke="currentColor"
            strokeLinecap="round"
            strokeLinejoin="round"
            strokeWidth="1.8"
            viewBox="0 0 24 24"
            width={size}
        >
            {iconShapes[name]}
        </svg>
    );
}

function AppLayout() {
    const {
        user,
        accountError,
        loading,
        sessionStatus,
        pendingLogin,
        logout,
        retryAccountFetch
    } = useAuth();
    const location = useLocation();
    const navigate = useNavigate();
    const isWatchRoute = location.pathname.startsWith("/watch/");
    const [searchQuery, setSearchQuery] = useState("");
    const [sidebarOpen, setSidebarOpen] = useState(false);
    const [slowSecurityCheck, setSlowSecurityCheck] = useState(false);

    useEffect(() => {
        if (!loading) {
            setSlowSecurityCheck(false);
            return undefined;
        }

        const timer = window.setTimeout(() => setSlowSecurityCheck(true), 8000);
        return () => window.clearTimeout(timer);
    }, [loading]);

    const handleSearch = (event) => {
        event.preventDefault();
        const query = searchQuery.trim();
        if (query) {
            navigate(`/search?q=${encodeURIComponent(query)}`);
            setSidebarOpen(false);
        }
    };

    const handleLogout = async () => {
        await logout();
        navigate("/");
    };

    const sidebarLinks = [
        { to: "/", label: "Discover", icon: "compass", end: true },
        { to: "/watch-later", label: "Watch Later", icon: "bookmark" },
        { to: "/upload", label: "Create", icon: "upload" },
        { to: "/studio", label: "AI Sound Studio", icon: "audio" },
        { to: "/call", label: "Watch together", icon: "video" },
        { to: "/plans", label: "Membership", icon: "sparkles" }
    ];

    if (loading) {
        return (
            <div className="app-loading" role="status">
                {slowSecurityCheck
                    ? "The server may be waking from idle. Your account remains protected while we check."
                    : "Checking your account security..."}
            </div>
        );
    }

    if (
        pendingLogin ||
        sessionStatus === "verification_required" ||
        sessionStatus === "error"
    ) {
        return (
            <div className="app-shell">
                <header className="app-header">
                    <Link className="app-brand" to="/">
                        <span className="brand-mark"><AppIcon name="play" size={15} /></span>
                        <span>PlayTime<span className="brand-period">.</span></span>
                    </Link>
                    <button className="header-account-button" type="button" onClick={handleLogout}>
                        <AppIcon name="logout" size={16} /> Sign out
                    </button>
                </header>
                <main className="app-content auth-content">
                    <Login />
                </main>
            </div>
        );
    }

    return (
        <div className={`app-shell${isWatchRoute ? " watch-app-shell" : ""}`}>
            <header className="app-header">
                <button
                    className="icon-button sidebar-toggle"
                    type="button"
                    aria-label={sidebarOpen ? "Close navigation" : "Open navigation"}
                    aria-expanded={sidebarOpen}
                    onClick={() => setSidebarOpen(!sidebarOpen)}
                >
                    {sidebarOpen ? <AppIcon name="close" size={21} /> : <AppIcon name="menu" size={21} />}
                </button>
                <Link className="app-brand" to="/" aria-label="PlayTime home">
                    <span className="brand-mark"><AppIcon name="play" size={15} /></span>
                    <span>PlayTime<span className="brand-period">.</span></span>
                </Link>
                <form className="global-search" role="search" onSubmit={handleSearch}>
                    <AppIcon className="global-search-icon" name="search" size={18} />
                    <input
                        aria-label="Search videos"
                        type="search"
                        placeholder="Search videos, creators, ideas..."
                        value={searchQuery}
                        onChange={(event) => setSearchQuery(event.target.value)}
                    />
                    <button type="submit" aria-label="Submit search">
                        <AppIcon name="search" size={18} />
                    </button>
                </form>
                <div className="header-actions">
                    {user ? (
                        <>
                            <Link className="header-create-button" to="/upload"><AppIcon name="upload" size={16} /> Create</Link>
                            <Link
                                className="header-avatar"
                                to="/profile/security"
                                aria-label="Open account profile and security"
                                title="Account profile and security"
                            >
                                {(user.displayName || user.email || "U").charAt(0).toUpperCase()}
                            </Link>
                        </>
                    ) : (
                        <>
                            <Link className="header-login-link" to="/login">Sign in</Link>
                            <Link className="header-create-button" to="/register">Join PlayTime</Link>
                        </>
                    )}
                </div>
            </header>

            <div className="app-layout">
                <aside className={`app-sidebar${sidebarOpen ? " is-open" : ""}`} aria-label="Sidebar navigation">
                    <nav className="sidebar-nav">
                        <span className="sidebar-label">YOUR SPACE</span>
                        {sidebarLinks.map(({ to, label, icon, end }) => (
                            <NavLink
                                className={({ isActive }) => isActive ? "sidebar-link active" : "sidebar-link"}
                                to={to}
                                key={to}
                                end={end}
                                onClick={() => setSidebarOpen(false)}
                            >
                                <AppIcon name={icon} size={19} />
                                <span>{label}</span>
                            </NavLink>
                        ))}
                        {user && (
                            <>
                                <span className="sidebar-label sidebar-label-spaced">LIBRARY</span>
                                <Link className="sidebar-link" to="/profile/downloads" onClick={() => setSidebarOpen(false)}>
                                    <AppIcon name="download" size={19} /><span>My downloads</span>
                                </Link>
                                <Link className="sidebar-link" to="/profile/subscription" onClick={() => setSidebarOpen(false)}>
                                    <AppIcon name="sparkles" size={19} /><span>My membership</span>
                                </Link>
                                <Link className="sidebar-link" to="/profile/security" onClick={() => setSidebarOpen(false)}>
                                    <AppIcon name="shield" size={19} /><span>Security</span>
                                </Link>
                            </>
                        )}
                    </nav>
                    <div className="sidebar-footer">
                        <span>Made for curious minds.</span>
                        <span>© 2026 PlayTime</span>
                    </div>
                </aside>
                {sidebarOpen && <button className="sidebar-backdrop" aria-label="Close navigation" onClick={() => setSidebarOpen(false)} />}
                <main className="app-content">
                    {user && accountError && (
                        <section className="security-auth-card" role="alert">
                            <p className="security-error">Your account details could not be loaded: {accountError}</p>
                            <button
                                className="security-link-button"
                                type="button"
                                onClick={() => retryAccountFetch().catch(() => {})}
                            >
                                Retry account loading
                            </button>
                        </section>
                    )}
                    <Routes>
                        <Route
                            path="/"
                            element={auth && isSignInWithEmailLink(auth, window.location.href) ? <Login /> : <Home />}
                        />
                        <Route path="/search" element={<Search />} />
                        <Route path="/upload" element={<Upload />} />
                        <Route path="/studio" element={<AudioStudio />} />
                        <Route path="/watch/:id" element={<Watch />} />
                        <Route path="/watch-later" element={<WatchLater />} />
                        <Route path="/call" element={<Call />} />
                        <Route path="/call/:roomId" element={<Call />} />
                        <Route path="/profile/downloads" element={<Downloads />} />
                        <Route path="/profile/subscription" element={<Subscription />} />
                        <Route path="/profile/security" element={<Security />} />
                        <Route path="/plans" element={<Plans />} />
                        <Route path="/admin/payments" element={<AdminPayments />} />
                        <Route path="/login" element={<Login />} />
                        <Route path="/register" element={<Register />} />
                        <Route path="*" element={<Navigate to="/" replace />} />
                    </Routes>
                </main>
            </div>
        </div>
    );
}

function App() {
    return (
        <Router>
            <AppLayout />
        </Router>
    );
}

export default App;
