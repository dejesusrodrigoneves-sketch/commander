// server/src/auth/devices.js — dispositivo confiável 24h (spec v2 D4/D5/D16/D24/D25).
// Token 32B base64url emitido UMA vez; hash SHA-256 no banco; comparação timing-safe;
// confiança nasce/muda SOMENTE em validação TOTP (expira_em = now+24h); store fora => fail-closed.
import crypto from "node:crypto";
import { timingSafeEquals } from "../utils/timing.js";
import { deriveDispositivoInfo } from "../domain/useragent.js";

export const TRUST_SECONDS = 24 * 3600;

function hashToken(token) {
  return crypto.createHash("sha256").update(String(token || "")).digest("hex");
}

function defaultName(info) {
  const nav = info.navegador && info.navegador !== "desconhecido" ? info.navegador : "Dispositivo";
  const sis = info.sistema && info.sistema !== "desconhecido" && info.sistema !== "outro" ? info.sistema : null;
  return sis ? nav + " em " + sis : nav;
}

export async function issue(pool, { usuarioId, empresaId = null, ua = null, ip = null, geo = null, nome = null, nowMs = Date.now() }) {
  const token = crypto.randomBytes(32).toString("base64url");
  const info = deriveDispositivoInfo(ua);
  const expira = new Date(nowMs + TRUST_SECONDS * 1000).toISOString();
  const { rows } = await pool.query(
    "insert into trusted_devices (usuario_id, empresa_id, token_hash, nome, sistema, navegador, user_agent, modelo, ip_ultimo, cidade, estado, pais, expira_em, ultima_validacao_totp, ultimo_acesso) values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15) returning id",
    [usuarioId, empresaId, hashToken(token), nome || defaultName(info), info.sistema, info.navegador, ua || null, info.modelo, ip || null, (geo && geo.cidade) || null, (geo && geo.estado) || null, (geo && geo.pais) || null, expira, new Date(nowMs).toISOString(), new Date(nowMs).toISOString()]
  );
  return {
    token,
    device: {
      id: rows[0] && rows[0].id,
      usuario_id: usuarioId, empresa_id: empresaId,
      nome: nome || defaultName(info), sistema: info.sistema, navegador: info.navegador, modelo: info.modelo,
      expira_em: expira
    }
  };
}

export async function verify(pool, token, usuarioId, nowMs = Date.now()) {
  try {
    const h = hashToken(token);
    const { rows } = await pool.query(
      "select id, usuario_id, token_hash, expira_em, revogado_em, status from trusted_devices where token_hash = $1",
      [h]
    );
    const row = rows[0];
    if (!row) return { ok: false, reason: "not_found" };
    if (!timingSafeEquals(row.token_hash, h)) return { ok: false, reason: "not_found" };
    if (row.usuario_id !== usuarioId) return { ok: false, reason: "owner" };
    if (row.status !== "ativo" || row.revogado_em) return { ok: false, reason: "revoked" };
    if (new Date(row.expira_em).getTime() <= nowMs) return { ok: false, reason: "expired" };
    await pool.query("update trusted_devices set ultimo_acesso = now() where id = $1", [row.id]);
    return { ok: true, device: row };
  } catch (err) {
    return { ok: false, reason: "store", error: err.message };
  }
}

export async function revoke(pool, id, usuarioId) {
  const { rows } = await pool.query(
    "update trusted_devices set revogado_em = now(), status = 'revogado' where id = $1 and usuario_id = $2 and revogado_em is null returning id",
    [id, usuarioId]
  );
  return { ok: rows.length > 0 };
}

export async function revokeAll(pool, usuarioId) {
  const { rows } = await pool.query(
    "update trusted_devices set revogado_em = now(), status = 'revogado' where usuario_id = $1 and revogado_em is null returning id",
    [usuarioId]
  );
  return { ok: true, revoked: rows.length };
}

export async function rename(pool, id, usuarioId, nome) {
  const { rows } = await pool.query(
    "update trusted_devices set nome = $2 where id = $1 and usuario_id = $3 returning id",
    [id, nome, usuarioId]
  );
  return { ok: rows.length > 0 };
}
