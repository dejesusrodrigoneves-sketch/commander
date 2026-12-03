import test from "node:test";
import assert from "node:assert/strict";
import { loadConfig } from "../src/config.js";
import { createApp } from "../src/app.js";

const validEnv = {
  DATABASE_URL: "postgres://u:p@localhost:5432/db",
  SUPABASE_URL: "https://xyz.supabase.co",
  SUPABASE_SERVICE_ROLE_KEY: "test-key",
  ALLOWED_ORIGINS: "http://localhost:5173,https://app.pages.dev"
};

test("loadConfig rejeita sem DATABASE_URL", () => {
  assert.throws(() => loadConfig({}), /DATABASE_URL/);
});

test("loadConfig aceita env valida e aplica defaults", () => {
  const c = loadConfig(validEnv);
  assert.equal(c.port, 3000);
  assert.equal(c.storageBucket, "product-images");
  assert.deepEqual(c.allowedOrigins, ["http://localhost:5173", "https://app.pages.dev"]);
});

test("GET /api/health responde 200 ok", async () => {
  const app = await createApp({ config: loadConfig(validEnv), pool: null, storage: null });
  const res = await app.inject({ method: "GET", url: "/api/health" });
  assert.equal(res.statusCode, 200);
  assert.equal(res.json().status, "ok");
  await app.close();
});

test("GET / responde 200 com info da API", async () => {
  const app = await createApp({ config: loadConfig(validEnv), pool: null, storage: null });
  const res = await app.inject({ method: "GET", url: "/" });
  assert.equal(res.statusCode, 200);
  const body = res.json();
  assert.equal(body.name, "Commander API");
  assert.equal(body.status, "ok");
  assert.ok(body.endpoints && body.endpoints.health === "/api/health");
  await app.close();
});

test("CORS curinga: preflight com Origin workers.dev libera acesso", async () => {
  const cfg = loadConfig({ ...validEnv, ALLOWED_ORIGINS: undefined }); // default "*" (curinga)
  assert.equal(cfg.allowedOrigins[0], "*");
  const app = await createApp({ config: cfg, pool: null, storage: null });
  const res = await app.inject({ method: "OPTIONS", url: "/api/tables", headers: { origin: "https://commander.dejesusrodrigoneves.workers.dev", "access-control-request-method": "GET" } });
  assert.equal(res.statusCode, 204);
  assert.ok(res.headers["access-control-allow-origin"], "ACAO ausente");
  const get = await app.inject({ method: "GET", url: "/api/health", headers: { origin: "https://commander.dejesusrodrigoneves.workers.dev" } });
  assert.ok(get.headers["access-control-allow-origin"], "ACAO ausente no GET");
  await app.close();
});

test("GET /api/health inclui status do banco (db ok com pool mock)", async () => {
  const pool = { query: async () => ({ rows: [{ "?column?": 1 }] }) };
  const app = await createApp({ config: loadConfig(validEnv), pool, storage: null });
  const res = await app.inject({ method: "GET", url: "/api/health" });
  assert.equal(res.statusCode, 200);
  assert.equal(res.json().db, "ok");
  await app.close();
});

test("rota inexistente responde 404 com error.code", async () => {
  const app = await createApp({ config: loadConfig(validEnv) });
  const res = await app.inject({ method: "GET", url: "/api/nao-existe" });
  assert.equal(res.statusCode, 404);
  assert.equal(res.json().error.code, "not_found");
  await app.close();
});
