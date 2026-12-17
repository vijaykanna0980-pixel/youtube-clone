const assert = require("assert");
const {
    generateAudio,
    getAudioOptions,
    validateGenerationInput
} = require("../services/audioGeneration");

const run = async () => {
    const music = validateGenerationInput({
        type: "music",
        modelId: "music_v2_5",
        prompt: "Warm cinematic piano",
        durationSeconds: 30,
        instrumental: true
    });
    assert.strictEqual(music.durationSeconds, 30);
    assert.strictEqual(music.instrumental, true);

    const soundEffect = validateGenerationInput({
        type: "sfx",
        modelId: "eleven_text_to_sound_v3",
        prompt: "Soft rain on a window",
        durationSeconds: 5,
        loop: true
    });
    assert.strictEqual(soundEffect.loop, true);

    const voice = validateGenerationInput({
        type: "voice",
        modelId: "eleven_multilingual_v2",
        voiceId: "voice_123",
        text: "Welcome to PlayTime."
    });
    assert.strictEqual(voice.text, "Welcome to PlayTime.");

    assert.throws(
        () => validateGenerationInput({ type: "music", modelId: "other", prompt: "A song" }),
        /available audio model/
    );
    assert.throws(
        () => validateGenerationInput({
            type: "music",
            modelId: "music_v2",
            prompt: "A song",
            durationSeconds: 61
        }),
        /3 to 60 seconds/
    );
    assert.throws(
        () => validateGenerationInput({
            type: "voice",
            modelId: "eleven_multilingual_v2",
            voiceId: "voice/other",
            text: "Hello"
        }),
        /valid voice/
    );

    const originalKey = process.env.ELEVENLABS_API_KEY;
    const originalFetch = global.fetch;
    try {
        delete process.env.ELEVENLABS_API_KEY;
        const unconfiguredOptions = await getAudioOptions();
        assert.strictEqual(unconfiguredOptions.configured, false);
        assert.strictEqual(unconfiguredOptions.models.sfx.length, 2);

        process.env.ELEVENLABS_API_KEY = "test-key";
        global.fetch = async (url, options) => {
            assert.strictEqual(url, "https://api.elevenlabs.io/v2/voices?category=premade&page_size=100");
            assert.strictEqual(options.headers["xi-api-key"], "test-key");
            return new Response(JSON.stringify({
                voices: [{ voice_id: "voice_123", name: "Test voice", category: "premade" }]
            }), { status: 200, headers: { "Content-Type": "application/json" } });
        };
        const audioOptions = await getAudioOptions();
        assert.strictEqual(audioOptions.voices[0].id, "voice_123");
        assert.strictEqual(audioOptions.models.music[2].id, "music_v2_5");

        let providerRequest;
        global.fetch = async (url, options) => {
            providerRequest = { url, options };
            return new Response(Buffer.from("audio data"), {
                status: 200,
                headers: { "Content-Type": "audio/mpeg" }
            });
        };
        const audio = await generateAudio({
            type: "music",
            modelId: "music_v2_5",
            prompt: "Warm cinematic piano",
            durationSeconds: 30,
            instrumental: true
        });
        assert.strictEqual(audio.toString(), "audio data");
        assert.strictEqual(providerRequest.options.headers["xi-api-key"], "test-key");
        assert.deepStrictEqual(JSON.parse(providerRequest.options.body), {
            prompt: "Warm cinematic piano",
            model_id: "music_v2_5",
            music_length_ms: 30000,
            force_instrumental: true
        });

        const generatedRequests = [];
        global.fetch = async (url, options) => {
            generatedRequests.push({ url, options });
            return new Response(Buffer.from("audio data"), {
                status: 200,
                headers: { "Content-Type": "audio/mpeg" }
            });
        };
        await generateAudio({
            type: "sfx",
            modelId: "eleven_text_to_sound_v3",
            prompt: "Soft rain on a window",
            durationSeconds: 5,
            loop: true
        });
        await generateAudio({
            type: "voice",
            modelId: "eleven_multilingual_v2",
            voiceId: "voice_123",
            text: "Welcome to PlayTime."
        });
        assert.strictEqual(
            generatedRequests[0].url,
            "https://api.elevenlabs.io/v1/sound-generation?output_format=mp3_44100_128"
        );
        assert.deepStrictEqual(JSON.parse(generatedRequests[0].options.body), {
            text: "Soft rain on a window",
            model_id: "eleven_text_to_sound_v3",
            duration_seconds: 5,
            loop: true
        });
        assert.strictEqual(
            generatedRequests[1].url,
            "https://api.elevenlabs.io/v1/text-to-speech/voice_123?output_format=mp3_44100_128"
        );
        assert.deepStrictEqual(JSON.parse(generatedRequests[1].options.body), {
            text: "Welcome to PlayTime.",
            model_id: "eleven_multilingual_v2"
        });
    } finally {
        global.fetch = originalFetch;
        if (originalKey === undefined) delete process.env.ELEVENLABS_API_KEY;
        else process.env.ELEVENLABS_API_KEY = originalKey;
    }

    console.log("AI audio generation tests passed");
};

run().catch((error) => {
    console.error(error);
    process.exitCode = 1;
});
