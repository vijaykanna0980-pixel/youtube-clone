import { useEffect, useState } from "react";
import { Link, Navigate } from "react-router-dom";
import { useAuth } from "../context/AuthContext";
import {
    clearDownloads,
    deleteDownload,
    getDownloads,
    getMediaUrl
} from "../services/videoService";

const formatFileSize = (size) => {
    if (!size) return "—";
    if (size < 1024 * 1024) return `${(size / 1024).toFixed(0)} KB`;
    return `${(size / (1024 * 1024)).toFixed(1)} MB`;
};

function Downloads() {
    const { user, loading: authLoading } = useAuth();
    const [downloadData, setDownloadData] = useState(null);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState("");
    const [refreshKey, setRefreshKey] = useState(0);
    const [deletingId, setDeletingId] = useState("");
    const [clearing, setClearing] = useState(false);

    useEffect(() => {
        if (!user) return undefined;

        let active = true;
        getDownloads(user)
            .then((data) => {
                if (active) setDownloadData(data);
            })
            .catch((requestError) => {
                if (active) setError(requestError.message || "Unable to load downloads");
            })
            .finally(() => {
                if (active) setLoading(false);
            });

        return () => {
            active = false;
        };
    }, [user, refreshKey]);

    if (authLoading) {
        return <div className="downloads-message">Loading your profile...</div>;
    }

    if (!user) {
        return <Navigate to="/login" replace />;
    }

    if (loading) {
        return <div className="downloads-message">Loading your downloads...</div>;
    }

    const { downloads = [], quota } = downloadData || {};
    const retryLoad = () => {
        setError("");
        setLoading(true);
        setRefreshKey((key) => key + 1);
    };

    const handleDelete = async (download) => {
        if (!window.confirm(`Remove "${download.videoTitle}" from your download history?`)) {
            return;
        }

        setDeletingId(download._id);
        setError("");
        try {
            await deleteDownload(download._id, user);
            setDownloadData((previous) => ({
                ...previous,
                downloads: (previous?.downloads || []).filter(
                    (item) => item._id !== download._id
                )
            }));
        } catch (deleteError) {
            setError(deleteError.message || "Unable to delete download");
        } finally {
            setDeletingId("");
        }
    };

    const handleClear = async () => {
        if (!window.confirm("Clear your entire download history?")) {
            return;
        }

        setClearing(true);
        setError("");
        try {
            await clearDownloads(user);
            setDownloadData((previous) => ({
                ...previous,
                downloads: []
            }));
        } catch (clearError) {
            setError(clearError.message || "Unable to clear download history");
        } finally {
            setClearing(false);
        }
    };

    return (
        <main className="downloads-page">
            <header className="downloads-header">
                <div>
                    <p className="downloads-eyebrow">YOUR PROFILE</p>
                    <h1>Downloads</h1>
                    <p>Download history and your current plan allowance.</p>
                </div>
                {quota && (
                    <section className="quota-card" aria-label="Daily download quota">
                        <span className="quota-plan">{quota.plan} plan</span>
                        <strong>{quota.remaining} remaining today</strong>
                        <span>{quota.used} of {quota.limit} downloads used</span>
                        <span>Resets {new Date(quota.resetsAt).toLocaleString()}</span>
                    </section>
                )}
            </header>

            {downloads.length > 0 && (
                <div className="downloads-actions">
                    <button
                        type="button"
                        className="clear-downloads-button"
                        onClick={handleClear}
                        disabled={clearing}
                    >
                        {clearing ? "Clearing..." : "Clear all"}
                    </button>
                </div>
            )}

            {error && (
                <div className="downloads-message downloads-error" role="alert">
                    <p>{error}</p>
                    <button type="button" onClick={retryLoad}>
                        Try again
                    </button>
                </div>
            )}

            {!error && downloads.length === 0 ? (
                <section className="downloads-empty">
                    <h2>No downloads yet</h2>
                    <p>Choose a video and use its Download button to get started.</p>
                    <Link to="/">Browse videos</Link>
                </section>
            ) : !error && (
                <section className="download-list" aria-label="Download history">
                    {downloads.map((download) => (
                        <article className="download-card" key={download._id}>
                            <Link
                                to={`/watch/${download.videoId}`}
                                className="download-card-play"
                                aria-label={`Play ${download.videoTitle}`}
                            >
                                <img
                                    src={
                                        getMediaUrl(download.thumbnailUrl) ||
                                        "https://placehold.co/320x180?text=Video"
                                    }
                                    alt=""
                                />
                                <span aria-hidden="true">Play</span>
                            </Link>
                            <div className="download-card-details">
                                <h2>
                                    <Link to={`/watch/${download.videoId}`}>
                                        {download.videoTitle}
                                    </Link>
                                </h2>
                                <p>
                                    Downloaded {new Date(download.downloadedAt).toLocaleString()}
                                </p>
                                <div className="download-meta">
                                    <span className={`download-status status-${download.status}`}>
                                        {download.status}
                                    </span>
                                    <span>{formatFileSize(download.fileSizeBytes)}</span>
                                    <span>{download.planUsed} plan</span>
                                    <span>{download.quality || "Original"}</span>
                                    {download.isDuplicate && <span>Repeat download</span>}
                                    {download.failureReason && (
                                        <span>{download.failureReason.replaceAll("_", " ")}</span>
                                    )}
                                </div>
                                <button
                                    type="button"
                                    className="delete-download-button"
                                    onClick={() => handleDelete(download)}
                                    disabled={deletingId === download._id || clearing}
                                >
                                    {deletingId === download._id ? "Removing..." : "Delete"}
                                </button>
                            </div>
                        </article>
                    ))}
                </section>
            )}
        </main>
    );
}

export default Downloads;
