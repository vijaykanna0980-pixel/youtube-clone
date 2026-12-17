const {
    AudioGenerationError,
    generateAudio,
    getAudioOptions
} = require("../services/audioGeneration");

const sendAudioError = (res, error, action) => {
    if (error instanceof AudioGenerationError) {
        return res.status(error.statusCode).json({ message: error.message });
    }
    console.error(`Unable to ${action}:`, error);
    return res.status(500).json({ message: `Unable to ${action}` });
};

const getOptions = async (req, res) => {
    try {
        return res.json(await getAudioOptions());
    } catch (error) {
        return sendAudioError(res, error, "load AI audio options");
    }
};

const createAudio = async (req, res) => {
    try {
        const audio = await generateAudio(req.body);
        res
            .set("Content-Type", "audio/mpeg")
            .set("Content-Disposition", 'inline; filename="playtime-generated.mp3"')
            .set("Cache-Control", "private, no-store")
            .set("X-Content-Type-Options", "nosniff")
            .send(audio);
    } catch (error) {
        return sendAudioError(res, error, "generate AI audio");
    }
};

module.exports = { createAudio, getOptions };
