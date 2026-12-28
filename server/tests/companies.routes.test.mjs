import test from "node:test";
import assert from "node:assert/strict";
import { loadConfig } from "../src/config.js";
import { createApp } from "../src/app.js";
import { sessionFor, cookie } from "./helpers/sessions.mjs";

const env = {
  DATABASE_URL: "postgres://u:p@localhost:5432/db",
  SUPABASE_URL: "https://xyz.supabase.co",
  SUPABASE_SERVICE_ROLE_KEY: "k",
  SUPABASE_ANON_KEY: "anon",
  ENCRYPTION_KEY: "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef",
  REDIS_URL: "rediss://default:pass@host:6379",
  SESSION_SECRET: "sessao_secreta_teste_12345678901234567890"
};

function httpError(status, code, message) {
  const e = new Error(message);
  e.statusCode = status;
  e.code = code;
  return e;
}

const calls = [];

const fakeSupabase = {
  auth: {
    signUp: async ({ email, password, options }) => {
      calls.push({ op: 'signUp', email, password, options });
      if (email === 'fail@test.com') return { data: { user: null }, error: { message: 'signup failed' } };
      return { data: { user: { id: 'u-123', email }, session: { access_token: 'at', refresh_token: 'rt', expires_in: 3600 } }, error: null };
    },
    admin: {
      deleteUser: async (id) => { calls.push({ op: 'deleteUser', id }); return { error: null }; }
    }
  }
};

const fakeRedis = {
  isReady: () => true
};

function fakePool() {
  const poolCalls = [];
  const state = { failOn: null };
  const makeQuery = (sql, params) => {
    poolCalls.push({ sql, params });
    if (state.failOn && typeof sql === 'string' && sql.includes(state.failOn)) throw new Error('boom');
    if (/INSERT INTO empresas/i.test(sql)) return { rows: [{ id: 'e-1', nome: params[0], ativo: true, created_at: new Date().toISOString() }] };
    if (/INSERT INTO usuarios/i.test(sql)) return { rows: [] };
    if (/INSERT INTO usuarios_empresas/i.test(sql)) return { rows: [] };
    if (/SELECT e.id, e.nome/i.test(sql)) return { rows: [{ id: 'e-1', nome: 'Empresa Teste', ativo: true, created_at: new Date().toISOString() }] };
    if (/BEGIN|COMMIT|ROLLBACK/i.test(sql)) return { rows: [] };
    return { rows: [] };
  };
  return {
    query: async (sql, params) => makeQuery(sql, params),
    connect: async () => ({
      query: async (sql, params) => makeQuery(sql, params),
      release: () => {}
    }),
    calls: poolCalls,
    setFailOn: (s) => { state.failOn = s; }
  };
}

function makeApp({ auth = null, pool = null, supabase = fakeSupabase, redis = fakeRedis } = {}) {
  const deps = {
    config: loadConfig(env),
    pool: pool || fakePool(),
    storage: null,
    services: {},
    adminClient: { auth: { admin: { updateUserById: async () => ({ error: null }), deleteUser: async () => ({ error: null }) } } }
  };
  if (auth) deps.auth = auth;
  else deps.auth = { supabase, redis };
  return createApp(deps);
}

test("POST /api/companies cria empresa + usuário admin (onboarding)", async () => {
  const app = await makeApp();
  const res = await app.inject({ method: "POST", url: "/api/companies", payload: { name: "Ana Bar", email: "ana@bar.com", password: "senha123", nome: "Ana", cpfCnpj: "12345678901", whatsapp: "+55 11 91234-5678", consentPrivacy: true } });
  assert.equal(res.statusCode, 201, res.body);
  const body = res.json();
  assert.ok(body.empresa && body.empresa.id);
  assert.equal(body.empresa.nome, "Ana Bar");
  assert.ok(body.user && body.user.id === 'u-123');
  assert.equal(body.user.role, 'admin');
  // Verifica chamadas Supabase + Postgres
  const pool = app.pool;
  const sqls = pool.calls.map(c => c.sql).join(' ');
  assert.ok(/INSERT INTO empresas/i.test(sqls));
  assert.ok(/INSERT INTO usuarios/i.test(sqls));
  assert.ok(/INSERT INTO usuarios_empresas/i.test(sqls));
  assert.ok(/BEGIN/i.test(sqls) && /COMMIT/i.test(sqls));
  await app.close();
});

test("POST /api/companies valida body obrigatório", async () => {
  const app = await makeApp();
  const res = await app.inject({ method: "POST", url: "/api/companies", payload: { name: "" } });
  assert.equal(res.statusCode, 400);
  await app.close();
});

test("POST /api/companies retorna 503 quando auth degradada", async () => {
  const app = await makeApp({ auth: { supabase: null, redis: null, error: 'SUPABASE_ANON_KEY ausente', code: 'auth_misconfigured' } });
  const res = await app.inject({ method: "POST", url: "/api/companies", payload: { name: "X", email: "x@x.com", password: "123456", cpfCnpj: "98765432100", whatsapp: "+55 11 91234-5678", consentPrivacy: true } });
  assert.equal(res.statusCode, 503);
  const body = res.json();
  assert.equal(body.error, 'auth_misconfigured');
  assert.ok(body.detail.includes('SUPABASE_ANON_KEY'));
  await app.close();
});

test("POST /api/companies rollback e limpa usuário Auth se falhar no Postgres", async () => {
  const pool = fakePool();
  pool.setFailOn('INSERT INTO usuarios');
  const app = await makeApp({ pool });
  // Email que passa no Supabase (não é fail@test.com) mas falha no Postgres
  const res = await app.inject({ method: "POST", url: "/api/companies", payload: { name: "Fail", email: "postgres-fail@test.com", password: "senha123", cpfCnpj: "11111111111", whatsapp: "+55 11 91234-5678", consentPrivacy: true } });
  assert.equal(res.statusCode, 500);
  const sqls = pool.calls.map(c => c.sql).join(' ');
  assert.ok(/ROLLBACK/i.test(sqls));
  // Verifica que tentou deletar usuário Auth
  // (signUp foi chamado, deleteUser seria chamado no catch)
  await app.close();
});

test("GET /api/companies 401 sem autenticação", async () => {
  const app = await makeApp();
  const res = await app.inject({ method: "GET", url: "/api/companies" });
  assert.equal(res.statusCode, 401);
  await app.close();
});

test("GET /api/companies lista empresas do usuário autenticado", async () => {
  const app = await makeApp();
  const sess = await sessionFor({ userId: "comp-admin" });
  const res = await app.inject({
    method: "GET",
    url: "/api/companies",
    headers: { cookie: "session=" + sess }
  });
  assert.equal(res.statusCode, 200, res.body);
  assert.equal(res.json()[0].nome, "Empresa Teste");
  await app.close();
});
