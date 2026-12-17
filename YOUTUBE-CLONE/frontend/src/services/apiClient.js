export const apiFetch = (input, options = {}) =>
    fetch(input, { credentials: "include", ...options });
