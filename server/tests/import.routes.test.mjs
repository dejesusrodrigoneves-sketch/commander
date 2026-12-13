import test from "node:test";
import assert from "node:assert/strict";
import { loadConfig } from "../src/config.js";
import { createApp } from "../src/app.js";
import { sessionFor, cookie } from "./helpers/sessions.mjs";

const env = { DATABASE_URL: "postgres://u:p@localhost:5432/db", SUPABASE_URL: "https://xyz.supabase.co", SUPABASE_SERVICE_ROLE_KEY: "k" };

function httpError(status, code, message) {
  const e = new Error(message);
  e.statusCode = status;
  e.code = code;
  return e;
}

const payload = {
  formatVersion: 1,
  data: {
    products: [{ id: "p1", name: "Cerveja", category: "Bebidas", price: 12, active: true }],
    tables: [{ id: 1, openedAt: null, items: [] }],
    history: []
  }
};

const fakeImport = {
  preview: (p) => ({ categories: 1, products: 1, tables: 1, openOrders: 0, closedSales: 0 }),
  confirm: async (p) => {
    if (p.data.products[0].name === "Bloqueado") throw httpError(409, "import_not_allowed", "Banco ja possui dados");
    return { imported: { categories: 1, products: 1, tables: 1, openOrders: 0, closedSales: 0 }, idempotent: false };
  }
};

async function makeApp() {
  return createApp({ config: loadConfig(env), pool: null, storage: null, services: { importLegacy: fakeImport } });
}

test("POST /api/imports/legacy/preview devolve contagens", async () => {
  const app = await makeApp();
  const sess = await sessionFor({ userId: "r-import.routes" });
  const res = await app.inject({ headers: { cookie: "session=" + sess }, method: "POST", url: "/api/imports/legacy/preview", payload });
  assert.equal(res.statusCode, 200);
  assert.equal(res.json().products, 1);
  await app.close();
});

test("POST /api/imports/legacy/confirm importa", async () => {
  const app = await makeApp();
  const sess = await sessionFor({ userId: "r-import.routes" });
  const res = await app.inject({ headers: { cookie: "session=" + sess }, method: "POST", url: "/api/imports/legacy/confirm", payload });
  assert.equal(res.statusCode, 200);
  assert.equal(res.json().imported.tables, 1);
  await app.close();
});

test("POST /api/imports/legacy/confirm bloqueado devolve 409 import_not_allowed", async () => {
  const app = await makeApp();
  const sess = await sessionFor({ userId: "r-import.routes" });
  const blocked = JSON.parse(JSON.stringify(payload));
  blocked.data.products[0].name = "Bloqueado";
  const res = await app.inject({ headers: { cookie: "session=" + sess }, method: "POST", url: "/api/imports/legacy/confirm", payload: blocked });
  assert.equal(res.statusCode, 409);
  assert.equal(res.json().error.code, "import_not_allowed");
  await app.close();
});

test("payload invalido devolve 400 invalid_body", async () => {
  const app = await makeApp();
  const sess = await sessionFor({ userId: "r-import.routes" });
  const res = await app.inject({ headers: { cookie: "session=" + sess }, method: "POST", url: "/api/imports/legacy/confirm", payload: { formatVersion: 9 } });
  assert.equal(res.statusCode, 400);
  await app.close();
});
