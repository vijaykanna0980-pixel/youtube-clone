export const API_ORIGIN = import.meta.env.VITE_API_ORIGIN ||
    (import.meta.env.DEV
        ? `${window.location.protocol}//${window.location.hostname}:5000`
        : "");
