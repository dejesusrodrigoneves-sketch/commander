// server/src/notify/webhook.js — Verificação Svix + handler de eventos Resend (plano 2026-12-29, Task 2).
// Zero dependências: HMAC-SHA256 via node:crypto + timingSafeEquals do repo.
// handleResendEvent nunca lança (fail-soft: auditoria é best-effort).
import crypto from "node:crypto";
import { timingSafeEquals } from "../utils/timing.js";

const EVENT_ACTIONS = {
  "email.sent": "notify_sent_ack",
  "email.delivered": "notify_delivered",
  "email.bounced": "notify_bounced",
  "email.failed": "notify_failed",
  "email.complained": "notify_complained",
  "email.delivery_delayed": "notify_delivery_delayed",
  "email.opened": "notify_opened",
  "email.clicked": "notify_clicked",
};

/**
 * Verificação Svix manual (doc Resend: webhooks/verify-webhooks-requests).
 * signed content = `${svix-id}.${svix-timestamp}.${rawBody}`; HMAC-SHA256(base64) c/ secret whsec_.
 * @param {{secret:string|null, rawBody:string|Buffer, headers:object, nowMs?:number, toleranceSec?:number}} p
 * @returns {{ok:true}|{ok:false,error:string}}
 */
export function verifyResendWebhook({ secret, rawBody, headers, nowMs = Date.now(), toleranceSec = 300 }) {
  if (!secret) return { ok: false, error: "webhook_secret_not_configured" };
  const id = headers["svix-id"];
  const timestamp = headers["svix-timestamp"];
  const signature = headers["svix-signature"];
  if (!id || !timestamp || !signature) return { ok: false, error: "missing_signature_headers" };
  const ts = Number(timestamp);
  if (!Number.isFinite(ts)) return { ok: false, error: "invalid_timestamp" };
  if (Math.abs(nowMs / 1000 - ts) > toleranceSec) return { ok: false, error: "timestamp_out_of_tolerance" };
  let secretBytes;
  try { secretBytes = Buffer.from(String(secret).replace(/^whsec_/, ""), "base64"); } catch { return { ok: false, error: "invalid_secret" }; }
  if (!secretBytes || secretBytes.length === 0) return { ok: false, error: "invalid_secret" };
  const bodyStr = Buffer.isBuffer(rawBody) ? rawBody.toString("utf8") : String(rawBody == null ? "" : rawBody);
  const signedContent = id + "." + timestamp + "." + bodyStr;
  const computed = crypto.createHmac("sha256", secretBytes).update(signedContent, "utf8").digest("base64");
  for (const part of String(signature).split(" ").filter(Boolean)) {
    const comma = part.indexOf(",");
    if (comma < 0) continue;
    if (part.slice(0, comma) !== "v1") continue;
    if (timingSafeEquals(part.slice(comma + 1), computed)) return { ok: true };
  }
  return { ok: false, error: "signature_mismatch" };
}

/**
 * Mapeia evento Resend → audit_log (sem migration; correlação resend_id→usuario_id best-effort).
 * @param {object} pool
 * @param {{type:string, data?:object}} event
 * @returns {Promise<{ok:true, action:string, resendId:string|null}>}
 */
export async function handleResendEvent(pool, event) {
  const type = (event && event.type) || "";
  const data = (event && event.data) || {};
  const resendId = data.email_id || data.id || null;
  const toRaw = data.to;
  const to = Array.isArray(toRaw) ? toRaw[0] : (toRaw || null);
  const action = EVENT_ACTIONS[type] || "notify_event";
  const resultado = /bounced|failed|complained/.test(type) ? "falha" : "ok";
  let actorId = null;
  if (resendId && pool && typeof pool.query === "function") {
    try {
      const { rows } = await pool.query("select usuario_id from notification_outbox where resend_id = $1 limit 1", [resendId]);
      actorId = rows[0] ? rows[0].usuario_id : null;
    } catch { /* correlação best-effort */ }
  }
  if (pool && typeof pool.query === "function") {
    try {
      await pool.query(
        "insert into audit_log (attempt_id, actor_usuario_id, action, target_usuario_id, target_email, resultado, motivo, detalhe, ip, user_agent, dispositivo, sistema) values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)",
        [crypto.randomUUID(), actorId, action, null, to, resultado, type, resendId ? JSON.stringify({ resend_id: resendId, event: type }) : null, null, null, null, null]
      );
    } catch (e) { console.error("[webhook] audit falhou:", e.message); }
  }
  return { ok: true, action, resendId };
}
