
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
            body: JSON.stringify({
                q: text,
                ...(process.env.TRANSLATION_API_KEY?.trim()
                    ? { api_key: process.env.TRANSLATION_API_KEY.trim() }
                    : {})
            }),
            signal: AbortSignal.timeout(15000)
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
        const errorCode = error?.cause?.code;
        const serviceUnavailable = [
            "ECONNREFUSED", "ENOTFOUND", "EAI_AGAIN", "ETIMEDOUT",
            "ECONNRESET", "EHOSTUNREACH", "ENETUNREACH"
        ].includes(errorCode) || ["AbortError", "TimeoutError"].includes(error?.name);

        res.status(serviceUnavailable ? 503 : 502).json({
            message: serviceUnavailable
                ? "Language detection service is unavailable. Check TRANSLATION_DETECT_URL and the translation service health."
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
                format: "text",
                ...(process.env.TRANSLATION_API_KEY?.trim()
                    ? { api_key: process.env.TRANSLATION_API_KEY.trim() }
                    : {})
            }),
            signal: AbortSignal.timeout(15000)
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
        const errorCode = error?.cause?.code;
        const serviceUnavailable = [
            "ECONNREFUSED", "ENOTFOUND", "EAI_AGAIN", "ETIMEDOUT",
            "ECONNRESET", "EHOSTUNREACH", "ENETUNREACH"
        ].includes(errorCode) || ["AbortError", "TimeoutError"].includes(error?.name);

        res.status(serviceUnavailable ? 503 : 502).json({
            message: serviceUnavailable
                ? "Translation service is unavailable. Configure TRANSLATION_API_URL and check that the service is reachable from the backend."
                : "Translation failed because the translation service returned an invalid response."
        });
    }
};

module.exports = { detectLanguage, translateText };
