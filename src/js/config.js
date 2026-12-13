export function normalizeApiBaseUrl(value) {
  if (!value) return "";
  const v = String(value).trim().replace(/\/+$/, "");
  if (!v) return "";
  return /^[a-z][a-z0-9+.-]*:\/\//i.test(v) ? v : "https://" + v;
}

// Default de produção: backend no Railway. Em dev local, defina VITE_API_URL=http://localhost:3000
const RAILWAY_DEFAULT = "https://natural-rejoicing-production-42088d9e.up.railway.app";
const isLocalDev = typeof location !== "undefined" && (location.hostname === "localhost" || location.hostname === "127.0.0.1");
export const API_BASE_URL = isLocalDev ? "" : normalizeApiBaseUrl(
  (import.meta.env && import.meta.env.VITE_API_URL) || RAILWAY_DEFAULT
) || RAILWAY_DEFAULT;
export const BAR_NAME = "Meu Bar";
