
const detectLanguage = async (req, res) => {
    const detectionUrl =
        process.env.TRANSLATION_DETECT_URL || "http://localhost:5001/detect";

    try {
        const { text } = req.body || {};

        if (typeof text !== "string" || !text.trim() || text.length > 2000) {
            return res.status(400).json({
                message: "Valid text is required"
            });
        }

        const response = await fetch(detectionUrl, {
            method: "POST",
            headers: {
                "Content-Type": "application/json"
            },
            body: JSON.stringify({ q: text })
        });

        if (!response.ok) {
            console.error(`Language detection service returned ${response.status}`);
            return res.status(502).json({
                message: `Language detection service returned HTTP ${response.status}`
            });
        }

        const data = await response.json();
        const result = Array.isArray(data) ? data[0] : null;

        if (
            !result ||
            typeof result.language !== "string" ||
            typeof result.confidence !== "number"
        ) {
            return res.status(502).json({
                message: "Language detection service returned an invalid response"
            });
        }

        res.json({
            detectedLanguage: result.language,
            confidence: result.confidence
        });
    } catch (error) {
        console.error(error);
        const errorCode = error && typeof error === "object"
            ? error.cause?.code
            : undefined;
        const serviceUnavailable =
            errorCode === "ECONNREFUSED" || errorCode === "ENOTFOUND";

        res.status(serviceUnavailable ? 503 : 502).json({
            message: serviceUnavailable
                ? `Translation service is unavailable at ${detectionUrl}. Start LibreTranslate and try again.`
                : "Language detection failed because the translation service returned an invalid response."
        });
    }
};

const translateText = async (req, res) => {
    const translationUrl =
        process.env.TRANSLATION_API_URL || "http://localhost:5001/translate";

    try {
        const { text, targetLanguage } = req.body || {};

        if (
            typeof text !== "string" ||
            !text.trim() ||
            text.length > 2000 ||
            typeof targetLanguage !== "string" ||
            !/^[a-z]{2}(?:-[A-Z]{2})?$/.test(targetLanguage)
        ) {
            return res.status(400).json({
                message: "Valid text and target language are required"
            });
        }

        const response = await fetch(translationUrl, {
            method: "POST",
            headers: {
                "Content-Type": "application/json"
            },
            body: JSON.stringify({
                q: text,
                source: "auto",
                target: targetLanguage,
                format: "text"
            })
        });

        if (!response.ok) {
            console.error(`Translation service returned ${response.status}`);
            return res.status(502).json({
                message: `Translation service returned HTTP ${response.status}`
            });
        }

        const data = await response.json();

        if (typeof data.translatedText !== "string" || !data.translatedText.trim()) {
            throw new Error("Translation service returned an invalid response");
        }

        res.json({ translatedText: data.translatedText });
    } catch (error) {
        console.error(error);
        const errorCode = error && typeof error === "object"
            ? error.cause?.code
            : undefined;
        const serviceUnavailable =
            errorCode === "ECONNREFUSED" || errorCode === "ENOTFOUND";

        res.status(serviceUnavailable ? 503 : 502).json({
            message: serviceUnavailable
                ? `Translation service is unavailable at ${translationUrl}. Start LibreTranslate and try again.`
                : "Translation failed because the translation service returned an invalid response."
        });
    }
};

module.exports = { detectLanguage, translateText };
