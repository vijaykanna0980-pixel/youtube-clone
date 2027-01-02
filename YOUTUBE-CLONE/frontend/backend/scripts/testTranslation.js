const assert = require("node:assert/strict");
const { translateText } = require("../controllers/translationController");

const originalFetch = global.fetch;
const originalTranslationUrl = process.env.TRANSLATION_API_URL;
const originalTranslationKey = process.env.TRANSLATION_API_KEY;

const requestTranslation = async (body) => {
    const response = {
        statusCode: 200,
        payload: null,
        status(code) {
            this.statusCode = code;
            return this;
        },
        json(payload) {
            this.payload = payload;
            return this;
        }
    };
    await translateText({ body }, response);
    return response;
};

(async () => {
    try {
        delete process.env.TRANSLATION_API_KEY;
        process.env.TRANSLATION_API_URL = "http://primary.test/translate";
        const requestedUrls = [];
        global.fetch = async (input) => {
            const url = String(input);
            requestedUrls.push(url);
            if (url === process.env.TRANSLATION_API_URL) throw new Error("primary offline");
            return {
                ok: true,
                json: async () => ({
                    responseStatus: 200,
                    responseData: { translatedText: "Hola mundo" }
                })
            };
        };

        const fallbackResponse = await requestTranslation({
            text: "Hello world",
            sourceLanguage: "en",
            targetLanguage: "es"
        });
        assert.equal(fallbackResponse.statusCode, 200);
        assert.equal(fallbackResponse.payload.translatedText, "Hola mundo");
        assert.equal(requestedUrls.length, 2);
        assert.match(requestedUrls[1], /langpair=en%7Ces/);

        process.env.TRANSLATION_API_URL = "http://primary.test/translate";
        global.fetch = async (input) => {
            assert.equal(String(input), process.env.TRANSLATION_API_URL);
            return {
                ok: true,
                json: async () => ({ translatedText: "Bonjour" })
            };
        };
        const primaryResponse = await requestTranslation({
            text: "Hello",
            sourceLanguage: "en",
            targetLanguage: "fr"
        });
        assert.equal(primaryResponse.payload.translatedText, "Bonjour");

        global.fetch = async () => {
            throw new Error("Same-language translation must not call a provider");
        };
        const sameLanguageResponse = await requestTranslation({
            text: "Hello",
            sourceLanguage: "en-US",
            targetLanguage: "en"
        });
        assert.equal(sameLanguageResponse.payload.translatedText, "Hello");

        console.log("Translation provider tests passed");
    } finally {
        global.fetch = originalFetch;
        if (originalTranslationUrl === undefined) delete process.env.TRANSLATION_API_URL;
        else process.env.TRANSLATION_API_URL = originalTranslationUrl;
        if (originalTranslationKey === undefined) delete process.env.TRANSLATION_API_KEY;
        else process.env.TRANSLATION_API_KEY = originalTranslationKey;
    }
})().catch((error) => {
    console.error(error);
    process.exitCode = 1;
});
