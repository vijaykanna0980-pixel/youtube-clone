import { API_ORIGIN } from "./apiOrigin";
import { apiFetch } from "./apiClient";

const API = `${API_ORIGIN}/api/audio`;

const authenticatedRequest = async (path, user, options = {}) => {
    const token = await user.getIdToken();
    const response = await apiFetch(`${API}${path}`, {
        ...options,
        headers: {
            Authorization: `Bearer ${token}`,
            ...(options.body ? { "Content-Type": "application/json" } : {}),
            ...options.headers
        }
    });

    if (!response.ok) {
        const data = await response.json();
        throw new Error(data.message || "AI audio request failed");
    }

    return response;
};

export const getAudioOptions = async (user) => {
    const response = await authenticatedRequest("/options", user);
    return response.json();
};

export const generateAudio = async (user, request) => {
    const response = await authenticatedRequest("/generate", user, {
        method: "POST",
        body: JSON.stringify(request)
    });
    return response.blob();
};
