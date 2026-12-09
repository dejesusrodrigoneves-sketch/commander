import test from "node:test";
import assert from "node:assert/strict";
import { createApp } from "../src/app.js";
import { loadConfig, sanitizeEnvValue, inspectAuthConfig } from "../src/config.js";

const base = {
  DATABASE_URL: "postgres://u:p@localhost:5432/db",
  SUPABASE_URL: "https://xyz.supabase.co",
  SUPABASE_SERVICE_ROLE_KEY: "test-key",
  ALLOWED_ORIGINS: "http://localhost:5173,https://app.pages.dev"
};
const HEX64 = "0123456789abcdef".repeat(4);
const cfgOk = () => loadConfig({ ...base, SUPABASE_ANON_KEY: "anon", ENCRYPTION_KEY: HEX64, REDIS_URL: "rediss://default:senha@exemplo.upstash.io:6379" });
const fakeAuth = { supabase: { auth: {} }, redis: { status: "ready" } };

test("loadConfig rejeita env sem DATABASE_URL", () => {
  assert.throws(() => loadConfig({}), /DATABASE_URL/);
  assert.throws(() => loadConfig({ DATABASE_URL: "x", SUPABASE_URL: "nao-e-url", SUPABASE_SERVICE_ROLE_KEY: "k" }), /SUPABASE_URL/);
});

test("loadConfig aceita env valido com defaults", () => {
  const config = loadConfig(base);
  assert.equal(config.port, 3000);
  assert.equal(config.storageBucket, "product-images");
  assert.deepEqual(config.allowedOrigins, ["http://localhost:5173", "https://app.pages.dev"]);
  assert.equal(config.authConfigured, false, "sem chaves de auth fica degradado, mas nao lanca");
  assert.ok(config.authProblems.includes("SUPABASE_ANON_KEY ausente"));
  assert.ok(config.authProblems.includes("REDIS_URL ausente"));
  assert.ok(config.authProblems.includes("ENCRYPTION_KEY ausente"));
});

test("loadConfig: ALLOWED_ORIGINS ausente vira wildcard", () => {
  const config = loadConfig({ ...base, ALLOWED_ORIGINS: undefined });
  assert.deepEqual(config.allowedOrigins, ["*"]);
});

test("sanitizeEnvValue remove aspas/espacos do valor cru do painel", () => {
  assert.equal(sanitizeEnvValue("  valor  "), "valor");
  assert.equal(sanitizeEnvValue(String.fromCharCode(34) + HEX64 + String.fromCharCode(34)), HEX64);
  assert.equal(sanitizeEnvValue(String.fromCharCode(39) + "segredo" + String.fromCharCode(39)), "segredo");
  assert.equal(sanitizeEnvValue(3000), 3000);
  assert.equal(sanitizeEnvValue(undefined), undefined);
});

test("inspectAuthConfig descreve cada problema de configuracao", () => {
  const problemas = inspectAuthConfig({ supabaseAnonKey: null, redisUrl: "http://errado", encryptionKey: "short" });
  assert.ok(problemas.some((p) => p.includes("SUPABASE_ANON_KEY")));
  assert.ok(problemas.some((p) => p.includes("REDIS_URL inválida")));
  assert.ok(problemas.some((p) => p.includes("exatamente 64")));
  assert.deepEqual(inspectAuthConfig({ supabaseAnonKey: "a", redisUrl: "rediss://default:s@h:6379", encryptionKey: HEX64 }), []);
});

test("GET / expõe os endpoints da API", async () => {
  const app = await createApp({ config: loadConfig(base) });
  const res = await app.inject({ method: "GET", url: "/" });
  assert.equal(res.statusCode, 200);
  const body = res.json();
  assert.equal(body.name, "Commander API");
  assert.equal(body.status, "ok");
  assert.equal(body.endpoints.health, "/api/health");
  assert.equal(body.endpoints.healthStrict, "/api/health/strict");
  assert.equal(body.endpoints.auth, "/api/auth");
  await app.close();
});

test("GET /api/health responde 200 mesmo degradado, com diagnostico", async () => {
  const app = await createApp({ config: loadConfig(base) });
  const res = await app.inject({ method: "GET", url: "/api/health" });
  assert.equal(res.statusCode, 200);
  const body = res.json();
  assert.equal(body.status, "degraded");
  assert.equal(body.db, "unknown", "sem pool configurado");
  assert.equal(body.auth.configured, false);
  assert.match(body.auth.error, /SUPABASE_ANON_KEY/);
  assert.equal(body.migrations, null);
  assert.ok(Array.isArray(body.problems) && body.problems.length > 0);
  assert.ok(body.time);
  const strict = await app.inject({ method: "GET", url: "/api/health/strict" });
  assert.equal(strict.statusCode, 503);
  await app.close();
});

test("GET /api/health com banco ok e auth ativa: status ok e strict 200", async () => {
  const app = await createApp({ config: cfgOk(), pool: { query: async () => ({ rows: [{ "?column?": 1 }] }) }, auth: fakeAuth });
  const res = await app.inject({ method: "GET", url: "/api/health" });
  assert.equal(res.statusCode, 200);
  const body = res.json();
  assert.equal(body.db, "ok");
  assert.equal(body.status, "ok", JSON.stringify(body.problems));
  assert.equal(body.auth.configured, true);
  assert.equal(body.auth.error, null);
  assert.deepEqual(body.problems, []);
  assert.equal((await app.inject({ method: "GET", url: "/api/health/strict" })).statusCode, 200);
  await app.close();
});

test("GET /api/health marca banco indisponivel sem derrubar a rota", async () => {
  const pool = { query: async () => { const e = new Error("connect ENETUNREACH"); e.code = "ENETUNREACH"; throw e; } };
  const app = await createApp({ config: cfgOk(), pool, auth: fakeAuth });
  const res = await app.inject({ method: "GET", url: "/api/health" });
  assert.equal(res.statusCode, 200);
  const body = res.json();
  assert.equal(body.db, "down");
  assert.equal(body.status, "degraded");
  assert.ok(body.problems.includes("banco indisponivel"));
  await app.close();
});

test("CORS libera o frontend e responde preflight", async () => {
  const app = await createApp({ config: loadConfig({ ...base, ALLOWED_ORIGINS: undefined }) });
  const origem = "https://commander.dejesusrodrigoneves.workers.dev";
  const preflight = await app.inject({
    method: "OPTIONS",
    url: "/api/tables",
    headers: { origin: origem, "access-control-request-method": "GET" }
  });
  assert.equal(preflight.statusCode, 204);
  assert.equal(preflight.headers["access-control-allow-origin"], origem);
  const res = await app.inject({ method: "GET", url: "/api/health", headers: { origin: origem } });
  assert.equal(res.headers["access-control-allow-origin"], origem);
  assert.equal(res.headers["access-control-allow-credentials"], "true");
  await app.close();
});

test("rota inexistente responde 404 padronizado", async () => {
  const app = await createApp({ config: loadConfig(base) });
  const res = await app.inject({ method: "GET", url: "/api/nao-existe" });
  assert.equal(res.statusCode, 404);
  assert.equal(res.json().error.code, "not_found");
  await app.close();
});
