// server/src/notify/outbox.js — outbox transacional de alertas de segurança (spec v2 §7/D10/D10b/D17).
// - enqueue: MESMA transação do evento; idempotência por idempotency_key (UNIQUE).
// - processOnce: advisory lock (padrão billing/job.js:8,26,123); retry backoff 1m/5m/15m/1h/6h máx 5;
//   resend_id gravado; sem RESEND_API_KEY ⇒ backlog pending + audit notify_backlog (login nunca bloqueia).
// - purgeOnce: retenção LGPD (D17) — sent>30d, recovery usados>90d, tokens>24d, devices>30d, access_events>retention.
import crypto from "node:crypto";
import { renderSecurityAccessEmail } from "./template.js";

// Locks advisory distintos do BILLING_JOB_LOCK_KEY (7263847263).
export const SECURITY_OUTBOX_LOCK_KEY = 7263847301;
export const SECURITY_PURGE_LOCK_KEY = 7263847302;

// Backoff por falha: 1m, 5m, 15m, 1h, 6h (spec D10). attempts máximos = 5.
export const BACKOFF_MS = [60_000, 300_000, 900_000, 3_600_000, 21_600_000];
export const MAX_ATTEMPTS = 5;

const DAY_MS = 86_400_000;

/**
 * Enfileira uma notificação. Chamar NA MESMA transação do evento de origem.
 * Idempotente: mesma idempotencyKey ⇒ uma única linha (ON CONFLICT DO NOTHING).
 */
export async function enqueue(pool, { tipo, usuarioId, empresaId = null, accessEventId = null, payload, idempotencyKey }) {
  if (!pool) throw new Error("outbox.enqueue: pool ausente");
  if (!idempotencyKey) throw new Error("outbox.enqueue: idempotencyKey obrigatória");
  const { rows } = await pool.query(
    "insert into notification_outbox (tipo, usuario_id, empresa_id, access_event_id, payload, idempotency_key) values ($1,$2,$3,$4,$5,$6) on conflict (idempotency_key) do nothing returning id",
    [tipo, usuarioId, empresaId, accessEventId, JSON.stringify(payload ?? {}), idempotencyKey]
  );
  return { enqueued: rows.length > 0, id: rows[0] ? rows[0].id : null };
}

async function audit(pool, action, { actorId = null, resultado = "ok", motivo = null } = {}) {
  try {
    await pool.query(
      "insert into audit_log (attempt_id, actor_usuario_id, action, target_usuario_id, target_email, resultado, motivo, detalhe, ip, user_agent, dispositivo, sistema) values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)",
      [crypto.randomUUID(), actorId, action, null, null, resultado, motivo, null, null, null, null, null]
    );
  } catch (e) { console.error("[outbox] audit falhou:", e.message); }
}

/**
 * Processa uma leva de notificações vencidas. Nunca lança (fail-soft por item).
 * @param {object} pool
 * @param {{configured:boolean, sendSecurityAccessEmail:Function}} resend
 * @param {{now?:number, limit?:number, timezone?:string}} opts
 */
export async function processOnce(pool, resend, opts = {}) {
  if (!pool) return { skipped: true, reason: "no_pool" };
  const { now = Date.now(), limit = 20, timezone = "America/Sao_Paulo" } = opts;
  const client = await pool.connect();
  let locked = false;
  const out = { sent: 0, failed: 0, backlog: 0, errors: [] };
  try {
    const lockRes = await client.query("select pg_try_advisory_lock($1) as locked", [SECURITY_OUTBOX_LOCK_KEY]);
    locked = Boolean(lockRes.rows[0] && lockRes.rows[0].locked);
    if (!locked) return { skipped: true, reason: "lock" };

    // D10b: sem key configurada ⇒ backlog (pending), audit notify_backlog, nada consome attempts.
    if (!resend || resend.configured !== true) {
      const due = await client.query(
        "select id from notification_outbox where status in ('pending','failed') and attempts < $1 and next_attempt_at <= $2 limit 1",
        [MAX_ATTEMPTS, new Date(now).toISOString()]
      );
      if (due.rows.length > 0) {
        await audit(client, "notify_backlog", { resultado: "backlog", motivo: "RESEND_API_KEY ausente" });
        out.backlog = 1;
      }
      return out;
    }

    const { rows: due } = await client.query(
      "select id, tipo, usuario_id, payload, attempts, idempotency_key from notification_outbox where status in ('pending','failed') and attempts < $1 and next_attempt_at <= $2 order by created_at limit $3",
      [MAX_ATTEMPTS, new Date(now).toISOString(), limit]
    );

    for (const item of due) {
      try {
        const payload = typeof item.payload === "string" ? JSON.parse(item.payload) : item.payload ?? {};
        const { subject, html, text } = renderSecurityAccessEmail({
          nome: payload.nome,
          dataHoraIso: payload.dataHoraIso || new Date(now).toISOString(),
          timezone,
          acesso: payload.acesso || {},
          contaSem2FA: Boolean(payload.contaSem2FA),
          incidentUrl: payload.incidentUrl || null,
        });
        const res = await resend.sendSecurityAccessEmail({ to: payload.email, subject, html, text, idempotencyKey: item.idempotency_key });
        if (res && res.id) {
          await client.query(
            "update notification_outbox set status = 'sent', resend_id = $2, sent_at = now(), last_error = null where id = $1",
            [item.id, res.id]
          );
          await audit(client, "notify_sent", { actorId: item.usuario_id });
          out.sent++;
        } else {
          const attempts = item.attempts + 1;
          const delay = BACKOFF_MS[Math.min(attempts - 1, BACKOFF_MS.length - 1)];
          await client.query(
            "update notification_outbox set status = 'failed', attempts = $2, last_error = $3, next_attempt_at = $4 where id = $1",
            [item.id, attempts, (res && res.error) || "send_failed", new Date(now + (attempts >= MAX_ATTEMPTS ? 3650 * DAY_MS : delay)).toISOString()]
          );
          await audit(client, "notify_failed", { actorId: item.usuario_id, resultado: "falha", motivo: (res && res.error) || "send_failed" });
          out.failed++;
        }
      } catch (e) {
        out.errors.push({ id: item.id, message: e.message });
        try {
          await client.query(
            "update notification_outbox set attempts = attempts + 1, last_error = $2, next_attempt_at = $3 where id = $1",
            [item.id, e.message, new Date(now + 60_000).toISOString()]
          );
        } catch { /* best-effort */ }
      }
    }
    return out;
  } finally {
    if (locked) {
      try { await client.query("select pg_advisory_unlock($1)", [SECURITY_OUTBOX_LOCK_KEY]); } catch { /* best-effort */ }
    }
    client.release();
  }
}

/**
 * Purge de retenção LGPD (D17). Remove SOMENTE o elegível:
 * - notification_outbox sent há > 30 dias
 * - totp_recovery_codes usados há > 90 dias
 * - security_action_tokens expirados/usados há > 24 dias
 * - trusted_devices revogados/expirados há > 30 dias
 * - access_events com mais de SECURITY_RETENTION_DAYS (default 365)
 */
export async function purgeOnce(pool, opts = {}) {
  if (!pool) return { skipped: true, reason: "no_pool" };
  const { now = Date.now(), retentionDays = 365 } = opts;
  const client = await pool.connect();
  let locked = false;
  const out = { outbox: 0, recovery: 0, tokens: 0, devices: 0, accessEvents: 0 };
  try {
    const lockRes = await client.query("select pg_try_advisory_lock($1) as locked", [SECURITY_PURGE_LOCK_KEY]);
    locked = Boolean(lockRes.rows[0] && lockRes.rows[0].locked);
    if (!locked) return { skipped: true, reason: "lock" };

    const cutoff = (days) => new Date(now - days * DAY_MS).toISOString();
    const run = async (sql, params) => {
      const r = await client.query(sql, params);
      return r.rowCount ?? r.rows?.length ?? 0;
    };
    out.outbox = await run("delete from notification_outbox where status = 'sent' and sent_at is not null and sent_at < $1", [cutoff(30)]);
    out.recovery = await run("delete from totp_recovery_codes where used_at is not null and used_at < $1", [cutoff(90)]);
    out.tokens = await run("delete from security_action_tokens where expires_at < $1 or (used_at is not null and used_at < $1)", [cutoff(24)]);
    out.devices = await run("delete from trusted_devices where (revogado_em is not null and revogado_em < $1) or (revogado_em is null and expira_em < $1)", [cutoff(30)]);
    out.accessEvents = await run("delete from access_events where created_at < $1", [cutoff(retentionDays)]);
    return out;
  } finally {
    if (locked) {
      try { await client.query("select pg_advisory_unlock($1)", [SECURITY_PURGE_LOCK_KEY]); } catch { /* best-effort */ }
    }
    client.release();
  }
}
