// server/src/utils/timing.js — comparação timing-safe compartilhada (spec v2 D16).
// Extraído de server/src/routes/billing.js:12-16 (crypto.timingSafeEqual).
import crypto from "node:crypto";

export function timingSafeEquals(a, b) {
  const ba = Buffer.from(String(a || ""));
  const bb = Buffer.from(String(b || ""));
  if (ba.length === 0 || bb.length === 0 || ba.length !== bb.length) return false;
  return crypto.timingSafeEqual(ba, bb);
}
