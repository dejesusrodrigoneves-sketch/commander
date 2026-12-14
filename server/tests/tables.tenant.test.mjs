import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { loadConfig } from "../src/config.js";
import { createApp } from "../src/app.js";
import { createTablesService } from "../src/services/tables.js";
import { createCashService } from "../src/services/cash.js";
import { createRedisClient, resetRedisClient, saveSession } from "../src/auth/store.js";
import { makeSessionData } from "../src/auth/session.js";

// ---- ambiente de teste (sem Redis real, sem Postgres real) ----
const HEX64 = "0123456789abcdef".repeat(4);
process.env.ENCRYPTION_KEY = HEX64;
const ORIGINAL_KEY = process.env.ORIGINAL_ENCRYPTION_KEY_FOR_TEST;

const env = {
  DATABASE_URL: "postgres://u:p@localhost:5432/db",
  SUPABASE_URL: "https://xyz.supabase.co",
  SUPABASE_SERVICE_ROLE_KEY: "k",
  SUPABASE_ANON_KEY: "anon",
  ENCRYPTION_KEY: HEX64,
  REDIS_URL: "redis://localhost:6379",
  SESSION_SECRET: "sessao_secreta_teste_12345678901234567890"
};

const EMP_A = "aaaaaaaa-0000-0000-0000-000000000001";
const EMP_B = "bbbbbbbb-0000-0000-0000-000000000002";

// Mock do ioredis (mesmo padrão de tests/auth/store.test.mjs)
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

// Fake pool para withTx (begin/commit/rollback)
function fakePool() {
  return {
    query: async () => ({ rows: [] }),
    connect: async () => ({ query: async () => ({ rows: [] }), release() {} })
  };
}

// Repos de mesas com unicidade POR EMPRESA (simula a constraint da 0009)
function makeTablesRepos() {
  const store = [];
  let seq = 0;
  const calls = { create: [] };
  return {
    store,
    calls,
    list: async (db, empresaId) => ({
      rows: store.filter(t => t.empresa_id === empresaId).map(t => ({ ...t, open_order_id: null, open_total: 0, open_items: 0 }))
    }),
    getById: async (db, id, empresaId) => ({ rows: store.filter(t => t.id === id && t.empresa_id === empresaId) }),
    lockById: async (db, id, empresaId) => ({ rows: store.filter(t => t.id === id && t.empresa_id === empresaId) }),
    create: async (db, number, label, empresaId) => {
      calls.create.push({ number, empresaId });
      if (store.some(t => t.number === number && t.empresa_id === empresaId)) {
        throw Object.assign(new Error("duplicate key value violates unique constraint"), {
          code: "23505",
          constraint: "dining_tables_number_empresa_unique"
        });
      }
      const row = { id: "t-" + (++seq), number, label, empresa_id: empresaId };
      store.push(row);
      return { rows: [row] };
    },
    remove: async () => ({ rowCount: 1, rows: [] }),
    hasOpenOrder: async () => ({ rowCount: 0 })
  };
}

// Repos de caixa com caixa-aberto único POR EMPRESA (simula a 0009)
function makeCashRepos() {
  const store = [];
  let seq = 0;
  return {
    getOpen: async (db, empresaId) => ({ rows: store.filter(r => r.status === "open" && r.empresa_id === empresaId) }),
    lockOpen: async (db, empresaId) => ({ rows: store.filter(r => r.status === "open" && r.empresa_id === empresaId) }),
    getById: async () => ({ rows: [] }),
    create: async (db, openingAmount, empresaId) => {
      const row = { id: "c-" + (++seq), status: "open", opening_amount: openingAmount, opened_at: new Date().toISOString(), empresa_id: empresaId };
      store.push(row);
      return { rows: [row] };
    },
    close: async () => ({ rows: [] }),
    list: async () => ({ rows: [] }),
    movements: { create: async () => ({ rows: [] }), list: async () => ({ rows: [] }) }
  };
}

async function makeApp({ tablesRepos, cashRepos }) {
  return createApp({
    config: loadConfig(env),
    pool: fakePool(),
    storage: null,
    services: {
      tables: createTablesService({ pool: fakePool(), repos: { tables: tablesRepos } }),
      cash: createCashService({ pool: fakePool(), repos: { cash: cashRepos } })
    },
    auth: { supabase: {}, redis: {} }
  });
}

async function sessionFor({ userId, email, empresaId, role }) {
  // app.close() em testes anteriores dispara onClose -> resetRedisClient,
  // então garante o client do store antes de salvar sessão (idempotente).
  createRedisClient("redis://localhost:6379", { client: makeMockClient() });
  const sessionId = "sess-" + userId;
  await saveSession(sessionId, makeSessionData(userId, email, "Nome " + userId, empresaId, role, "at", "rt", 3600, true), 3600);
  return sessionId;
}

function cookie(sessionId) {
  return { headers: { cookie: "session=" + sessionId } };
}

before(() => {
  createRedisClient("redis://localhost:6379", { client: makeMockClient() });
});

after(() => {
  resetRedisClient({ close: false });
});

test("1. mesa criada recebe empresaId do usuário e aparece no GET da própria empresa", async () => {
  const tablesRepos = makeTablesRepos();
  const app = await makeApp({ tablesRepos });
  const sessA = await sessionFor({ userId: "u-a", email: "a@x.com", empresaId: EMP_A, role: "admin" });
  const post = await app.inject({ method: "POST", url: "/api/tables", payload: { number: 1 }, ...cookie(sessA) });
  assert.equal(post.statusCode, 201, post.body);
  assert.equal(tablesRepos.calls.create[0].empresaId, EMP_A, "empresaId deve ser propagado para o repos");
  const get = await app.inject({ method: "GET", url: "/api/tables", ...cookie(sessA) });
  assert.equal(get.statusCode, 200);
  assert.equal(get.json().length, 1);
  assert.equal(get.json()[0].number, 1);
  await app.close();
});

test("2. mesa duplicada na MESMA empresa retorna 409 table_number_taken", async () => {
  const tablesRepos = makeTablesRepos();
  const app = await makeApp({ tablesRepos });
  const sessA = await sessionFor({ userId: "u-a2", email: "a2@x.com", empresaId: EMP_A, role: "admin" });
  await app.inject({ method: "POST", url: "/api/tables", payload: { number: 1 }, ...cookie(sessA) });
  const dup = await app.inject({ method: "POST", url: "/api/tables", payload: { number: 1 }, ...cookie(sessA) });
  assert.equal(dup.statusCode, 409);
  assert.equal(dup.json().error.code, "table_number_taken");
  await app.close();
});

test("3. empresa DIFERENTE pode criar a mesma mesa 1 (cross-tenant permitido)", async () => {
  const tablesRepos = makeTablesRepos();
  const app = await makeApp({ tablesRepos });
  const sessA = await sessionFor({ userId: "u-a3", email: "a3@x.com", empresaId: EMP_A, role: "admin" });
  const sessB = await sessionFor({ userId: "u-b3", email: "b3@x.com", empresaId: EMP_B, role: "admin" });
  const a = await app.inject({ method: "POST", url: "/api/tables", payload: { number: 1 }, ...cookie(sessA) });
  assert.equal(a.statusCode, 201, a.body);
  const b = await app.inject({ method: "POST", url: "/api/tables", payload: { number: 1 }, ...cookie(sessB) });
  assert.equal(b.statusCode, 201, b.body);
  await app.close();
});

test("4. GET de cada empresa só enxerga as mesas dela", async () => {
  const tablesRepos = makeTablesRepos();
  const app = await makeApp({ tablesRepos });
  const sessA = await sessionFor({ userId: "u-a4", email: "a4@x.com", empresaId: EMP_A, role: "admin" });
  const sessB = await sessionFor({ userId: "u-b4", email: "b4@x.com", empresaId: EMP_B, role: "admin" });
  await app.inject({ method: "POST", url: "/api/tables", payload: { number: 1 }, ...cookie(sessA) });
  await app.inject({ method: "POST", url: "/api/tables", payload: { number: 2 }, ...cookie(sessB) });
  const a = await app.inject({ method: "GET", url: "/api/tables", ...cookie(sessA) });
  assert.deepEqual(a.json().map(t => t.number), [1]);
  const b = await app.inject({ method: "GET", url: "/api/tables", ...cookie(sessB) });
  assert.deepEqual(b.json().map(t => t.number), [2]);
  await app.close();
});

test("5. requisição sem cookie retorna 401 unauthenticated", async () => {
  const app = await makeApp({ tablesRepos: makeTablesRepos() });
  const res = await app.inject({ method: "GET", url: "/api/tables" });
  assert.equal(res.statusCode, 401);
  assert.equal(res.json().error.code, "unauthenticated");
  await app.close();
});

test("6. funcionário SEM empresa vinculada recebe 403 empresa_nao_vinculada (fecha vazamento)", async () => {
  const app = await makeApp({ tablesRepos: makeTablesRepos() });
  const sess = await sessionFor({ userId: "u-sem", email: "sem@x.com", empresaId: null, role: "funcionario" });
  const res = await app.inject({ method: "GET", url: "/api/tables", ...cookie(sess) });
  assert.equal(res.statusCode, 403, res.body);
  assert.equal(res.json().error.code, "empresa_nao_vinculada");
  await app.close();
});

test("7. caixa: A e B abrem simultaneamente; duplicata na mesma empresa retorna 409", async () => {
  const cashRepos = makeCashRepos();
  const app = await makeApp({ tablesRepos: makeTablesRepos(), cashRepos });
  const sessA = await sessionFor({ userId: "u-a7", email: "a7@x.com", empresaId: EMP_A, role: "admin" });
  const sessB = await sessionFor({ userId: "u-b7", email: "b7@x.com", empresaId: EMP_B, role: "admin" });
  const a = await app.inject({ method: "POST", url: "/api/cash/open", payload: { openingAmount: 100 }, ...cookie(sessA) });
  assert.equal(a.statusCode, 201, a.body);
  const b = await app.inject({ method: "POST", url: "/api/cash/open", payload: { openingAmount: 50 }, ...cookie(sessB) });
  assert.equal(b.statusCode, 201, b.body);
  const b2 = await app.inject({ method: "POST", url: "/api/cash/open", payload: { openingAmount: 10 }, ...cookie(sessB) });
  assert.equal(b2.statusCode, 409);
  assert.equal(b2.json().error.code, "cash_already_open");
  await app.close();
});
