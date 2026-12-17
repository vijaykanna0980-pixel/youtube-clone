const assert = require("assert");

global.window = {
    values: new Map(),
    events: [],
    localStorage: {
        getItem(key) {
            return global.window.values.get(key) || null;
        },
        setItem(key, value) {
            global.window.values.set(key, value);
        }
    },
    dispatchEvent(event) {
        global.window.events.push(event.type);
        return true;
    }
};

const run = async () => {
    const {
        getWatchLaterStorageKey,
        readWatchLaterIds,
        removeWatchLaterVideo,
        toggleWatchLaterVideo
    } = await import("../../src/services/watchLaterService.js");

    assert.deepStrictEqual(readWatchLaterIds("user-1"), []);
    assert.strictEqual(toggleWatchLaterVideo("video-1", "user-1").isSaved, true);
    assert.deepStrictEqual(readWatchLaterIds("user-1"), ["video-1"]);
    assert.deepStrictEqual(readWatchLaterIds("user-2"), []);
    assert.strictEqual(toggleWatchLaterVideo("video-1", "user-1").isSaved, false);

    toggleWatchLaterVideo("video-1", "user-1");
    toggleWatchLaterVideo("video-2", "user-1");
    assert.deepStrictEqual(
        removeWatchLaterVideo("video-1", "user-1"),
        ["video-2"]
    );
    assert.strictEqual(global.window.events.length, 5);

    global.window.localStorage.setItem(getWatchLaterStorageKey("user-1"), "invalid json");
    assert.throws(() => readWatchLaterIds("user-1"), /could not be read/);
    assert.throws(() => toggleWatchLaterVideo("", "user-1"), /valid video/);

    console.log("Watch Later storage tests passed");
};

run().catch((error) => {
    console.error(error);
    process.exitCode = 1;
});
