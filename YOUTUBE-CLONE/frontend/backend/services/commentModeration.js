const crypto = require("crypto");

const PROFANITY_WORDS = [
    "asshole", "bastard", "bitch", "bullshit", "cunt", "damn", "fuck",
    "motherfucker", "shit", "slut", "whore"
];

const normalizeComment = (text) => text
    .normalize("NFKC")
    .toLocaleLowerCase()
    .normalize("NFD")
    .replace(/(\p{Script=Latin})\p{M}+/gu, "$1")
    .replace(/0/g, "o")
    .replace(/[1!]/g, "i")
    .replace(/[3]/g, "e")
    .replace(/4/g, "a")
    .replace(/[5$]/g, "s")
    .replace(/[7]/g, "t")
    .replace(/[^\p{L}\p{M}\p{N}]+/gu, " ")
    .trim();

const inspectComment = (text) => {
    const normalized = normalizeComment(text);
    const profanityWords = [
        ...PROFANITY_WORDS,
        ...(process.env.COMMENT_PROFANITY_WORDS || "")
            .split(",")
            .map((word) => normalizeComment(word))
            .filter(Boolean)
    ];
    const profanityVariants = [
        normalized,
        normalizeComment(text.replace(/@/g, "u")),
        normalizeComment(text.replace(/@/g, "a"))
    ];

    if (profanityWords.some((word) => profanityVariants.some((variant) => {
        const obfuscatedWord = [...word]
            .map((character) => character.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"))
            .join("\\s*");
        return new RegExp(`(^|\\s)${obfuscatedWord}(?=\\s|$)`, "u").test(variant);
    }))) {
        return { allowed: false, reason: "PROFANITY" };
    }

    if (/(https?:\/\/|hxxps?:\/\/|www\.|(?:^|\s)(?:[\p{L}\p{N}-]+\.)+[\p{L}]{2,}(?:\b|\/)|(?:^|\s)(?:\d{1,3}\.){3}\d{1,3}(?::\d+)?(?:\/|\b))/iu.test(text)) {
        return { allowed: false, reason: "LINK_NOT_ALLOWED" };
    }

    if (/(.)\1{7,}/u.test(text)) {
        return { allowed: false, reason: "REPEATED_CHARACTERS" };
    }

    const characters = [...text];
    const specialCount = characters.filter((character) => /[\p{P}\p{S}]/u.test(character)).length;
    if (characters.length >= 8 && specialCount / characters.length > 0.6) {
        return { allowed: false, reason: "EXCESSIVE_SPECIAL_CHARACTERS" };
    }

    if (/(?:\p{Extended_Pictographic}[\uFE0F\u200D]?){6,}/u.test(text)) {
        return { allowed: false, reason: "REPEATED_EMOJI" };
    }

    return { allowed: true, normalized };
};

const hashAnswer = (challengeId, answer) =>
    crypto.createHash("sha256").update(`${challengeId}:${String(answer).trim()}`).digest("hex");

const createCaptchaChallenge = (now = new Date()) => {
    const left = crypto.randomInt(2, 10);
    const right = crypto.randomInt(2, 10);
    const challengeId = crypto.randomUUID();

    return {
        challengeId,
        question: `${left} + ${right} = ?`,
        answerHash: hashAnswer(challengeId, left + right),
        expiresAt: new Date(now.getTime() + 5 * 60 * 1000)
    };
};

const verifyCaptchaAnswer = (challenge, challengeId, answer, now = new Date()) => {
    if (
        !challenge ||
        challenge.challengeId !== challengeId ||
        !challenge.expiresAt ||
        new Date(challenge.expiresAt) <= now ||
        typeof answer !== "string" ||
        !/^\d{1,2}$/.test(answer.trim())
    ) {
        return false;
    }

    const expected = Buffer.from(challenge.answerHash, "hex");
    const actual = Buffer.from(hashAnswer(challengeId, answer), "hex");
    return expected.length === actual.length && crypto.timingSafeEqual(expected, actual);
};

module.exports = {
    createCaptchaChallenge,
    hashAnswer,
    inspectComment,
    normalizeComment,
    verifyCaptchaAnswer
};
