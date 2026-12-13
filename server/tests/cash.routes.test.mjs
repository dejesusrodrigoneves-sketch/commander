import test, { before } from "node:test";
import assert from "node:assert/strict";
import { loadConfig } from "../src/config.js";
import { createApp } from "../src/app.js";
import { sessionFor, cookie } from "./helpers/sessions.mjs";

const env = {
  DATABASE_URL: "postgres://u:p@localhost:5432/db",
  SUPABASE_URL: "https://xyz.supabase.co",
  SUPABASE_SERVICE_ROLE_KEY: "k"
};

function httpError(status, code, message) {
  const e = new Error(message);
  e.statusCode = status;
  e.code = code;
  return e;
}

const fakeCash = {
  open: async ({ openingAmount }) => {
    if (openingAmount === 999) throw httpError(409, "cash_already_open", "Ja existe um caixa aberto");
    return { id: "r1", status: "open", openingAmount };
  },
  getCurrent: async () => null,
  addMovement: async ({ type }) => {
    if (!["withdrawal", "addition"].includes(type)) throw httpError(400, "invalid_movement_type", "Tipo invalido");
    return { id: "m1", type, amount: 10 };
  },
  close: async () => { throw httpError(409, "open_orders_exist", "Ha comandas abertas"); },
  history: async () => [],
  report: async () => ({ id: "r1" })
};

async function makeApp() {
  return createApp({ config: loadConfig(env), pool: null, storage: null, services: { cash: fakeCash } });
}

test("POST /api/cash/open abre caixa", async () => {
  const app = await makeApp();
  const sess = await sessionFor({ userId: "r-cash.routes" });
  const res = await app.inject({ headers: { cookie: "session=" + sess }, method: "POST", url: "/api/cash/open", payload: { openingAmount: 100 } });
  assert.equal(res.statusCode, 201);
  assert.equal(res.json().status, "open");
  await app.close();
});

test("POST /api/cash/open duplicado devolve 409 cash_already_open", async () => {
  const app = await makeApp();
  const sess = await sessionFor({ userId: "r-cash.routes" });
  const res = await app.inject({ headers: { cookie: "session=" + sess }, method: "POST", url: "/api/cash/open", payload: { openingAmount: 999 } });
  assert.equal(res.statusCode, 409);
  assert.equal(res.json().error.code, "cash_already_open");
  await app.close();
});

test("POST /api/cash/open com troco negativo devolve 400", async () => {
  const app = await makeApp();
  const sess = await sessionFor({ userId: "r-cash.routes" });
  const res = await app.inject({ headers: { cookie: "session=" + sess }, method: "POST", url: "/api/cash/open", payload: { openingAmount: -5 } });
  assert.equal(res.statusCode, 400);
  await app.close();
});

test("POST /api/cash/movements valida tipo", async () => {
  const app = await makeApp();
  const sess = await sessionFor({ userId: "r-cash.routes" });
  const res = await app.inject({ headers: { cookie: "session=" + sess }, method: "POST", url: "/api/cash/movements", payload: { type: "venda", amount: 10, description: "x" } });
  assert.equal(res.statusCode, 400);
  await app.close();
});

test("POST /api/cash/close com comandas abertas devolve 409 open_orders_exist", async () => {
  const app = await makeApp();
  const sess = await sessionFor({ userId: "r-cash.routes" });
  const res = await app.inject({ headers: { cookie: "session=" + sess }, method: "POST", url: "/api/cash/close", payload: { informedCash: 370 } });
  assert.equal(res.statusCode, 409);
  assert.equal(res.json().error.code, "open_orders_exist");
  await app.close();
});

test("GET /api/cash/current devolve null quando fechado", async () => {
  const app = await makeApp();
  const sess = await sessionFor({ userId: "r-cash.routes" });
  const res = await app.inject({ headers: { cookie: "session=" + sess }, method: "GET", url: "/api/cash/current" });
  assert.equal(res.statusCode, 200);
  assert.equal(res.json(), null);
  await app.close();
});
