import { useCallback, useEffect, useState } from "react";
import { useParams, Link, useNavigate } from "react-router-dom";
import {
  getVideos,
  getVideo,
  increaseViews,
  downloadVideo
} from "../services/videoService";

import Comments from "../components/Comments";
import VideoPlayer from "../components/VideoPlayer";
import VideoCard from "../components/VideoCard";
import { useAuth } from "../context/AuthContext";
import {
  readWatchLaterIds,
  toggleWatchLaterVideo
} from "../services/watchLaterService";

const getWatchLaterState = (userId) => {
  try {
    return { ids: readWatchLaterIds(userId), error: "" };
  } catch (storageError) {
    return { ids: [], error: storageError.message || "Unable to load Watch Later." };
  }
};

function Watch() {
  const { id } = useParams();
  const navigate = useNavigate();
  const { user } = useAuth();

  const [video, setVideo] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [requiredPlan, setRequiredPlan] = useState("");
  const [requiresSignIn, setRequiresSignIn] = useState(false);
  const [downloadError, setDownloadError] = useState("");
  const [downloadMessage, setDownloadMessage] = useState("");
  const [downloading, setDownloading] = useState(false);
  const [nextVideo, setNextVideo] = useState(null);
  const [relatedVideos, setRelatedVideos] = useState([]);
  const [commentsOpen, setCommentsOpen] = useState(false);
  const [detailsExpanded, setDetailsExpanded] = useState(false);
  const [shareMessage, setShareMessage] = useState("");
  const [watchLaterState, setWatchLaterState] = useState(() =>
    getWatchLaterState(user?.uid || "guest")
  );
  const [watchLaterMessage, setWatchLaterMessage] = useState("");
  const watchLaterSaved = video && watchLaterState.ids.includes(video._id);

  useEffect(() => {
    const refreshWatchLater = () => {
      setWatchLaterState(getWatchLaterState(user?.uid || "guest"));
    };
    window.addEventListener("storage", refreshWatchLater);
    window.addEventListener("vydelle-watch-later-updated", refreshWatchLater);
    return () => {
      window.removeEventListener("storage", refreshWatchLater);
      window.removeEventListener("vydelle-watch-later-updated", refreshWatchLater);
    };
  }, [user?.uid]);

  const handleToggleWatchLater = () => {
    if (!video) return;
    try {
      const result = toggleWatchLaterVideo(video._id, user?.uid || "guest");
      setWatchLaterState({ ids: result.ids, error: "" });
      setWatchLaterMessage(result.isSaved ? "Added to Watch Later." : "Removed from Watch Later.");
    } catch (storageError) {
      setWatchLaterState((current) => ({
        ...current,
        error: storageError.message || "Unable to update Watch Later."
      }));
      setWatchLaterMessage("");
    }
  };

  const handleShare = async () => {
    const shareData = {
      title: video.title,
      text: `Watch ${video.title} on PlayTime`,
      url: window.location.href
    };

    if (navigator.share) {
      try {
        await navigator.share(shareData);
        setShareMessage("");
        return;
      } catch (shareError) {
        if (shareError.name === "AbortError") return;
        console.error("Unable to share video:", shareError);
      }
    }

    try {
      if (!navigator.clipboard?.writeText) throw new Error("Clipboard access is unavailable");
      await navigator.clipboard.writeText(shareData.url);
      setShareMessage("Video link copied.");
    } catch (copyError) {
      console.error("Unable to copy the video link:", copyError);
      setShareMessage("Copy this page address to share the video.");
    }
  };

  const playNextVideo = useCallback(() => {
    if (nextVideo) navigate(`/watch/${nextVideo._id}`);
  }, [navigate, nextVideo]);

  useEffect(() => {
    let active = true;
    getVideos().then((videos) => {
      if (!active) return;
      const currentIndex = videos.findIndex((item) => item._id === id);
      setNextVideo(currentIndex >= 0 ? videos[currentIndex + 1] || null : null);
      setRelatedVideos(videos.filter((item) => item._id !== id).slice(0, 6));
    }).catch((listError) => {
      console.error("Unable to load the next video:", listError);
      if (active) {
        setNextVideo(null);
        setRelatedVideos([]);
      }
    });
    return () => {
      active = false;
    };
  }, [id]);

  const handleDownload = async (quality) => {
    if (!video) return;
    if (!user) {
      setDownloadError("Sign in to download this video.");
      return;
    }

    setDownloading(true);
    setDownloadError("");
    setDownloadMessage("");

    try {
      await downloadVideo(video._id, user, quality);
      setDownloadMessage("Your download has started. Check My Downloads for its status and quota.");
    } catch (downloadRequestError) {
      setDownloadError(downloadRequestError.message || "Download failed");
    } finally {
      setDownloading(false);
    }
  };

  useEffect(() => {
    let active = true;

    async function loadVideo() {
      setLoading(true);
      setError("");
      setVideo(null);
      setRequiredPlan("");
      setRequiresSignIn(false);
      setDetailsExpanded(false);
      setShareMessage("");

      try {
        // Fetch video details
        const data = await getVideo(id, user);

        if (!active) return;

        const videoData = data?.video || data;

        if (!videoData || !videoData.videoUrl) {
          throw new Error("Video not found");
        }

        setVideo(videoData);

        // Increase video views
        try {
          await increaseViews(id);

          if (active) {
            setVideo((previous) =>
              previous
                ? {
                    ...previous,
                    views: Number(previous.views || 0) + 1
                  }
                : previous
            );
          }
        } catch (viewError) {
          console.error(
            "Unable to update views:",
            viewError
          );
        }
      } catch (err) {
        if (active) {
          setRequiredPlan(err.requiredPlan || "");
          setRequiresSignIn(err.status === 401);
          setError(
            err.message || "Unable to load video"
          );
        }
      } finally {
        if (active) {
          setLoading(false);
        }
      }
    }

    loadVideo();

    return () => {
      active = false;
    };
  }, [id, user]);

  // Loading screen
  if (loading) {
    return (
      <div className="watch-message">
        <div className="loading-spinner"></div>
        <h2>Preparing your experience...</h2>
      </div>
    );
  }

  // Error screen
  if (error || !video) {
    return (
      <div className="watch-message">
        <h2>Video unavailable</h2>

        <p>
          {error || "This video could not be found."}
        </p>

        <Link
          to="/"
          className="watch-back-button"
        >
          ← Back to Home
        </Link>
        {requiredPlan && (
          <Link to="/plans" className="watch-back-button">
            View {requiredPlan} plan
          </Link>
        )}
        {requiresSignIn && (
          <Link to="/login" className="watch-back-button">
            Sign in to view plans
          </Link>
        )}
      </div>
    );
  }

  return (
    <main className="watch-page">
      <section className="watch-main">

        {/* VIDEO PLAYER */}
        <div className="player-container">
          <Link className="mobile-watch-back" to="/" aria-label="Back to videos">‹</Link>
          <VideoPlayer
            key={video._id}
            video={video}
            nextVideo={nextVideo}
            onNextVideo={playNextVideo}
            onDownload={handleDownload}
            isDownloading={downloading}
            downloadMessage={downloadError || downloadMessage}
          />
        </div>

        {/* VIDEO INFORMATION */}
        <div className="watch-details">

          <span className="watch-category">
            {video.category || "Entertainment"}
          </span>

          <h1>{video.title}</h1>

          <div className="watch-mobile-actions">
            <button type="button" onClick={handleShare} aria-label="Share video">↗ <span>Share</span></button>
            <button
              type="button"
              className={`watch-save-button${watchLaterSaved ? " is-saved" : ""}`}
              aria-pressed={Boolean(watchLaterSaved)}
              onClick={handleToggleWatchLater}
            >
              {watchLaterSaved ? "✓" : "＋"} <span>{watchLaterSaved ? "Saved" : "Watch later"}</span>
            </button>
            <button
              type="button"
              className="watch-details-toggle"
              aria-expanded={detailsExpanded}
              aria-controls="watch-expanded-details"
              onClick={() => setDetailsExpanded((expanded) => !expanded)}
            >
              {detailsExpanded ? "Hide details" : "Show details"}
              <span className={detailsExpanded ? "is-expanded" : ""} aria-hidden="true">⌄</span>
            </button>
          </div>

          {shareMessage && <p className="watch-share-message" role="status">{shareMessage}</p>}
          {watchLaterMessage && <p className="watch-share-message" role="status">{watchLaterMessage}</p>}
          {watchLaterState.error && <p className="watch-later-inline-error" role="alert">{watchLaterState.error}</p>}

          <div id="watch-expanded-details" className="watch-expanded-information" hidden={!detailsExpanded}>
            <div className="watch-meta">
              <span>{Number(video.views || 0).toLocaleString()} views</span>
              {video.createdAt && (
                <>
                  <span>•</span>
                  <span>{new Date(video.createdAt).toLocaleDateString()}</span>
                </>
              )}
            </div>

            <div className="watch-channel">
              <div className="channel-avatar">
                {(video.uploaderName || "U").charAt(0).toUpperCase()}
              </div>
              <div className="channel-info">
                <h3>{video.uploaderName || "Unknown Creator"}</h3>
                <p>Video Creator</p>
              </div>
            </div>

            <div className="video-description">
              <h3>About this video</h3>
              <p>{video.description || "No description available for this video."}</p>
            </div>
          </div>

        </div>
      </section>

      <section className="watch-comments">
        <button
          className="comments-toggle"
          type="button"
          aria-expanded={commentsOpen}
          aria-controls="watch-comments-content"
          onClick={() => setCommentsOpen((open) => !open)}
        >
          <span>
            <strong>Comments</strong>
            <small>{commentsOpen ? "The conversation is open" : "Join the conversation"}</small>
          </span>
          <span className="comments-toggle-action">
            {commentsOpen ? "Hide comments" : "Show comments"}
            <span className={`comments-chevron${commentsOpen ? " is-open" : ""}`} aria-hidden="true">⌄</span>
          </span>
        </button>
        {!commentsOpen && (
          <button className="watch-comment-preview" type="button" onClick={() => setCommentsOpen(true)}>
            <span className="watch-comment-avatar">
              {(user?.displayName || user?.email || "V").charAt(0).toUpperCase()}
            </span>
            <span>Join the conversation...</span>
          </button>
        )}
        <div id="watch-comments-content" hidden={!commentsOpen}>
          {commentsOpen && <Comments videoId={video._id} />}
        </div>
      </section>

      {relatedVideos.length > 0 && (
        <section className="related-videos">
          <div className="related-videos-heading">
            <span>KEEP WATCHING</span>
            <h2>More to watch</h2>
          </div>
          <div className="video-grid">
            {relatedVideos.map((relatedVideo) => (
              <VideoCard key={relatedVideo._id} video={relatedVideo} />
            ))}
          </div>
        </section>
      )}
    </main>
  );
}

export default Watch;