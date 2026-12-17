
import { apiFetch } from "./apiClient";
import { API_ORIGIN } from "./apiOrigin";

const API = `${API_ORIGIN}/api/videos`;
const DOWNLOAD_API = `${API_ORIGIN}/api/downloads`;
const SERVER = API_ORIGIN;

export const getVideos = async () => {
    const response = await apiFetch(API);

    if (!response.ok) {
        throw new Error("Failed to load videos");
    }

    const data = await response.json();
    return data.videos;
};

export const getVideo = async (id, user) => {
    const headers = {};
    if (user) headers.Authorization = `Bearer ${await user.getIdToken()}`;
    const response = await apiFetch(`${API}/${id}`, { headers });
    const data = await response.json();

    if (!response.ok) {
        const error = new Error(data.message || "Video not found");
        error.requiredPlan = data.requiredPlan;
        error.status = response.status;
        throw error;
    }

    return data;
};

export const searchVideos = async (query) => {
    const response = await apiFetch(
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

    const response = await apiFetch(`${API}/upload`, {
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
    const response = await apiFetch(`${API}/${id}/view`, {
        method: "POST"
    });

    if (!response.ok) {
        throw new Error("Unable to update views");
    }

    return response.json();
};

export const getDownloads = async (user) => {
    const token = await user.getIdToken();
    const response = await apiFetch(DOWNLOAD_API, {
        headers: {
            Authorization: `Bearer ${token}`
        }
    });
    const data = await response.json();

    if (!response.ok) {
        throw new Error(data.message || "Unable to load downloads");
    }

    return data;
};

export const deleteDownload = async (downloadId, user) => {
    const token = await user.getIdToken();
    const response = await apiFetch(`${DOWNLOAD_API}/history/${downloadId}`, {
        method: "DELETE",
        headers: {
            Authorization: `Bearer ${token}`
        }
    });
    const data = await response.json();

    if (!response.ok) {
        throw new Error(data.message || "Unable to delete download");
    }

    return data;
};

export const clearDownloads = async (user) => {
    const token = await user.getIdToken();
    const response = await apiFetch(DOWNLOAD_API, {
        method: "DELETE",
        headers: {
            Authorization: `Bearer ${token}`
        }
    });
    const data = await response.json();

    if (!response.ok) {
        throw new Error(data.message || "Unable to clear download history");
    }

    return data;
};

export const downloadVideo = async (id, user, quality = "Original") => {
    const token = await user.getIdToken();
    const response = await apiFetch(`${DOWNLOAD_API}/${id}`, {
        method: "POST",
        headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${token}`
        },
        body: JSON.stringify({ quality })
    });

    if (!response.ok) {
        const data = await response.json();
        throw new Error(data.message || "Download failed");
    }

    const blob = await response.blob();
    const objectUrl = URL.createObjectURL(blob);
    const link = document.createElement("a");
    const disposition = response.headers.get("content-disposition") || "";
    const filename = disposition.match(/filename="?([^";]+)"?/i)?.[1] || `video-${id}.mp4`;

    link.href = objectUrl;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(objectUrl), 1000);
};

export const getMediaUrl = (url) => {
    if (!url) return "";
    return url.startsWith("http") ? url : `${SERVER}${url}`;
};