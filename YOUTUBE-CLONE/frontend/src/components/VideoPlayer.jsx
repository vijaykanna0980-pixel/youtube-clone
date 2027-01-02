import { useCallback, useEffect, useRef, useState } from "react";
import { API_ORIGIN } from "../services/apiOrigin";
import "./VideoPlayer.css";

const PLAYBACK_RATES = [0.5, 1, 1.25, 1.5, 2];
const AUTOPLAY_SECONDS = 10;

const formatTime = (time) => {
  if (!Number.isFinite(time) || time < 0) return "0:00";
  const hours = Math.floor(time / 3600);
  const minutes = Math.floor((time % 3600) / 60);
  const seconds = Math.floor(time % 60);
  return hours
    ? `${hours}:${String(minutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")}`
    : `${minutes}:${String(seconds).padStart(2, "0")}`;
};

function VideoPlayer({
  src,
  video,
  onDownload,
  isDownloading = false,
  downloadMessage = "",
  nextVideo,
  onNextVideo,
  completionThreshold = 0.9
}) {
  const initialVideoId = video?._id || src || video?.videoUrl || "";
  const initialCompletionKey = `vision-completed-${initialVideoId}`;
  const videoRef = useRef(null);
  const previewVideoRef = useRef(null);
  const playerRef = useRef(null);
  const controlsTimerRef = useRef(null);
  const autoplayTimerRef = useRef(null);
  const qualitySwitchRef = useRef(null);
  const failedQualityRef = useRef(new Set());
  const lastSavedAtRef = useRef(0);
  const [playing, setPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [buffered, setBuffered] = useState(0);
  const [volume, setVolume] = useState(1);
  const [muted, setMuted] = useState(false);
  const [speed, setSpeed] = useState(1);
  const [showControls, setShowControls] = useState(true);
  const [theater, setTheater] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [sleepTimer, setSleepTimer] = useState("off");
  const [sleepRemaining, setSleepRemaining] = useState(null);
  const [loop, setLoop] = useState(false);
  const [autoplayEnabled, setAutoplayEnabled] = useState(() => localStorage.getItem("vision-autoplay") !== "false");
  const [annotationsEnabled, setAnnotationsEnabled] = useState(false);
  const [loading, setLoading] = useState(true);
  const [playbackError, setPlaybackError] = useState("");
  const [completed, setCompleted] = useState(() => localStorage.getItem(initialCompletionKey) === "true");
  const completedRef = useRef(completed);
  const [captionsAvailable, setCaptionsAvailable] = useState(false);
  const [captionsEnabled, setCaptionsEnabled] = useState(false);
  const [preview, setPreview] = useState(null);
  const [autoplayCountdown, setAutoplayCountdown] = useState(null);
  const annotations = Array.isArray(video?.annotations) ? video.annotations : [];
  const activeAnnotation = annotationsEnabled
    ? annotations.find((annotation) => currentTime >= Number(annotation.start) && currentTime <= Number(annotation.end))
    : null;

  const baseUrl = src || video?.videoUrl || "";
  const rawQualityOptions = Array.isArray(video?.qualityOptions)
    ? video.qualityOptions.filter((option) => option?.videoUrl && option?.label)
    : [];
  const qualityOptions = rawQualityOptions.length
    ? rawQualityOptions
    : baseUrl ? [{ label: "Original", videoUrl: baseUrl }] : [];
  const [selectedQuality, setSelectedQuality] = useState(qualityOptions[0]?.label || "");
  const selectedSource = qualityOptions.find((option) => option.label === selectedQuality) || qualityOptions[0];
  const activeQuality = selectedSource?.label || "";
  const videoUrl = selectedSource?.videoUrl || baseUrl;
  const videoId = video?._id || baseUrl;
  const progressKey = `vision-progress-${videoId}`;
  const completionKey = `vision-completed-${videoId}`;

  const setVideoSourceUrl = (url) => url.startsWith("http") ? url : `${API_ORIGIN}${url}`;
  const resolvedVideoUrl = videoUrl ? setVideoSourceUrl(videoUrl) : "";

  const saveProgress = useCallback((player) => {
    if (!player || !videoId || completedRef.current || !Number.isFinite(player.currentTime)) return;
    localStorage.setItem(progressKey, String(player.currentTime));
    lastSavedAtRef.current = player.currentTime;
  }, [progressKey, videoId]);

  const togglePlay = useCallback(() => {
    const player = videoRef.current;
    if (!player) return;
    if (player.paused) {
      player.play().catch((error) => console.error("Playback error:", error));
    } else {
      player.pause();
    }
  }, []);

  const seek = useCallback((value) => {
    const player = videoRef.current;
    if (!player) return;
    const target = Math.max(0, Math.min(Number(value), duration || 0));
    player.currentTime = target;
    setCurrentTime(target);
    saveProgress(player);
  }, [duration, saveProgress]);

  const changeVolume = (value) => {
    const player = videoRef.current;
    if (!player) return;
    const nextVolume = Number(value);
    player.volume = nextVolume;
    player.muted = nextVolume === 0;
    setVolume(nextVolume);
    setMuted(nextVolume === 0);
  };

  const toggleMute = useCallback(() => {
    const player = videoRef.current;
    if (!player) return;
    player.muted = !player.muted;
    setMuted(player.muted);
  }, []);

  const toggleFullscreen = useCallback(async () => {
    try {
      if (!document.fullscreenElement) await playerRef.current?.requestFullscreen?.();
      else await document.exitFullscreen?.();
    } catch (error) {
      console.error("Fullscreen error:", error);
    }
  }, []);

  const toggleTheater = useCallback(() => setTheater((value) => !value), []);

  const togglePictureInPicture = useCallback(async () => {
    const player = videoRef.current;
    if (!player) return;
    try {
      if (document.pictureInPictureElement) await document.exitPictureInPicture();
      else if (document.pictureInPictureEnabled) await player.requestPictureInPicture();
    } catch (error) {
      console.error("Picture-in-Picture error:", error);
    }
  }, []);

  const toggleCaptions = useCallback(() => {
    const player = videoRef.current;
    if (!player?.textTracks) return;
    const enable = !captionsEnabled;
    Array.from(player.textTracks).forEach((track) => {
      track.mode = enable && ["captions", "subtitles"].includes(track.kind) ? "showing" : "disabled";
    });
    setCaptionsEnabled(enable);
  }, [captionsEnabled]);

  const changeQuality = (value) => {
    const player = videoRef.current;
    failedQualityRef.current.clear();
    setPlaybackError("");
    if (player) {
      qualitySwitchRef.current = { currentTime: player.currentTime, resume: !player.paused };
      saveProgress(player);
    }
    setSelectedQuality(value);
  };

  useEffect(() => {
    failedQualityRef.current.clear();
    setPlaybackError("");
  }, [videoId]);

  const showPlayerControls = useCallback(() => {
    setShowControls(true);
    clearTimeout(controlsTimerRef.current);
    if (!videoRef.current?.paused) {
      controlsTimerRef.current = setTimeout(() => setShowControls(false), 2500);
    }
  }, []);

  const handleEnded = useCallback(() => {
    setPlaying(false);
    setCompleted(true);
    completedRef.current = true;
    localStorage.setItem(completionKey, "true");
    localStorage.removeItem(progressKey);
    if (sleepTimer === "end" || !autoplayEnabled || !nextVideo || !onNextVideo) return;
    setAutoplayCountdown(AUTOPLAY_SECONDS);
    let remaining = AUTOPLAY_SECONDS;
    autoplayTimerRef.current = setInterval(() => {
      remaining -= 1;
      setAutoplayCountdown(remaining);
      if (remaining <= 0) {
        clearInterval(autoplayTimerRef.current);
        onNextVideo();
      }
    }, 1000);
  }, [autoplayEnabled, completionKey, nextVideo, onNextVideo, progressKey, sleepTimer]);

  const cancelAutoplay = () => {
    clearInterval(autoplayTimerRef.current);
    setAutoplayCountdown(null);
  };

  useEffect(() => {
    const player = videoRef.current;
    if (!player || !resolvedVideoUrl) return undefined;
    const savedTime = Number(localStorage.getItem(progressKey) || 0);

    const handleLoaded = () => {
      setDuration(Number.isFinite(player.duration) ? player.duration : 0);
      setLoading(false);
      setPlaybackError("");
      const tracks = Array.from(player.textTracks || []);
      setCaptionsAvailable(tracks.some((track) => ["captions", "subtitles"].includes(track.kind)));
      const qualitySwitch = qualitySwitchRef.current;
      if (qualitySwitch) {
        qualitySwitchRef.current = null;
        if (qualitySwitch.currentTime < player.duration - 1) player.currentTime = qualitySwitch.currentTime;
        if (qualitySwitch.resume) player.play().catch((error) => console.error("Playback resume error:", error));
      } else if (savedTime > 0 && savedTime < player.duration - 5) {
        player.currentTime = savedTime;
      }
    };
    const handleTimeUpdate = () => {
      setCurrentTime(player.currentTime);
      const range = player.buffered.length ? player.buffered.end(player.buffered.length - 1) : 0;
      setBuffered(player.duration ? range / player.duration : 0);
      if (Math.abs(player.currentTime - lastSavedAtRef.current) >= 5) saveProgress(player);
      if (player.duration > 0 && player.currentTime / player.duration >= completionThreshold && !completedRef.current) {
        completedRef.current = true;
        setCompleted(true);
        localStorage.setItem(completionKey, "true");
        localStorage.removeItem(progressKey);
      }
    };
    const handlePlay = () => {
      setPlaying(true);
      showPlayerControls();
      window.dispatchEvent(new CustomEvent("vision-player-playing", { detail: player }));
    };
    const handlePause = () => {
      setPlaying(false);
      setShowControls(true);
      clearTimeout(controlsTimerRef.current);
      saveProgress(player);
    };
    const handleWaiting = () => setLoading(true);
    const handleCanPlay = () => setLoading(false);
    const handleProgress = () => {
      const range = player.buffered.length ? player.buffered.end(player.buffered.length - 1) : 0;
      setBuffered(player.duration ? range / player.duration : 0);
    };
    const pauseOtherPlayers = (event) => {
      if (event.detail !== player) player.pause();
    };

    window.addEventListener("vision-player-playing", pauseOtherPlayers);
    player.addEventListener("loadedmetadata", handleLoaded);
    player.addEventListener("timeupdate", handleTimeUpdate);
    player.addEventListener("progress", handleProgress);
    player.addEventListener("play", handlePlay);
    player.addEventListener("pause", handlePause);
    player.addEventListener("waiting", handleWaiting);
    player.addEventListener("canplay", handleCanPlay);
    player.addEventListener("ended", handleEnded);
    if (player.readyState >= 1) handleLoaded();

    return () => {
      saveProgress(player);
      window.removeEventListener("vision-player-playing", pauseOtherPlayers);
      player.removeEventListener("loadedmetadata", handleLoaded);
      player.removeEventListener("timeupdate", handleTimeUpdate);
      player.removeEventListener("progress", handleProgress);
      player.removeEventListener("play", handlePlay);
      player.removeEventListener("pause", handlePause);
      player.removeEventListener("waiting", handleWaiting);
      player.removeEventListener("canplay", handleCanPlay);
      player.removeEventListener("ended", handleEnded);
      clearTimeout(controlsTimerRef.current);
      clearInterval(autoplayTimerRef.current);
    };
  }, [completionKey, progressKey, resolvedVideoUrl, saveProgress, handleEnded, completionThreshold, showPlayerControls]);

  useEffect(() => {
    const player = videoRef.current;
    if (!player) return;
    player.playbackRate = speed;
  }, [speed]);

  useEffect(() => {
    const player = videoRef.current;
    if (player) player.loop = loop;
  }, [loop]);

  useEffect(() => {
    localStorage.setItem("vision-autoplay", String(autoplayEnabled));
  }, [autoplayEnabled]);

  useEffect(() => {
    if (sleepTimer === "off" || sleepTimer === "end") {
      setSleepRemaining(null);
      return undefined;
    }

    const deadline = Date.now() + Number(sleepTimer) * 60 * 1000;
    const updateRemaining = () => {
      const remaining = Math.max(0, Math.ceil((deadline - Date.now()) / 1000));
      setSleepRemaining(remaining);
      if (remaining === 0) {
        videoRef.current?.pause();
        setSleepTimer("off");
      }
    };

    updateRemaining();
    const timerId = setInterval(updateRemaining, 1000);
    return () => clearInterval(timerId);
  }, [sleepTimer]);

  useEffect(() => {
    const handleKeyboard = (event) => {
      if (event.key === "Escape") {
        setSettingsOpen(false);
        return;
      }
      if (["INPUT", "TEXTAREA", "SELECT", "BUTTON"].includes(event.target.tagName) || event.target.isContentEditable) return;
      const player = videoRef.current;
      if (!player) return;
      const key = event.key.toLowerCase();
      if (event.code === "Space" || key === "k") {
        event.preventDefault();
        togglePlay();
      } else if (key === "arrowright" || key === "arrowleft") {
        event.preventDefault();
        const interval = event.shiftKey ? 30 : 10;
        seek(player.currentTime + (key === "arrowright" ? interval : -interval));
      } else if (key === "arrowup" || key === "arrowdown") {
        event.preventDefault();
        changeVolume(Math.max(0, Math.min(1, player.volume + (key === "arrowup" ? 0.05 : -0.05))));
      } else if (key === "m") toggleMute();
      else if (key === "f") toggleFullscreen();
      else if (key === "t") toggleTheater();
      else if (key === "p") togglePictureInPicture();
      else if (key === "c" && captionsAvailable) toggleCaptions();
      else if (key === "n" && nextVideo && onNextVideo) onNextVideo();
      else if (key === ">" || key === ".") {
        const index = PLAYBACK_RATES.indexOf(speed);
        setSpeed(PLAYBACK_RATES[Math.min(index + 1, PLAYBACK_RATES.length - 1)]);
      } else if (key === "<" || key === ",") {
        const index = PLAYBACK_RATES.indexOf(speed);
        setSpeed(PLAYBACK_RATES[Math.max(index - 1, 0)]);
      }
    };
    window.addEventListener("keydown", handleKeyboard);
    return () => window.removeEventListener("keydown", handleKeyboard);
  }, [captionsAvailable, nextVideo, onNextVideo, seek, speed, toggleCaptions, toggleFullscreen, toggleMute, togglePictureInPicture, togglePlay, toggleTheater]);

  const showTimelinePreview = (event) => {
    const timeline = event.currentTarget;
    const rect = timeline.getBoundingClientRect();
    const ratio = Math.max(0, Math.min(1, (event.clientX - rect.left) / rect.width));
    const time = ratio * duration;
    setPreview({ x: ratio * 100, time, image: null });
    const previewVideo = previewVideoRef.current;
    if (previewVideo && Math.abs(previewVideo.currentTime - time) > 0.5 && previewVideo.readyState >= 2) {
      previewVideo.currentTime = time;
    }
  };

  if (!resolvedVideoUrl) return <div className="player-error">Video source is unavailable.</div>;

  return (
    <div
      ref={playerRef}
      className={`custom-player ${theater ? "theater" : ""}`}
      onMouseMove={showPlayerControls}
      onTouchStart={showPlayerControls}
      onMouseLeave={() => playing && setShowControls(false)}
    >
      <video
        ref={videoRef}
        crossOrigin="anonymous"
        src={resolvedVideoUrl}
        onClick={togglePlay}
        onDoubleClick={toggleFullscreen}
        onLoadStart={() => setLoading(true)}
        onError={(event) => {
          const player = event.currentTarget;
          const currentSource = qualityOptions.find((option) => option.label === selectedQuality);
          const currentHeight = Number(currentSource?.height) || Number.POSITIVE_INFINITY;
          const fallback = qualityOptions
            .filter((option) =>
              option.label !== selectedQuality &&
              Number(option.height) < currentHeight &&
              !failedQualityRef.current.has(option.label)
            )
            .sort((left, right) => Number(right.height) - Number(left.height))[0];

          setLoading(false);
          failedQualityRef.current.add(selectedQuality);
          if (fallback) {
            qualitySwitchRef.current = {
              currentTime: Number.isFinite(player.currentTime) ? player.currentTime : 0,
              resume: playing
            };
            setPlaybackError(`This source could not play. Trying ${fallback.label}.`);
            setLoading(true);
            setSelectedQuality(fallback.label);
            return;
          }

          const errorCode = player.error?.code;
          setPlaybackError(errorCode === 3 || errorCode === 4
            ? "This video format could not be decoded. Try another available quality or ask the uploader to re-encode the video."
            : "The video could not be loaded. Check your connection and try another available quality.");
        }}
        preload="metadata"
        playsInline
      >
        {(video?.captions || video?.subtitles || []).map((track, index) => (
          <track key={`${track.src}-${index}`} kind={track.kind || "subtitles"} src={track.src} srcLang={track.srclang || "en"} label={track.label || "English"} />
        ))}
      </video>
      <video
        ref={previewVideoRef}
        className="timeline-preview-source"
        crossOrigin="anonymous"
        src={resolvedVideoUrl}
        preload="metadata"
        muted
        playsInline
        onLoadedData={(event) => {
          if (preview) event.currentTarget.currentTime = preview.time;
        }}
        onSeeked={(event) => {
          const canvas = document.createElement("canvas");
          const source = event.currentTarget;
          canvas.width = source.videoWidth;
          canvas.height = source.videoHeight;
          try {
            canvas.getContext("2d").drawImage(source, 0, 0, canvas.width, canvas.height);
            setPreview((current) => current ? { ...current, image: canvas.toDataURL("image/jpeg", 0.7) } : current);
          } catch (error) {
            console.error("Unable to create timeline preview:", error);
          }
        }}
      />
      {loading && <div className="player-loading" role="status" aria-label="Loading or buffering video"><span /></div>}
      {playbackError && <p className="player-error" role="alert">{playbackError}</p>}
      {completed && <div className="completed-label">✓ Video completed</div>}
      {!playing && <button className="center-play-button" onClick={togglePlay} aria-label="Play video">▶</button>}
      {autoplayCountdown !== null && nextVideo && (
        <div className="autoplay-card" role="status">
          <span>Up next in {autoplayCountdown}s</span>
          <strong>{nextVideo.title}</strong>
          <div><button type="button" onClick={onNextVideo}>Play now</button><button type="button" onClick={cancelAutoplay}>Cancel</button></div>
        </div>
      )}
      {activeAnnotation && (
        <aside className="player-annotation" role="status">
          {activeAnnotation.title && <strong>{activeAnnotation.title}</strong>}
          <span>{activeAnnotation.text || activeAnnotation.body}</span>
        </aside>
      )}
      <div className={`player-controls ${showControls ? "visible" : "hidden"}`}>
        <div className="timeline-wrap" onMouseMove={showTimelinePreview} onMouseLeave={() => setPreview(null)}>
          {preview && (
            <div className="timeline-preview" style={{ left: `${preview.x}%` }}>
              {preview.image && <img src={preview.image} alt="" />}
              <span>{formatTime(preview.time)}</span>
            </div>
          )}
          <div className="timeline-track" aria-hidden="true">
            <span className="timeline-buffered" style={{ width: `${buffered * 100}%` }} />
            <span className="timeline-played" style={{ width: `${duration ? currentTime / duration * 100 : 0}%` }} />
          </div>
          <input className="progress-bar" type="range" min="0" max={duration || 0} step="0.1" value={Math.min(currentTime, duration || 0)} onChange={(event) => seek(event.target.value)} aria-label="Video progress" />
        </div>
        <div className="control-row">
          <div className="control-left">
            <button type="button" onClick={togglePlay} aria-label={playing ? "Pause" : "Play"}>{playing ? "❚❚" : "▶"}</button>
            <button type="button" onClick={() => seek(currentTime - 10)} aria-label="Back 10 seconds">↶10</button>
            <button type="button" onClick={() => seek(currentTime + 10)} aria-label="Forward 10 seconds">↷10</button>
            <button className="download-control" type="button" onClick={() => onDownload?.(activeQuality)} disabled={isDownloading} aria-label={isDownloading ? "Preparing video download" : "Download video"} title={downloadMessage || "Download video"}>{isDownloading ? "…" : "↓ Download"}</button>
            <button type="button" onClick={toggleMute} aria-label={muted ? "Unmute" : "Mute"}>{muted ? "🔇" : "🔊"}</button>
            <input className="volume-slider" type="range" min="0" max="1" step="0.05" value={muted ? 0 : volume} onChange={(event) => changeVolume(event.target.value)} aria-label="Volume" />
            <span className="time-display">{formatTime(currentTime)} / {formatTime(duration)} <span className="remaining-time">(-{formatTime(duration - currentTime)})</span></span>
          </div>
          <div className="control-right">
            {captionsAvailable && <button type="button" className={captionsEnabled ? "active-control" : ""} onClick={toggleCaptions} aria-label="Toggle captions">CC</button>}
            <button type="button" onClick={togglePictureInPicture} aria-label="Picture in Picture">PiP</button>
            <button type="button" onClick={toggleTheater} aria-label={theater ? "Exit theater mode" : "Theater mode"}>{theater ? "Exit Theater" : "Theater"}</button>
            <button type="button" className={settingsOpen ? "active-control" : ""} onClick={() => setSettingsOpen((open) => !open)} aria-label="Player settings" aria-expanded={settingsOpen}>⚙</button>
            <button type="button" onClick={toggleFullscreen} aria-label="Toggle fullscreen">⛶</button>
          </div>
        </div>
        {downloadMessage && <p className="player-download-message" role="status">{downloadMessage}</p>}
      </div>
      {settingsOpen && (
        <section className="player-settings-panel" aria-label="Video settings">
          <div className="player-settings-heading">
            <span>Playback settings</span>
            <button type="button" onClick={() => setSettingsOpen(false)} aria-label="Close player settings">×</button>
          </div>
          <label className="player-settings-row">
            <span>
              Annotations
              {!annotations.length && <small className="player-setting-note">Not available</small>}
            </span>
            <input
              type="checkbox"
              checked={annotationsEnabled}
              disabled={!annotations.length}
              onChange={(event) => setAnnotationsEnabled(event.target.checked)}
              aria-label="Show annotations"
            />
          </label>
          <label className="player-settings-row">
            <span>Sleep timer</span>
            <select value={sleepTimer} onChange={(event) => setSleepTimer(event.target.value)} aria-label="Sleep timer">
              <option value="off">Off</option>
              <option value="15">15 minutes</option>
              <option value="30">30 minutes</option>
              <option value="60">60 minutes</option>
              <option value="end">At end of video</option>
            </select>
          </label>
          {sleepRemaining !== null && (
            <div className="player-sleep-status" role="status">
              Pausing in {formatTime(sleepRemaining)}
            </div>
          )}
          <label className="player-settings-row">
            <span>Playback speed</span>
            <select value={speed} onChange={(event) => setSpeed(Number(event.target.value))} aria-label="Playback speed">
              {PLAYBACK_RATES.map((rate) => <option key={rate} value={rate}>{rate === 1 ? "Normal" : `${rate}×`}</option>)}
            </select>
          </label>
          <label className="player-settings-row">
            <span>Quality</span>
            <select value={activeQuality} onChange={(event) => changeQuality(event.target.value)} aria-label="Video quality" disabled={qualityOptions.length < 2}>
              {qualityOptions.map((option) => <option key={option.label} value={option.label}>{option.label}</option>)}
            </select>
          </label>
          <label className="player-settings-row">
            <span>Loop video</span>
            <input type="checkbox" checked={loop} onChange={(event) => setLoop(event.target.checked)} aria-label="Loop video" />
          </label>
          <label className="player-settings-row">
            <span>Autoplay next</span>
            <input type="checkbox" checked={autoplayEnabled} onChange={(event) => setAutoplayEnabled(event.target.checked)} aria-label="Autoplay next video" />
          </label>
        </section>
      )}
      <p className="player-shortcuts">Space play/pause · ←/→ seek 10s · Shift+←/→ seek 30s · ↑/↓ volume · M mute · F fullscreen · T theater · C captions · P PiP · N next</p>
    </div>
  );
}

export default VideoPlayer;
