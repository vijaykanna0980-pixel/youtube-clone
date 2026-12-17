import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { useAuth } from "../context/AuthContext";
import { generateAudio, getAudioOptions } from "../services/audioService";
import "./AudioStudio.css";

const modes = [
    { id: "music", label: "Music", icon: "♫", description: "Build a soundtrack from a mood or scene." },
    { id: "sfx", label: "Sound effects", icon: "〰", description: "Create a one-shot effect or seamless loop." },
    { id: "voice", label: "Voice", icon: "◉", description: "Turn a script into expressive narration." }
];

const emptyDrafts = { music: "", sfx: "", voice: "" };

function AudioStudio() {
    const { user } = useAuth();
    const [activeMode, setActiveMode] = useState("music");
    const [optionsState, setOptionsState] = useState({ userId: "", data: null, error: "" });
    const [selectedModels, setSelectedModels] = useState({});
    const [voiceId, setVoiceId] = useState("");
    const [drafts, setDrafts] = useState(emptyDrafts);
    const [duration, setDuration] = useState("30");
    const [instrumental, setInstrumental] = useState(true);
    const [loop, setLoop] = useState(false);
    const [audioUrl, setAudioUrl] = useState("");
    const [resultMode, setResultMode] = useState("");
    const [downloadFilename, setDownloadFilename] = useState("");
    const [generating, setGenerating] = useState(false);
    const [error, setError] = useState("");
    const [message, setMessage] = useState("");
    const options = optionsState.userId === user?.uid ? optionsState.data : null;
    const optionsError = optionsState.userId === user?.uid ? optionsState.error : "";
    const loadingOptions = Boolean(user) && optionsState.userId !== user.uid;

    useEffect(() => {
        let active = true;
        if (!user) return () => {
            active = false;
        };
        getAudioOptions(user)
            .then((result) => {
                if (!active) return;
                setOptionsState({ userId: user.uid, data: result, error: "" });
                setVoiceId((current) => current || result.voices?.[0]?.id || "");
            })
            .catch((optionsError) => {
                if (active) {
                    setOptionsState({
                        userId: user.uid,
                        data: null,
                        error: optionsError.message || "Unable to load audio models."
                    });
                }
            })

        return () => {
            active = false;
        };
    }, [user]);

    useEffect(() => {
        if (!audioUrl) return undefined;
        return () => URL.revokeObjectURL(audioUrl);
    }, [audioUrl]);

    const modelOptions = options?.models?.[activeMode] || [];
    const selectedModel = modelOptions.find((model) => model.id === selectedModels[activeMode]) || modelOptions[0];
    const currentMode = modes.find((mode) => mode.id === activeMode);
    const isVoice = activeMode === "voice";
    const prompt = drafts[activeMode];
    const promptLimit = isVoice ? 3000 : 500;
    const durationChoices = activeMode === "music" ? ["15", "30", "60"] : ["3", "5", "10", "15"];

    const promptPlaceholder = useMemo(() => {
        if (activeMode === "music") return "A dreamy lo-fi beat for a rainy late-night city drive...";
        if (activeMode === "sfx") return "A tiny robot powering up with a soft electric shimmer...";
        return "Welcome back. Today, we are exploring the places that make a city feel alive.";
    }, [activeMode]);

    const updatePrompt = (value) => {
        setDrafts((current) => ({ ...current, [activeMode]: value }));
    };

    const selectMode = (mode) => {
        setActiveMode(mode);
        setError("");
        setMessage("");
        setDuration(mode === "music" ? "30" : "5");
    };

    const handleGenerate = async (event) => {
        event.preventDefault();
        if (!user || !selectedModel) return;

        setGenerating(true);
        setError("");
        setMessage("");
        setAudioUrl("");

        const request = {
            type: activeMode,
            modelId: selectedModel.id,
            ...(isVoice
                ? { text: prompt, voiceId }
                : {
                    prompt,
                    durationSeconds: Number(duration),
                    ...(activeMode === "music" ? { instrumental } : { loop })
                })
        };

        try {
            const audio = await generateAudio(user, request);
            setAudioUrl(URL.createObjectURL(audio));
            setResultMode(activeMode);
            setDownloadFilename(`playtime-${activeMode}-${new Date().toISOString().replace(/[:.]/g, "-")}.mp3`);
            setMessage("Your audio is ready. Preview it here or download the file.");
        } catch (generationError) {
            setError(generationError.message || "Unable to generate audio.");
        } finally {
            setGenerating(false);
        }
    };

    return (
        <main className="studio-page">
            <section className="studio-hero">
                <div className="studio-hero-copy">
                    <span className="studio-eyebrow"><span className="studio-live-dot" /> VYDELLE CREATIVE LAB</span>
                    <h1>Give your ideas<br /><span>a sound.</span></h1>
                    <p>Compose music, shape sound effects, and create narration with a model that fits your moment.</p>
                    <div className="studio-hero-tags">
                        <span>3 creative modes</span>
                        <span>Multiple models</span>
                        <span>Instant preview</span>
                    </div>
                </div>
                <div className="studio-visual" aria-hidden="true">
                    <div className="studio-orbit studio-orbit-one" />
                    <div className="studio-orbit studio-orbit-two" />
                    <div className="studio-visual-disc"><span>♫</span></div>
                    <div className="studio-waveform">
                        {Array.from({ length: 25 }, (_, index) => (
                            <i
                                key={index}
                                style={{
                                    "--bar-index": index,
                                    height: `${12 + [0, 2, 4, 6, 3, 7, 5][index % 7] * 7}px`
                                }}
                            />
                        ))}
                    </div>
                </div>
            </section>

            <section className="studio-workspace" aria-labelledby="studio-workspace-title">
                <div className="studio-section-heading">
                    <div>
                        <span className="studio-eyebrow">YOUR SOUND WORKSPACE</span>
                        <h2 id="studio-workspace-title">What are we making?</h2>
                    </div>
                    <span className="studio-step-label">01 <i /> 02 <i /> 03</span>
                </div>

                <div className="studio-mode-grid" role="tablist" aria-label="Audio type">
                    {modes.map((mode) => (
                        <button
                            aria-controls="studio-editor-panel"
                            aria-selected={activeMode === mode.id}
                            className={`studio-mode-card${activeMode === mode.id ? " is-active" : ""}`}
                            key={mode.id}
                            onClick={() => selectMode(mode.id)}
                            role="tab"
                            type="button"
                        >
                            <span className="studio-mode-icon" aria-hidden="true">{mode.icon}</span>
                            <span className="studio-mode-title">{mode.label}</span>
                            <span className="studio-mode-description">{mode.description}</span>
                            <span className="studio-mode-arrow" aria-hidden="true">↗</span>
                        </button>
                    ))}
                </div>

                <div className="studio-editor" id="studio-editor-panel" role="tabpanel">
                    <div className="studio-editor-heading">
                        <div>
                            <span className="studio-eyebrow">02 · SHAPE THE SOUND</span>
                            <h2>{currentMode?.label} studio</h2>
                        </div>
                        <span className="studio-powered-by">POWERED BY ELEVENLABS</span>
                    </div>

                    {!user ? (
                        <div className="studio-login-prompt">
                            <p>Sign in to use the AI Sound Studio.</p>
                            <Link className="studio-primary-button" to="/login">Sign in to create <span>→</span></Link>
                        </div>
                    ) : (
                        <form className="studio-form" onSubmit={handleGenerate}>
                            <div className="studio-fields-row">
                                <label className="studio-field">
                                    <span>AI model</span>
                                    <select
                                        disabled={loadingOptions || modelOptions.length === 0}
                                        onChange={(event) => setSelectedModels((current) => ({
                                            ...current,
                                            [activeMode]: event.target.value
                                        }))}
                                        value={selectedModel?.id || ""}
                                    >
                                        {modelOptions.length === 0 && <option value="">Models unavailable</option>}
                                        {modelOptions.map((model) => <option key={model.id} value={model.id}>{model.name}</option>)}
                                    </select>
                                </label>

                                {isVoice ? (
                                    <label className="studio-field">
                                        <span>Voice</span>
                                        <select
                                            disabled={loadingOptions || !options?.voices?.length}
                                            onChange={(event) => setVoiceId(event.target.value)}
                                            value={voiceId}
                                        >
                                            {!options?.voices?.length && <option value="">No voices available</option>}
                                            {options?.voices?.map((voice) => (
                                                <option key={voice.id} value={voice.id}>{voice.name}</option>
                                            ))}
                                        </select>
                                    </label>
                                ) : (
                                    <label className="studio-field studio-duration-field">
                                        <span>Length</span>
                                        <select value={duration} onChange={(event) => setDuration(event.target.value)}>
                                            {durationChoices.map((seconds) => (
                                                <option key={seconds} value={seconds}>{seconds} seconds</option>
                                            ))}
                                        </select>
                                    </label>
                                )}
                            </div>

                            <label className="studio-field studio-prompt-field">
                                <span>{isVoice ? "Your script" : "Describe the sound"}</span>
                                <textarea
                                    maxLength={promptLimit}
                                    onChange={(event) => updatePrompt(event.target.value)}
                                    placeholder={promptPlaceholder}
                                    required
                                    rows={isVoice ? 5 : 4}
                                    value={prompt}
                                />
                                <span className="studio-character-count">{prompt.length} / {promptLimit}</span>
                            </label>

                            <div className="studio-form-footer">
                                <div className="studio-toggles">
                                    {activeMode === "music" && (
                                        <label className="studio-toggle">
                                            <input checked={instrumental} onChange={(event) => setInstrumental(event.target.checked)} type="checkbox" />
                                            <span className="studio-toggle-track" />
                                            Instrumental
                                        </label>
                                    )}
                                    {activeMode === "sfx" && (
                                        <label className="studio-toggle">
                                            <input checked={loop} onChange={(event) => setLoop(event.target.checked)} type="checkbox" />
                                            <span className="studio-toggle-track" />
                                            Seamless loop
                                        </label>
                                    )}
                                    <span className="studio-private-note">Your API key stays on the server</span>
                                </div>
                                <button
                                    className="studio-primary-button"
                                    disabled={loadingOptions || generating || !options?.configured || !selectedModel || (isVoice && !voiceId)}
                                    type="submit"
                                >
                                    {generating ? <><span className="studio-spinner" /> Creating...</> : <>Generate audio <span>✦</span></>}
                                </button>
                            </div>
                        </form>
                    )}

                    {user && options && !options.configured && (
                        <p className="studio-alert studio-alert-config" role="status">
                            Models are ready to explore. To generate audio, add <code>ELEVENLABS_API_KEY</code> to the backend <code>.env</code> file and restart the backend.
                        </p>
                    )}
                    {(error || optionsError) && (
                        <p className="studio-alert studio-alert-error" role="alert">{error || optionsError}</p>
                    )}
                    {message && <p className="studio-alert studio-alert-success" role="status">{message}</p>}

                    {audioUrl && (
                        <div className="studio-result">
                            <div className="studio-result-heading">
                                <div>
                                    <span className="studio-eyebrow">03 · YOUR CREATION</span>
                                    <h3>{modes.find((mode) => mode.id === resultMode)?.label} preview</h3>
                                </div>
                                <a
                                    className="studio-download-link"
                                    download={downloadFilename}
                                    href={audioUrl}
                                >
                                    Download MP3 <span>↓</span>
                                </a>
                            </div>
                            <audio controls src={audioUrl}>Your browser does not support audio playback.</audio>
                        </div>
                    )}
                </div>

                <p className="studio-disclaimer">
                    Prompts and scripts are sent to ElevenLabs to create audio. Provider usage may incur charges.
                    Generations are not saved to your PlayTime account—download anything you want to keep.
                </p>
            </section>
        </main>
    );
}

export default AudioStudio;
