import { test, after } from "node:test";
import assert from "node:assert/strict";
import { loadConfig } from "../src/config.js";
import { createApp } from "../src/app.js";
import { createRedisClient, resetRedisClient, saveSession } from "../src/auth/store.js";
import { makeSessionData } from "../src/auth/session.js";

// Prova do fix do requireMFA: antes era factory usada bare (no-op) e mfa/enable|disable
// nunca bloqueavam. Agora mfaVerified=false deve receber 403 mfa_required.

const HEX64 = "0123456789abcdef".repeat(4);
process.env.ENCRYPTION_KEY = HEX64;

const env = {
  DATABASE_URL: "postgres://u:p@localhost:5432/db",
  SUPABASE_URL: "https://xyz.supabase.co",
  SUPABASE_SERVICE_ROLE_KEY: "k",
  SUPABASE_ANON_KEY: "anon",
  ENCRYPTION_KEY: HEX64,
  REDIS_URL: "redis://localhost:6379",
  SESSION_SECRET: "sessao_secreta_teste_12345678901234567890"
};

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

function fakePool() {
  return {
    query: async () => ({ rows: [] }),
    connect: async () => ({ query: async () => ({ rows: [] }), release() {} })
  };
}

async function makeApp() {
  return createApp({
    config: loadConfig(env),
    pool: fakePool(),
    storage: null,
    services: {},
    auth: { supabase: {}, redis: {} }
  });
}

async function sessionFor({ userId, role, mfaVerified }) {
  createRedisClient("redis://localhost:6379", { client: makeMockClient() });
  const sessionId = "sess-mfa-" + userId + "-" + String(mfaVerified);
  await saveSession(sessionId, makeSessionData(userId, userId + "@x.com", "Nome " + userId, null, role, "at", "rt", 3600, mfaVerified), 3600);
  return sessionId;
}

function cookie(sessionId) {
  return { headers: { cookie: "session=" + sessionId } };
}

after(() => resetRedisClient({ close: false }));

test("admin com mfaVerified=true acessa mfa/enable", async () => {
  const app = await makeApp();
  const sess = await sessionFor({ userId: "adm-ok", role: "admin", mfaVerified: true });
  const res = await app.inject({ method: "POST", url: "/api/auth/mfa/enable", ...cookie(sess) });
  assert.equal(res.statusCode, 200, res.body);
  await app.close();
});

test("admin com mfaVerified=false recebe 403 mfa_required (fix do no-op)", async () => {
  const app = await makeApp();
  const sess = await sessionFor({ userId: "adm-no", role: "admin", mfaVerified: false });
  const res = await app.inject({ method: "POST", url: "/api/auth/mfa/enable", ...cookie(sess) });
  assert.equal(res.statusCode, 403, res.body);
  assert.equal(res.json().error.code, "mfa_required");
  await app.close();
});

test("funcionário pode habilitar MFA (spec não exige admin-only)", async () => {
  const app = await makeApp();
  const sess = await sessionFor({ userId: "fun", role: "funcionario", mfaVerified: true });
  const res = await app.inject({ method: "POST", url: "/api/auth/mfa/enable", ...cookie(sess) });
  assert.equal(res.statusCode, 200, res.body);
  assert.ok(res.json().secret, "deve retornar secret");
  await app.close();
});
