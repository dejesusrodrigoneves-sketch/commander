// server/src/auth/totp.js — TOTP RFC 6238 zero-dep (Ruling 2026-12-28: npm install bloqueado no sandbox).
import crypto from "node:crypto";

const B32_ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
export const PERIOD_SECONDS = 30;
export const DIGITS = 6;

export function base32Encode(buf) {
  let bits = 0, value = 0, out = "";
  for (const byte of buf) {
    value = (value << 8) | byte; bits += 8;
    while (bits >= 5) { out += B32_ALPHABET[(value >>> (bits - 5)) & 31]; bits -= 5; }
  }
  if (bits > 0) out += B32_ALPHABET[(value << (5 - bits)) & 31];
  return out;
}

export function base32Decode(str) {
  const s = String(str).toUpperCase().replace(/=+$/, "").replace(/\s/g, "");
  let bits = 0, value = 0; const out = [];
  for (const ch of s) {
    const idx = B32_ALPHABET.indexOf(ch);
    if (idx < 0) throw new Error("base32 invalido: " + ch);
    value = (value << 5) | idx; bits += 5;
    if (bits >= 8) { out.push((value >>> (bits - 8)) & 0xff); bits -= 8; }
  }
  return Buffer.from(out);
}

export function generateSecret(bytes = 20) {
  return { secret: base32Encode(crypto.randomBytes(bytes)) };
}

export function otpauthUrl({ secret, issuer, account }) {
  const label = encodeURIComponent(issuer + ":" + account);
  return "otpauth://totp/" + label + "?secret=" + secret + "&issuer=" + encodeURIComponent(issuer) +
    "&algorithm=SHA1&digits=" + DIGITS + "&period=" + PERIOD_SECONDS;
}

// QR via adapter lazy: se `qrcode` não estiver instalado (sandbox), retorna null e o front
// oferece entrada manual do segredo (fallback documentado na spec §9).
export async function qrDataUri(url) {
  try {
    const QR = await import("qrcode");
    return await QR.toDataURL(url);
  } catch {
    return null;
  }
}

export function hotpAt(secretBase32, counter, digits = DIGITS) {
  const key = base32Decode(secretBase32);
  const buf = Buffer.alloc(8);
  buf.writeBigUInt64BE(BigInt(Math.floor(counter)));
  const hmac = crypto.createHmac("sha1", key).update(buf).digest();
  const off = hmac[hmac.length - 1] & 0x0f;
  const bin = ((hmac[off] & 0x7f) << 24) | (hmac[off + 1] << 16) | (hmac[off + 2] << 8) | hmac[off + 3];
  return String(bin % 10 ** digits).padStart(digits, "0");
}

export function verifyCode(secretBase32, code, nowMs = Date.now()) {
  const s = String(code || "").trim();
  if (!/^\d{6}$/.test(s)) return { ok: false, reason: "format" };
  const window = Math.floor(nowMs / 1000 / PERIOD_SECONDS);
  for (const w of [0, -1, 1]) {
    if (hotpAt(secretBase32, window + w) === s) return { ok: true, window: window + w };
  }
  return { ok: false, reason: "invalid" };
}

// Uso único por (secret, code, window): Redis SET NX com TTL até o fim da janela.
// Corrida mínima aceitável (check-then-set); documentado no ledger.
export async function markUsed(secretBase32, code, nowMs = Date.now(), redis = null) {
  const window = Math.floor(nowMs / 1000 / PERIOD_SECONDS);
  const key = "totp:used:" + crypto.createHash("sha256").update(secretBase32 + ":" + code + ":" + window).digest("hex");
  const ttl = Math.max(1, (window + 1) * PERIOD_SECONDS - Math.floor(nowMs / 1000));
  if (!redis) throw new Error("markUsed exige redis");
  const res = await redis.set(key, "1", "EX", ttl, "NX");
  return res === "OK";
}
