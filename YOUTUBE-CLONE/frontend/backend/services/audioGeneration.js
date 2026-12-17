const API_ORIGIN = "https://api.elevenlabs.io";
const MAX_AUDIO_BYTES = 30 * 1024 * 1024;

const MODEL_OPTIONS = {
    music: [
        { id: "music_v1", name: "Music v1 · Prompt" },
        { id: "music_v2", name: "Music v2 · Structured" },
        { id: "music_v2_5", name: "Music v2.5 · Latest" }
    ],
    sfx: [
        { id: "eleven_text_to_sound_v2", name: "Sound Effects v2" },
        { id: "eleven_text_to_sound_v3", name: "Sound Effects v3" }
    ],
    voice: [
        { id: "eleven_multilingual_v2", name: "Multilingual v2 · Natural" },
        { id: "eleven_turbo_v2_5", name: "Turbo v2.5 · Balanced" },
        { id: "eleven_flash_v2_5", name: "Flash v2.5 · Fast" }
    ]
};

class AudioGenerationError extends Error {
    constructor(statusCode, message) {
        super(message);
        this.name = "AudioGenerationError";
        this.statusCode = statusCode;
    }
}

const getApiKey = () => {
    const key = (process.env.ELEVENLABS_API_KEY || "").trim();
    if (!key) {
        throw new AudioGenerationError(
            503,
            "AI audio is not configured. Add ELEVENLABS_API_KEY to backend/.env and restart the backend."
        );
    }
    return key;
};

const validateGenerationInput = (body = {}) => {
    const type = body.type;
    if (!Object.prototype.hasOwnProperty.call(MODEL_OPTIONS, type)) {
        throw new AudioGenerationError(400, "Choose music, sound effects, or voice.");
    }

    const modelId = String(body.modelId || "");
    if (!MODEL_OPTIONS[type].some((model) => model.id === modelId)) {
        throw new AudioGenerationError(400, "Choose an available audio model.");
    }

    if (type === "voice") {
        const text = typeof body.text === "string" ? body.text.trim() : "";
        const voiceId = String(body.voiceId || "");
        if (!text || text.length > 3000) {
            throw new AudioGenerationError(400, "Voice text must be between 1 and 3000 characters.");
        }
        if (!/^[A-Za-z0-9_-]{1,100}$/.test(voiceId)) {
            throw new AudioGenerationError(400, "Choose a valid voice.");
        }
        return { type, modelId, text, voiceId };
    }

    const prompt = typeof body.prompt === "string" ? body.prompt.trim() : "";
    if (!prompt || prompt.length > 500) {
        throw new AudioGenerationError(400, "Describe your audio in 1 to 500 characters.");
    }

    if (type === "music") {
        const durationSeconds = body.durationSeconds === undefined
            ? 30
            : Number(body.durationSeconds);
        if (!Number.isInteger(durationSeconds) || durationSeconds < 3 || durationSeconds > 60) {
            throw new AudioGenerationError(400, "Music duration must be from 3 to 60 seconds.");
        }
        if (body.instrumental !== undefined && typeof body.instrumental !== "boolean") {
            throw new AudioGenerationError(400, "Instrumental must be enabled or disabled.");
        }
        return {
            type,
            modelId,
            prompt,
            durationSeconds,
            instrumental: body.instrumental === true
        };
    }

    const durationSeconds = body.durationSeconds === undefined
        ? 5
        : Number(body.durationSeconds);
    if (!Number.isFinite(durationSeconds) || durationSeconds < 0.5 || durationSeconds > 30) {
        throw new AudioGenerationError(400, "Sound-effect duration must be from 0.5 to 30 seconds.");
    }
    if (body.loop !== undefined && typeof body.loop !== "boolean") {
        throw new AudioGenerationError(400, "Loop must be enabled or disabled.");
    }
    return { type, modelId, prompt, durationSeconds, loop: body.loop === true };
};

const getProviderResponse = async (url, key, options = {}) => {
    try {
        const { timeoutMs = 45000, ...requestOptions } = options;
        const response = await fetch(url, {
            ...requestOptions,
            headers: {
                "xi-api-key": key,
                ...(requestOptions.body ? { "Content-Type": "application/json" } : {}),
                ...requestOptions.headers
            },
            signal: AbortSignal.timeout(timeoutMs)
        });
        if (!response.ok) {
            if (response.status === 401 || response.status === 403) {
                throw new AudioGenerationError(502, "ElevenLabs rejected the API key or its permissions.");
            }
            if (response.status === 429) {
                throw new AudioGenerationError(429, "ElevenLabs usage limit reached. Check the provider account and try again.");
            }
            throw new AudioGenerationError(
                502,
                `ElevenLabs rejected the request (HTTP ${response.status}). Check the selected model, voice, or prompt.`
            );
        }
        return response;
    } catch (error) {
        if (error instanceof AudioGenerationError) throw error;
        if (error.name === "TimeoutError" || error.name === "AbortError") {
            throw new AudioGenerationError(504, "ElevenLabs took too long to respond. Try a shorter generation.");
        }
        throw new AudioGenerationError(502, "Unable to reach ElevenLabs. Check the backend connection and try again.");
    }
};

const getAudioOptions = async () => {
    const key = (process.env.ELEVENLABS_API_KEY || "").trim();
    if (!key) {
        return { models: MODEL_OPTIONS, voices: [], configured: false };
    }

    const response = await getProviderResponse(
        `${API_ORIGIN}/v2/voices?category=premade&page_size=100`,
        key
    );
    let data;
    try {
        data = await response.json();
    } catch {
        throw new AudioGenerationError(502, "ElevenLabs returned an invalid voice list.");
    }

    if (!Array.isArray(data.voices)) {
        throw new AudioGenerationError(502, "ElevenLabs returned an invalid voice list.");
    }

    return {
        models: MODEL_OPTIONS,
        configured: true,
        voices: data.voices
            .filter((voice) => typeof voice.voice_id === "string" && typeof voice.name === "string")
            .map((voice) => ({
                id: voice.voice_id,
                name: voice.name.slice(0, 100),
                category: typeof voice.category === "string" ? voice.category : "premade"
            }))
    };
};

const readAudioResponse = async (response) => {
    const contentLength = Number(response.headers.get("content-length") || 0);
    if (contentLength > MAX_AUDIO_BYTES) {
        throw new AudioGenerationError(502, "The generated audio is too large to preview here.");
    }

    if (!response.body?.getReader) {
        const audio = Buffer.from(await response.arrayBuffer());
        if (audio.length === 0 || audio.length > MAX_AUDIO_BYTES) {
            throw new AudioGenerationError(502, "ElevenLabs returned empty or oversized audio.");
        }
        return audio;
    }

    const reader = response.body.getReader();
    const chunks = [];
    let size = 0;
    while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        size += value.byteLength;
        if (size > MAX_AUDIO_BYTES) {
            try {
                await reader.cancel();
            } catch (error) {
                console.error("Unable to cancel oversized audio response:", error);
            }
            throw new AudioGenerationError(502, "The generated audio is too large to preview here.");
        }
        chunks.push(Buffer.from(value));
    }

    if (size === 0) {
        throw new AudioGenerationError(502, "ElevenLabs returned empty audio.");
    }
    return Buffer.concat(chunks, size);
};

const generateAudio = async (input) => {
    const request = validateGenerationInput(input);
    const key = getApiKey();
    const outputFormat = "mp3_44100_128";
    let url;
    let body;

    if (request.type === "music") {
        url = `${API_ORIGIN}/v1/music?output_format=${outputFormat}`;
        body = {
            prompt: request.prompt,
            model_id: request.modelId,
            music_length_ms: request.durationSeconds * 1000,
            force_instrumental: request.instrumental
        };
    } else if (request.type === "sfx") {
        url = `${API_ORIGIN}/v1/sound-generation?output_format=${outputFormat}`;
        body = {
            text: request.prompt,
            model_id: request.modelId,
            duration_seconds: request.durationSeconds,
            loop: request.loop
        };
    } else {
        url = `${API_ORIGIN}/v1/text-to-speech/${encodeURIComponent(request.voiceId)}?output_format=${outputFormat}`;
        body = {
            text: request.text,
            model_id: request.modelId
        };
    }

    const response = await getProviderResponse(url, key, {
        method: "POST",
        body: JSON.stringify(body),
        timeoutMs: 120000
    });
    return readAudioResponse(response);
};

module.exports = {
    AudioGenerationError,
    MODEL_OPTIONS,
    generateAudio,
    getAudioOptions,
    validateGenerationInput
};
