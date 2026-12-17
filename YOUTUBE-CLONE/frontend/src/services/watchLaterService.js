const STORAGE_PREFIX = "vydelle.watch-later";
const CHANGE_EVENT = "vydelle-watch-later-updated";
const MAX_SAVED_VIDEOS = 300;

export const getWatchLaterStorageKey = (userId) =>
    `${STORAGE_PREFIX}.${userId || "guest"}`;

export const readWatchLaterIds = (userId) => {
    let stored;
    try {
        stored = window.localStorage.getItem(getWatchLaterStorageKey(userId));
    } catch {
        throw new Error("Watch Later is unavailable in this browser.");
    }

    if (!stored) return [];

    let parsed;
    try {
        parsed = JSON.parse(stored);
    } catch {
        throw new Error("Saved videos could not be read. Clear this browser's saved site data and try again.");
    }
    if (!Array.isArray(parsed)) {
        throw new Error("Saved videos have an invalid format.");
    }

    return [...new Set(parsed.filter((id) => typeof id === "string" && id.length > 0))]
        .slice(0, MAX_SAVED_VIDEOS);
};

const writeWatchLaterIds = (ids, userId) => {
    try {
        window.localStorage.setItem(
            getWatchLaterStorageKey(userId),
            JSON.stringify(ids)
        );
        window.dispatchEvent(new Event(CHANGE_EVENT));
    } catch {
        throw new Error("Unable to save this video. Check your browser's storage settings.");
    }
    return ids;
};

export const toggleWatchLaterVideo = (videoId, userId) => {
    if (typeof videoId !== "string" || !videoId.trim()) {
        throw new Error("A valid video is required.");
    }

    const currentIds = readWatchLaterIds(userId);
    const isSaved = currentIds.includes(videoId);
    const nextIds = isSaved
        ? currentIds.filter((id) => id !== videoId)
        : [videoId, ...currentIds].slice(0, MAX_SAVED_VIDEOS);

    return {
        isSaved: !isSaved,
        ids: writeWatchLaterIds(nextIds, userId)
    };
};

export const removeWatchLaterVideo = (videoId, userId) => {
    const currentIds = readWatchLaterIds(userId);
    return writeWatchLaterIds(
        currentIds.filter((id) => id !== videoId),
        userId
    );
};
