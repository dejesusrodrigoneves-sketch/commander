// server/src/geoip/index.js — GeoIP free com fail-soft total (spec v2 §7).
// lookupGeo(ip) → {cidade, estado, pais} | null. Cache Redis 24h (opt-in via opts.redis).
// Sem breaker: timeout curto + try/catch em tudo. IPs privados/localhost → null sem fetch.

const CACHE_TTL_SECONDS = 24 * 3600;
const DEFAULT_TIMEOUT_MS = 2000;

// RFC1918 / loopback / link-local / unique-local — nunca consultar GeoIP externo.
export function isPrivateIp(ip) {
  const s = String(ip || "").trim().toLowerCase();
  if (!s) return true;
  if (s === "localhost" || s === "::1") return true;
  if (s.startsWith("127.") || s.startsWith("10.") || s.startsWith("192.168.") || s.startsWith("169.254.")) return true;
  if (s.startsWith("fc") || s.startsWith("fd") || s.startsWith("fe80")) return true;
  const m = s.match(/^172\.(\d+)\./);
  if (m) { const n = Number(m[1]); if (n >= 16 && n <= 31) return true; }
  return false;
}

function providerUrl(provider, ip) {
  if (provider === "ip-api") return "http://ip-api.com/json/" + encodeURIComponent(ip) + "?fields=status,message,country,regionName,city";
  return null; // provider desconhecido ⇒ fail-soft
}

function normalize(provider, data) {
  if (!data || typeof data !== "object") return null;
  if (provider === "ip-api") {
    if (data.status !== "success") return null;
    return { cidade: data.city || null, estado: data.regionName || null, pais: data.country || null };
  }
  return null;
}

/**
 * Resolve geo de um IP. Nunca lança: qualquer falha (rede, timeout, parse, cache) ⇒ null.
 * @param {string} ip
 * @param {{redis?: object|null, fetchImpl?: Function, timeoutMs?: number, provider?: string}} opts
 * @returns {Promise<{cidade: string|null, estado: string|null, pais: string|null}|null>}
 */
export async function lookupGeo(ip, opts = {}) {
  const {
    redis = null,
    fetchImpl = globalThis.fetch,
    timeoutMs = DEFAULT_TIMEOUT_MS,
    provider = "ip-api",
  } = opts;
  if (isPrivateIp(ip)) return null;
  const cacheKey = "geoip:v1:" + ip;
  // 1) Cache (fail-soft: cache fora ⇒ segue para fetch)
  try {
    if (redis && typeof redis.get === "function") {
      const hit = await redis.get(cacheKey);
      if (hit) {
        try { return JSON.parse(hit); } catch { /* cache corrompido ⇒ refaz */ }
      }
    }
  } catch { /* nunca propaga erro de cache */ }
  // 2) Fetch com timeout (AbortController) — fail-soft total
  const url = providerUrl(provider, ip);
  if (!url || typeof fetchImpl !== "function") return null;
  let ctrl = null;
  let timer = null;
  try {
    ctrl = new AbortController();
    timer = setTimeout(() => ctrl.abort(), timeoutMs);
    const res = await fetchImpl(url, { signal: ctrl.signal, headers: { accept: "application/json" } });
    if (!res || res.status < 200 || res.status >= 300) return null;
    const data = await res.json();
    const geo = normalize(provider, data);
    if (!geo) return null;
    // 3) Grava cache 24h (fail-soft)
    try {
      if (redis && typeof redis.set === "function") {
        await redis.set(cacheKey, JSON.stringify(geo), "EX", CACHE_TTL_SECONDS);
      }
    } catch { /* nunca propaga erro de cache */ }
    return geo;
  } catch {
    return null; // timeout, rede fora, JSON inválido — GeoIP é enriquecimento, nunca bloqueio
  } finally {
    if (timer) clearTimeout(timer);
  }
}
