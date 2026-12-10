
const API = "http://localhost:5000/api/videos";
const SERVER = "http://localhost:5000";

export const getVideos = async () => {
    const response = await fetch(API);

    if (!response.ok) {
        throw new Error("Failed to load videos");
    }

    const data = await response.json();
    return data.videos;
};

export const getVideo = async (id) => {
    const response = await fetch(`${API}/${id}`);

    if (!response.ok) {
        throw new Error("Video not found");
    }

    return response.json();
};

export const searchVideos = async (query) => {
    const response = await fetch(
        `${API}/search?q=${encodeURIComponent(query)}`
    );

    if (!response.ok) {
        throw new Error("Search failed");
    }

    const data = await response.json();
    return data.videos;
};

export const uploadVideo = async (formData, user) => {
    const token = await user.getIdToken(true);

    const response = await fetch(`${API}/upload`, {
        method: "POST",
        headers: {
            Authorization: `Bearer ${token}`
        },
        body: formData
    });

    const data = await response.json();

    if (!response.ok) {
        throw new Error(data.message || "Upload failed");
    }

    return data;
};

export const increaseViews = async (id) => {
    const response = await fetch(`${API}/${id}/view`, {
        method: "POST"
    });

    if (!response.ok) {
        throw new Error("Unable to update views");
    }

    return response.json();
};

export const getMediaUrl = (url) => {
    if (!url) return "";
    return url.startsWith("http") ? url : `${SERVER}${url}`;
};