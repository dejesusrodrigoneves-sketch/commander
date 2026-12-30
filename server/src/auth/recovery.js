// server/src/auth/recovery.js — códigos de recuperação (spec v2 D7/D16).
// Hash SHA-256 apenas; uso único; regeneração invalida os não-usados; comparação timing-safe.
import crypto from "node:crypto";
import { timingSafeEquals } from "../utils/timing.js";

export const RECOVERY_CODE_COUNT = 10;

function normalize(code) {
  return String(code || "").toUpperCase().replace(/[^A-Z0-9]/g, "");
}

function hash(code) {
  return crypto.createHash("sha256").update(normalize(code)).digest("hex");
}

function randomCode() {
  return crypto.randomBytes(5).toString("hex").toUpperCase().replace(/(.{5})/, "$1-");
}

// Retorna os códigos em plaintext UMA única vez (spec D7).
export async function generate(pool, usuarioId, n = RECOVERY_CODE_COUNT) {
  const codes = [];
  const seen = new Set();
  for (let i = 0; i < n; i++) {
    let code = randomCode();
    while (seen.has(hash(code))) code = randomCode();
    seen.add(hash(code));
    codes.push(code);
    await pool.query(
      "insert into totp_recovery_codes (usuario_id, code_hash) values ($1, $2)",
      [usuarioId, hash(code)]
    );
  }
  return { codes };
}

export async function consume(pool, usuarioId, code) {
  const h = hash(code);
  const { rows } = await pool.query(
    "select id, usuario_id, code_hash, used_at from totp_recovery_codes where code_hash = $1",
    [h]
  );
  const row = rows[0];
  if (!row) return { ok: false, reason: "invalid" };
  if (!timingSafeEquals(row.code_hash, h)) return { ok: false, reason: "invalid" };
  if (row.usuario_id !== usuarioId) return { ok: false, reason: "invalid" };
  if (row.used_at) return { ok: false, reason: "used" };
  await pool.query("update totp_recovery_codes set used_at = now() where id = $1", [row.id]);
  return { ok: true };
}

// Regeneração invalida os códigos NÃO usados (os usados já são inválidos).
export async function regenerate(pool, usuarioId, n = RECOVERY_CODE_COUNT) {
  await pool.query("delete from totp_recovery_codes where usuario_id = $1 and used_at is null", [usuarioId]);
  return generate(pool, usuarioId, n);
}
