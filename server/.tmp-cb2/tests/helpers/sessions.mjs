// Helper de sessão para testes de rotas autenticadas (BFF).
// Recria o client do store sob demanda (app.close() de testes anteriores
// dispara onClose -> resetRedisClient quando deps.auth.redis é truthy).
import { createRedisClient, saveSession } from "../../src/auth/store.js?v=cb2";
import { makeSessionData } from "../../src/auth/session.js?v=cb2";

const HEX64 = "0123456789abcdef".repeat(4);
if (!process.env.ENCRYPTION_KEY) process.env.ENCRYPTION_KEY = HEX64;

export const TEST_EMPRESA_ID = "eeeeeeee-0000-0000-0000-000000000001";

function makeMockClient() {
  const kv = new Map();
  const hash = new Map();
  const ttls = new Map();
  return {
    status: "ready",
    on() { return this; },
    async connect() { return "OK"; },
    disconnect() { this.status = "end"; },
    async set(chave, valor, opts) { kv.set(chave, valor); if (opts && opts.EX) ttls.set(chave, opts.EX); return "OK"; },
    async get(chave) { return kv.has(chave) ? kv.get(chave) : null; },
    async hset(chave, campos) {
      const atual = hash.get(chave) || {};
      for (const [campo, valor] of Object.entries(campos)) atual[campo] = String(valor);
      hash.set(chave, atual);
      return 1;
    },
    async hgetall(chave) { return hash.get(chave) || {}; },
    async del(...chaves) { let n = 0; for (const c of chaves) { if (kv.delete(c)) n += 1; if (hash.delete(c)) n += 1; } return n; },
    async exists(chave) { return kv.has(chave) ? 1 : 0; },
    async expire(chave, ttl) { ttls.set(chave, ttl); return kv.has(chave) || hash.has(chave) ? 1 : 0; }
  };
}

export function setupStore() {
  createRedisClient("redis://localhost:6379", { client: makeMockClient() });
}

export async function sessionFor({ userId = "r-admin", email = null, nome = null, empresaId = TEST_EMPRESA_ID, role = "admin", mfaVerified = true } = {}) {
  setupStore();
  const sessionId = "sess-" + userId;
  await saveSession(sessionId, makeSessionData(userId, email || userId + "@test.com", nome || ("Nome " + userId), empresaId, role, "at", "rt", 3600, mfaVerified), 3600);
  return sessionId;
}

export function cookie(sessionId) {
  return { headers: { cookie: "session=" + sessionId } };
}
