const assert = require("node:assert/strict");
const {
    createCaptchaChallenge,
    inspectComment,
    normalizeComment,
    verifyCaptchaAnswer
} = require("../services/commentModeration");

assert.equal(inspectComment("This is a helpful comment.").allowed, true);
assert.equal(inspectComment("This is f u c k").reason, "PROFANITY");
assert.equal(inspectComment("This is f@ck").reason, "PROFANITY");
assert.equal(inspectComment("Visit https://example.com").reason, "LINK_NOT_ALLOWED");
assert.equal(inspectComment("Nooooooooooooo").reason, "REPEATED_CHARACTERS");
assert.equal(inspectComment("😀😀😀😀😀😀").allowed, false);
assert.equal(normalizeComment("नमस्ते दुनिया"), "नमस्ते दुनिया");
assert.equal(inspectComment("नमस्ते दुनिया").allowed, true);

const now = new Date("2026-12-11T12:00:00.000Z");
const challenge = createCaptchaChallenge(now);
const expectedAnswer = Number(challenge.question.match(/^(\d+) \+ (\d+) = \?$/)[1]) +
    Number(challenge.question.match(/^(\d+) \+ (\d+) = \?$/)[2]);

assert.equal(
    verifyCaptchaAnswer(challenge, challenge.challengeId, String(expectedAnswer), now),
    true
);
assert.equal(
    verifyCaptchaAnswer(challenge, challenge.challengeId, String(expectedAnswer + 1), now),
    false
);
assert.equal(
    verifyCaptchaAnswer(
        challenge,
        challenge.challengeId,
        String(expectedAnswer),
        new Date(challenge.expiresAt.getTime() + 1)
    ),
    false
);

console.log("Comment moderation tests passed");
