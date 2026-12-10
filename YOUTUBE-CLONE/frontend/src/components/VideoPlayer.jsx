
import { useEffect, useRef, useState } from "react";
import "./VideoPlayer.css";

function VideoPlayer({ src, video }) {
  const videoRef = useRef(null);
  const playerRef = useRef(null);
  const timerRef = useRef(null);

  const [playing, setPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [volume, setVolume] = useState(1);
  const [muted, setMuted] = useState(false);
  const [speed, setSpeed] = useState(1);
  const [showControls, setShowControls] = useState(true);
  const [theater, setTheater] = useState(false);
  const [completed, setCompleted] = useState(false);

  // Support both <VideoPlayer src={...} />
  // and <VideoPlayer video={...} />
  const videoUrl =
    src ||
    (video?.videoUrl
      ? video.videoUrl.startsWith("http")
        ? video.videoUrl
        : `http://localhost:5000${video.videoUrl}`
      : "");

  const videoId = video?._id || videoUrl;
  const progressKey = `vision-progress-${videoId}`;

  // Format time
  const formatTime = (time) => {
    if (!Number.isFinite(time)) return "0:00";

    const minutes = Math.floor(time / 60);
    const seconds = Math.floor(time % 60);

    return `${minutes}:${String(seconds).padStart(2, "0")}`;
  };

  // Play and pause
  const togglePlay = () => {
    const player = videoRef.current;
    if (!player) return;

    if (player.paused) {
      player.play().catch((error) => {
        console.error("Playback error:", error);
      });
    } else {
      player.pause();
    }
  };

  // Seek video
  const seek = (value) => {
    const player = videoRef.current;
    if (!player) return;

    player.currentTime = Number(value);
    setCurrentTime(Number(value));
  };

  // Volume
  const changeVolume = (value) => {
    const player = videoRef.current;
    if (!player) return;

    const newVolume = Number(value);

    player.volume = newVolume;
    player.muted = newVolume === 0;

    setVolume(newVolume);
    setMuted(newVolume === 0);
  };

  // Mute
  const toggleMute = () => {
    const player = videoRef.current;
    if (!player) return;

    player.muted = !player.muted;
    setMuted(player.muted);
  };

  // Playback speed
  const changeSpeed = (value) => {
    const player = videoRef.current;
    if (!player) return;

    const newSpeed = Number(value);

    player.playbackRate = newSpeed;
    setSpeed(newSpeed);
  };

  // Fullscreen
  const toggleFullscreen = async () => {
    try {
      if (!document.fullscreenElement) {
        await playerRef.current?.requestFullscreen?.();
      } else {
        await document.exitFullscreen?.();
      }
    } catch (error) {
      console.error("Fullscreen error:", error);
    }
  };

  // Theater mode
  const toggleTheater = () => {
    setTheater((previous) => !previous);
  };

  // Picture in Picture
  const togglePictureInPicture = async () => {
    const player = videoRef.current;
    if (!player) return;

    try {
      if (document.pictureInPictureElement) {
        await document.exitPictureInPicture();
      } else if (document.pictureInPictureEnabled) {
        await player.requestPictureInPicture();
      }
    } catch (error) {
      console.error("PiP error:", error);
    }
  };

  // Show controls
  const showPlayerControls = () => {
    setShowControls(true);

    clearTimeout(timerRef.current);

    if (playing) {
      timerRef.current = setTimeout(() => {
        setShowControls(false);
      }, 2500);
    }
  };

  // Video events and watch progress
  useEffect(() => {
    const player = videoRef.current;
    if (!player || !videoUrl) return;

    const savedTime = Number(
      localStorage.getItem(progressKey) || 0
    );

    const handleLoaded = () => {
      setDuration(
        Number.isFinite(player.duration) ? player.duration : 0
      );

      if (
        savedTime > 0 &&
        savedTime < player.duration - 5
      ) {
        player.currentTime = savedTime;
      }
    };

    const handleTimeUpdate = () => {
      setCurrentTime(player.currentTime);

      if (Math.floor(player.currentTime) % 5 === 0) {
        localStorage.setItem(
          progressKey,
          String(player.currentTime)
        );
      }

      if (
        player.duration > 0 &&
        player.currentTime / player.duration >= 0.9
      ) {
        setCompleted(true);
      }
    };

    const handlePlay = () => {
      setPlaying(true);

      window.dispatchEvent(
        new CustomEvent("vision-player-playing", {
          detail: player
        })
      );
    };

    const handlePause = () => {
      setPlaying(false);

      localStorage.setItem(
        progressKey,
        String(player.currentTime)
      );
    };

    const handleEnded = () => {
      setPlaying(false);
      setCompleted(true);
      localStorage.removeItem(progressKey);
    };

    const pauseOtherPlayers = (event) => {
      if (event.detail !== player) {
        player.pause();
      }
    };

    window.addEventListener(
      "vision-player-playing",
      pauseOtherPlayers
    );

    player.addEventListener("loadedmetadata", handleLoaded);
    player.addEventListener("timeupdate", handleTimeUpdate);
    player.addEventListener("play", handlePlay);
    player.addEventListener("pause", handlePause);
    player.addEventListener("ended", handleEnded);

    return () => {
      window.removeEventListener(
        "vision-player-playing",
        pauseOtherPlayers
      );

      player.removeEventListener("loadedmetadata", handleLoaded);
      player.removeEventListener("timeupdate", handleTimeUpdate);
      player.removeEventListener("play", handlePlay);
      player.removeEventListener("pause", handlePause);
      player.removeEventListener("ended", handleEnded);

      clearTimeout(timerRef.current);
    };
  }, [progressKey, videoUrl]);

  // Keyboard shortcuts
  useEffect(() => {
    const handleKeyboard = (event) => {
      if (
        ["INPUT", "TEXTAREA", "SELECT"].includes(
          event.target.tagName
        ) ||
        event.target.isContentEditable
      ) {
        return;
      }

      const player = videoRef.current;
      if (!player) return;

      const key = event.key.toLowerCase();

      if (event.code === "Space" || key === "k") {
        event.preventDefault();
        togglePlay();
      }

      if (key === "arrowright") {
        player.currentTime = Math.min(
          player.currentTime + 5,
          player.duration || 0
        );
      }

      if (key === "arrowleft") {
        player.currentTime = Math.max(
          player.currentTime - 5,
          0
        );
      }

      if (key === "m") toggleMute();
      if (key === "f") toggleFullscreen();
      if (key === "t") toggleTheater();
    };

    window.addEventListener("keydown", handleKeyboard);

    return () => {
      window.removeEventListener("keydown", handleKeyboard);
    };
  });

  // Video unavailable
  if (!videoUrl) {
    return (
      <div className="player-error">
        Video source is unavailable.
      </div>
    );
  }

  return (
    <div
      ref={playerRef}
      className={`custom-player ${theater ? "theater" : ""}`}
      onMouseMove={showPlayerControls}
      onMouseLeave={() => {
        if (playing) setShowControls(false);
      }}
    >
      <video
        ref={videoRef}
        src={videoUrl}
        onClick={togglePlay}
        onDoubleClick={toggleFullscreen}
        preload="metadata"
        playsInline
      />

      {completed && (
        <div className="completed-label">
          ✓ Video completed
        </div>
      )}

      {!playing && (
        <button
          className="center-play-button"
          onClick={togglePlay}
          aria-label="Play video"
        >
          ▶
        </button>
      )}

      <div
        className={`player-controls ${
          showControls ? "visible" : "hidden"
        }`}
      >
        <input
          className="progress-bar"
          type="range"
          min="0"
          max={duration || 0}
          step="0.1"
          value={Math.min(currentTime, duration || 0)}
          onChange={(event) => seek(event.target.value)}
          aria-label="Video progress"
        />

        <div className="control-row">

          <div className="control-left">

            <button onClick={togglePlay}>
              {playing ? "❚❚" : "▶"}
            </button>

            <button onClick={toggleMute}>
              {muted ? "🔇" : "🔊"}
            </button>

            <input
              className="volume-slider"
              type="range"
              min="0"
              max="1"
              step="0.05"
              value={muted ? 0 : volume}
              onChange={(event) =>
                changeVolume(event.target.value)
              }
              aria-label="Volume"
            />

            <span>
              {formatTime(currentTime)} / {formatTime(duration)}
            </span>

          </div>

          <div className="control-right">

            <select
              value={speed}
              onChange={(event) =>
                changeSpeed(event.target.value)
              }
              aria-label="Playback speed"
            >
              <option value="0.5">0.5x</option>
              <option value="0.75">0.75x</option>
              <option value="1">Normal</option>
              <option value="1.25">1.25x</option>
              <option value="1.5">1.5x</option>
              <option value="1.75">1.75x</option>
              <option value="2">2x</option>
            </select>

            <button onClick={togglePictureInPicture}>
              PiP
            </button>

            <button onClick={toggleTheater}>
              {theater ? "Exit Theater" : "Theater"}
            </button>

            <button onClick={toggleFullscreen}>
              ⛶
            </button>

          </div>

        </div>
      </div>
    </div>
  );
}

export default VideoPlayer;