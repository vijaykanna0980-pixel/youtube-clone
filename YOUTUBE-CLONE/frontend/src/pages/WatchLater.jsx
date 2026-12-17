import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import VideoCard from "../components/VideoCard";
import { useAuth } from "../context/AuthContext";
import { getVideos } from "../services/videoService";
import {
    readWatchLaterIds,
    removeWatchLaterVideo
} from "../services/watchLaterService";
import "./WatchLater.css";

function WatchLater() {
    const { user } = useAuth();
    const [savedIds, setSavedIds] = useState([]);
    const [videos, setVideos] = useState([]);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState("");

    useEffect(() => {
        let active = true;
        const userId = user?.uid || "guest";

        const refreshSavedIds = () => {
            try {
                setSavedIds(readWatchLaterIds(userId));
                setError("");
            } catch (storageError) {
                setError(storageError.message || "Unable to load saved videos.");
            }
        };

        const loadPage = async () => {
            try {
                const ids = readWatchLaterIds(userId);
                if (active) setSavedIds(ids);
                const allVideos = await getVideos();
                if (active) setVideos(allVideos);
            } catch (loadError) {
                if (active) setError(loadError.message || "Unable to load Watch Later.");
            } finally {
                if (active) setLoading(false);
            }
        };

        window.addEventListener("storage", refreshSavedIds);
        window.addEventListener("vydelle-watch-later-updated", refreshSavedIds);
        loadPage();

        return () => {
            active = false;
            window.removeEventListener("storage", refreshSavedIds);
            window.removeEventListener("vydelle-watch-later-updated", refreshSavedIds);
        };
    }, [user?.uid]);

    const savedVideos = useMemo(
        () => savedIds
            .map((savedId) => videos.find((video) => video._id === savedId))
            .filter(Boolean),
        [savedIds, videos]
    );

    const handleRemove = (videoId) => {
        try {
            setSavedIds(removeWatchLaterVideo(videoId, user?.uid || "guest"));
            setError("");
        } catch (removeError) {
            setError(removeError.message || "Unable to remove the saved video.");
        }
    };

    return (
        <main className="watch-later-page">
            <header className="watch-later-hero">
                <div>
                    <span className="watch-later-eyebrow">YOUR NEXT GREAT WATCH</span>
                    <h1>Watch Later<span>.</span></h1>
                    <p>A calm little shelf for videos you want to come back to.</p>
                </div>
                <div className="watch-later-counter" aria-label={`${savedIds.length} saved videos`}>
                    <strong>{savedIds.length.toString().padStart(2, "0")}</strong>
                    <span>saved videos</span>
                </div>
            </header>

            <div className="watch-later-note">
                Saved in this browser{user ? " for your account" : " on this device"} · Not synced across devices
            </div>

            {error && <p className="watch-later-error" role="alert">{error}</p>}
            {loading ? (
                <p className="watch-later-message">Gathering your saved videos...</p>
            ) : savedIds.length === 0 ? (
                <section className="watch-later-empty">
                    <span aria-hidden="true">☆</span>
                    <h2>Your watchlist is ready</h2>
                    <p>Save a video from its Watch page and it will be waiting here.</p>
                    <Link to="/">Explore videos <span>→</span></Link>
                </section>
            ) : savedVideos.length === 0 ? (
                <section className="watch-later-empty">
                    <h2>Saved videos aren’t available</h2>
                    <p>They may have been removed or are outside the current video list.</p>
                </section>
            ) : (
                <section className="watch-later-grid" aria-label="Saved videos">
                    {savedVideos.map((video) => (
                        <article className="watch-later-card" key={video._id}>
                            <VideoCard video={video} />
                            <button type="button" onClick={() => handleRemove(video._id)}>
                                Remove from Watch Later
                            </button>
                        </article>
                    ))}
                </section>
            )}
        </main>
    );
}

export default WatchLater;
