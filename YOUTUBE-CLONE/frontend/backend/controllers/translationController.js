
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
    try {
        const { text, sourceLanguage = "en", targetLanguage } = req.body || {};

        if (
            typeof text !== "string" ||
            !text.trim() ||
            text.length > 2000 ||
            typeof sourceLanguage !== "string" ||
            !/^[a-z]{2}(?:-[A-Z]{2})?$/.test(sourceLanguage) ||
            typeof targetLanguage !== "string" ||
            !/^[a-z]{2}(?:-[A-Z]{2})?$/.test(targetLanguage)
        ) {
            return res.status(400).json({
                message: "Valid text and target language are required"
            });
        }

        const source = sourceLanguage.split("-")[0];
        const target = targetLanguage.split("-")[0];
        if (source === target) return res.json({ translatedText: text });

        const preferredUrl = process.env.TRANSLATION_API_URL?.trim() ||
            "http://localhost:5001/translate";
        const providers = [
            async () => {
                const response = await fetch(preferredUrl, {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({
                        q: text,
                        source: "auto",
                        target: targetLanguage,
                        format: "text",
                        ...(process.env.TRANSLATION_API_KEY?.trim()
                            ? { api_key: process.env.TRANSLATION_API_KEY.trim() }
                            : {})
                    }),
                    signal: AbortSignal.timeout(3000)
                });
                if (!response.ok) throw new Error(`Primary translation provider returned HTTP ${response.status}`);
                const data = await response.json();
                if (typeof data.translatedText !== "string" || !data.translatedText.trim()) {
                    throw new Error("Primary translation provider returned an invalid response");
                }
                return data.translatedText;
            },
            async () => {
                if (text.length > 500) {
                    throw new Error("Free fallback supports comments up to 500 characters; configure TRANSLATION_API_URL for longer text.");
                }
                const fallbackUrl = new URL("https://api.mymemory.translated.net/get");
                fallbackUrl.searchParams.set("q", text);
                fallbackUrl.searchParams.set("langpair", `${source}|${target}`);
                const response = await fetch(fallbackUrl, {
                    signal: AbortSignal.timeout(10000)
                });
                if (!response.ok) throw new Error(`Free translation fallback returned HTTP ${response.status}`);
                const data = await response.json();
                const translatedText = data.responseData?.translatedText;
                if (data.responseStatus !== 200 || typeof translatedText !== "string" || !translatedText.trim()) {
                    throw new Error("Free translation fallback returned no translation");
                }
                return translatedText;
            }
        ];

        for (const translate of providers) {
            try {
                return res.json({ translatedText: await translate() });
            } catch (providerError) {
                console.warn("Translation provider failed; trying the next provider:", providerError.message);
            }
        }

        return res.status(503).json({
            message: "Translation is temporarily unavailable. Try again later or configure a LibreTranslate-compatible TRANSLATION_API_URL for longer comments."
        });
    } catch (error) {
        console.error(error);
        res.status(500).json({ message: "Translation could not be completed." });
    }
};

module.exports = { detectLanguage, translateText };
