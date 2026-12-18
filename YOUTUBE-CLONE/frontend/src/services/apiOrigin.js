export const API_ORIGIN = import.meta.env.VITE_API_ORIGIN ||
    (import.meta.env.VITE_GITHUB_PAGES === "true"
        ? ""
        : `${window.location.protocol}//${window.location.hostname}:5000`);
