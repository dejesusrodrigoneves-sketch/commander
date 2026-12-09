import test from "node:test";
import assert from "node:assert/strict";
import { createApp } from "../../src/app.js";
import { loadConfig } from "../../src/config.js";

// Reproduz cenários REAIS do log de deploy da Railway. O objetivo é provar que nada
// disso derruba o processo no boot (era a causa do loop de deploy ~10x via ON_FAILURE):
// a API sobe, /api/health responde 200 e /api/health/strict aponta o problema.

const base = {
  DATABASE_URL: "postgres://u:p@localhost:5432/db",
  SUPABASE_URL: "https://xyz.supabase.co",
  SUPABASE_SERVICE_ROLE_KEY: "service-key"
};
const HEX64 = "7".repeat(64);
const q = (v) => '"' + v + '"'; // simula o painel da Railway: valor injetado CRU, com aspas

test("boot NÃO morre com ENCRYPTION_KEY entre aspas (66 chars) e variáveis quotadas", async () => {
  const cfg = loadConfig({
    ...base,
    SUPABASE_ANON_KEY: "anon-key",
    ENCRYPTION_KEY: q(HEX64),
    SESSION_SECRET: q("segredo-de-sessao"),
    PORT: q("3000"),
    ALLOWED_ORIGINS: q("https://app.pages.dev")
  });
  assert.equal(cfg.port, 3000, "PORT quotado deve ser coagido para numero");
  assert.equal(cfg.encryptionKey, HEX64, "aspas devem ser removidas da ENCRYPTION_KEY");
  assert.equal(cfg.sessionSecret, "segredo-de-sessao");
  assert.deepEqual(cfg.allowedOrigins, ["https://app.pages.dev"]);

  const app = await createApp({ config: cfg }); // não pode jogar (era crash #3)
  const health = await app.inject({ method: "GET", url: "/api/health" });
  assert.equal(health.statusCode, 200);
  const strict = await app.inject({ method: "GET", url: "/api/health/strict" });
  assert.equal(strict.statusCode, 503, "sem REDIS_URL o serviço está degradado");
  await app.close();
});

test("SUPABASE_ANON_KEY ausente: boot ok, /api/auth responde 503 com diagnóstico (crash #2)", async () => {
  const cfg = loadConfig({ ...base, ENCRYPTION_KEY: HEX64 });
  assert.equal(cfg.authConfigured, false);
  assert.ok(cfg.authProblems.some((p) => /SUPABASE_ANON_KEY/.test(p)), "detalhe: " + JSON.stringify(cfg.authProblems));

  const app = await createApp({ config: cfg });
  const login = await app.inject({ method: "POST", url: "/api/auth/login", payload: { email: "a@b.c", password: "x" } });
  assert.equal(login.statusCode, 503, "rota de auth deve degradar para 503, nao derrubar o boot");
  const body = login.json();
  assert.equal(body.error, "auth_misconfigured");
  assert.match(body.detail, /SUPABASE_ANON_KEY/);
  assert.equal(body.service, "auth");
  await app.close();
});

test("REDIS_URL malformada (sem @, formato real do .env) não derruba o boot (crash #4)", async () => {
  const cfg = loadConfig({
    ...base,
    SUPABASE_ANON_KEY: "anon-key",
    ENCRYPTION_KEY: HEX64,
    REDIS_URL: "rediss://default:senha-sem-arroba-nem-host-0000000000000000000000000000000000000000000000000000"
  });
  assert.equal(cfg.authConfigured, false);
  assert.ok(cfg.authProblems.some((p) => /REDIS_URL/.test(p)), "detalhe: " + JSON.stringify(cfg.authProblems));

  const app = await createApp({ config: cfg });
  const health = await app.inject({ method: "GET", url: "/api/health" });
  assert.equal(health.statusCode, 200);
  const body = health.json();
  assert.equal(body.status, "degraded");
  assert.equal(body.auth.configured, false);
  assert.match(body.auth.error, /REDIS_URL/);
  const strict = await app.inject({ method: "GET", url: "/api/health/strict" });
  assert.equal(strict.statusCode, 503);
  await app.close();
});

test("auth configurada (clientes injetados): health ok, strict 200 e /api/auth/me responde 401", async () => {
  const cfg = loadConfig({
    ...base,
    SUPABASE_ANON_KEY: "anon-key",
    ENCRYPTION_KEY: HEX64,
    REDIS_URL: "rediss://default:senha@exemplo.upstash.io:6379"
  });
  assert.equal(cfg.authConfigured, true, JSON.stringify(cfg.authProblems));

  const fakeAuth = {
    supabase: { auth: { getUser: async () => ({ data: { user: null }, error: new Error("sem sessao") }) } },
    redis: { status: "ready" }
  };
  const app = await createApp({ config: cfg, auth: fakeAuth });
  const strict = await app.inject({ method: "GET", url: "/api/health/strict" });
  assert.equal(strict.statusCode, 200, JSON.stringify(strict.json()));
  assert.equal(strict.json().auth.configured, true);

  const me = await app.inject({ method: "GET", url: "/api/auth/me" });
  assert.equal(me.statusCode, 401, "com auth ativa a rota existe e exige sessao (nao 503)");
  await app.close();
});

test("migrações com erro aparecem no health (o 42601 ficava invisível)", async () => {
  const cfg = loadConfig({ ...base, SUPABASE_ANON_KEY: "anon-key", ENCRYPTION_KEY: HEX64, REDIS_URL: "rediss://default:senha@exemplo.upstash.io:6379" });
  const fakeAuth = { supabase: { auth: {} }, redis: { status: "ready" } };
  const app = await createApp({
    config: cfg,
    auth: fakeAuth,
    migrations: { applied: null, error: { code: "42601", message: 'syntax error at or near "NOT"' } }
  });
  const res = await app.inject({ method: "GET", url: "/api/health" });
  assert.equal(res.statusCode, 200);
  const body = res.json();
  assert.equal(body.status, "degraded");
  assert.deepEqual(body.migrations, { applied: [], error: { code: "42601", message: 'syntax error at or near "NOT"' } });
  assert.ok(body.problems.some((p) => /42601/.test(p)));
  const strict = await app.inject({ method: "GET", url: "/api/health/strict" });
  assert.equal(strict.statusCode, 503);
  await app.close();
});
