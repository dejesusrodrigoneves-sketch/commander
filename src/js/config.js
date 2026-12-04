export function normalizeApiBaseUrl(value) {
  if (!value) return "";
  const v = String(value).trim().replace(/\/+$/, "");
  if (!v) return "";
  return /^[a-z][a-z0-9+.-]*:\/\//i.test(v) ? v : "https://" + v;
}

export const API_BASE_URL = normalizeApiBaseUrl(
  (import.meta.env && import.meta.env.VITE_API_URL) || "http://localhost:3000"
) || "http://localhost:3000";
export const BAR_NAME = "Meu Bar";
