export const apiFetch = async (input, options = {}) => {
    const apiOrigin = import.meta.env.VITE_API_ORIGIN?.trim();
    const isRelativeApiUrl = typeof input === "string" && input.startsWith("/api/");

    if (!import.meta.env.DEV && !apiOrigin && isRelativeApiUrl) {
        throw new Error(
            "Backend API URL is not configured. Set VITE_API_ORIGIN in the frontend deployment and redeploy."
        );
    }

    const response = await fetch(input, { credentials: "include", ...options });
    if (response.headers.get("content-type")?.includes("text/html")) {
        throw new Error(
            "The API returned an HTML page instead of data. Check VITE_API_ORIGIN and the backend deployment."
        );
    }

    return response;
};
