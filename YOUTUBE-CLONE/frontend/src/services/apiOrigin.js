const configuredApiOrigin = import.meta.env.VITE_API_ORIGIN?.trim().replace(/\/+$/, "");

export const API_ORIGIN = configuredApiOrigin ||
    (import.meta.env.DEV
        ? `${window.location.protocol}//${window.location.hostname}:5000`
        : "https://youtube-clone-3-dnhm.onrender.com");
