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

test("rota inexistente responde 404 com error.code", async () => {
  const app = await createApp({ config: loadConfig(validEnv) });
  const res = await app.inject({ method: "GET", url: "/api/nao-existe" });
  assert.equal(res.statusCode, 404);
  assert.equal(res.json().error.code, "not_found");
  await app.close();
});
