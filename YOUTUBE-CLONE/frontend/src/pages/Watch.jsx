import { useEffect, useState } from "react";
import { useParams, Link } from "react-router-dom";
import {
  getVideo,
  getMediaUrl,
  increaseViews
} from "../services/videoService";

import Comments from "../components/Comments";
import VideoPlayer from "../components/VideoPlayer";

function Watch() {
  const { id } = useParams();

  const [video, setVideo] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;

    async function loadVideo() {
      setLoading(true);
      setError("");
      setVideo(null);

      try {
        // Fetch video details
        const data = await getVideo(id);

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

    if (id) {
      loadVideo();
    } else {
      setError("Invalid video ID");
      setLoading(false);
    }

    return () => {
      active = false;
    };
  }, [id]);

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
      </div>
    );
  }

  return (
    <main className="watch-page">
      <section className="watch-main">

        {/* VIDEO PLAYER */}
        <div className="player-container">
          <VideoPlayer
            src={getMediaUrl(video.videoUrl)}
          />
        </div>

        {/* VIDEO INFORMATION */}
        <div className="watch-details">

          <span className="watch-category">
            {video.category || "Entertainment"}
          </span>

          <h1>{video.title}</h1>

          {/* VIDEO VIEWS AND DATE */}
          <div className="watch-meta">
            <span>
              {Number(video.views || 0).toLocaleString()}
              {" "}views
            </span>

            {video.createdAt && (
              <>
                <span>•</span>

                <span>
                  {new Date(
                    video.createdAt
                  ).toLocaleDateString()}
                </span>
              </>
            )}
          </div>

          {/* CREATOR INFORMATION */}
          <div className="watch-channel">

            <div className="channel-avatar">
              {(video.uploaderName || "U")
                .charAt(0)
                .toUpperCase()}
            </div>

            <div className="channel-info">
              <h3>
                {video.uploaderName || "Unknown Creator"}
              </h3>

              <p>Video Creator</p>
            </div>

          </div>

          {/* VIDEO DESCRIPTION */}
          <div className="video-description">

            <h3>About this video</h3>

            <p>
              {video.description ||
                "No description available for this video."}
            </p>

          </div>

        </div>
      </section>

      <Comments videoId={video._id} />
    </main>
  );
}

export default Watch;