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

const fakeServices = {
  tables: {
    list: async () => [{ id: "t1", number: 1, openOrderId: null }],
    create: async ({ number }) => ({ id: "t1", number }),
    remove: async () => { throw httpError(409, "table_has_open_order", "Mesa tem comanda aberta"); }
  },
  orders: {
    open: async ({ tableId }) => ({ id: "o1", tableId, status: "open", items: [], total: 0 }),
    get: async ({ id }) => ({
      id, tableNumber: 1, status: "open",
      items: [{ productId: "p1", productName: "Cerveja", unitPrice: 12, quantity: 2, lineTotal: 24 }],
      total: 24
    }),
    addItem: async () => ({ id: "o1" }),
    setItemQuantity: async () => ({ id: "o1" }),
    removeItem: async () => ({ id: "o1" }),
    cancel: async () => ({ id: "o1", status: "cancelled" }),
    close: async () => { throw httpError(409, "cash_required", "Abra o caixa antes de fechar a conta"); }
  }
};

async function makeApp() {
  return createApp({ config: loadConfig(env), pool: null, storage: null, services: fakeServices });
}

test("GET /api/tables lista mesas", async () => {
  const app = await makeApp();
  const sess = await sessionFor({ userId: "r-orders.routes" });
  const res = await app.inject({ headers: { cookie: "session=" + sess }, method: "GET", url: "/api/tables" });
  assert.equal(res.statusCode, 200);
  assert.equal(res.json()[0].number, 1);
  await app.close();
});

test("POST /api/tables cria mesa e valida numero", async () => {
  const app = await makeApp();
  const sess = await sessionFor({ userId: "r-orders.routes" });
  const ok = await app.inject({ headers: { cookie: "session=" + sess }, method: "POST", url: "/api/tables", payload: { number: 5 } });
  assert.equal(ok.statusCode, 201);
  const bad = await app.inject({ headers: { cookie: "session=" + sess }, method: "POST", url: "/api/tables", payload: { number: -1 } });
  assert.equal(bad.statusCode, 400);
  await app.close();
});

test("DELETE /api/tables/:id mapeia 409 com code", async () => {
  const app = await makeApp();
  const sess = await sessionFor({ userId: "r-orders.routes" });
  const res = await app.inject({ headers: { cookie: "session=" + sess }, method: "DELETE", url: "/api/tables/t1" });
  assert.equal(res.statusCode, 409);
  assert.equal(res.json().error.code, "table_has_open_order");
  await app.close();
});

test("GET /api/orders/:id devolve itens com preco fotografado", async () => {
  const app = await makeApp();
  const sess = await sessionFor({ userId: "r-orders.routes" });
  const res = await app.inject({ headers: { cookie: "session=" + sess }, method: "GET", url: "/api/orders/o1" });
  assert.equal(res.statusCode, 200);
  assert.equal(res.json().items[0].lineTotal, 24);
  await app.close();
});

test("POST /api/orders/:id/close mapeia 409 cash_required", async () => {
  const app = await makeApp();
  const sess = await sessionFor({ userId: "r-orders.routes" });
  const res = await app.inject({ headers: { cookie: "session=" + sess }, method: "POST", url: "/api/orders/o1/close", payload: { paymentMethod: "Pix" } });
  assert.equal(res.statusCode, 409);
  assert.equal(res.json().error.code, "cash_required");
  await app.close();
});

test("POST /api/tables/:id/orders abre comanda", async () => {
  const app = await makeApp();
  const sess = await sessionFor({ userId: "r-orders.routes" });
  const res = await app.inject({ headers: { cookie: "session=" + sess }, method: "POST", url: "/api/tables/t1/orders" });
  assert.equal(res.statusCode, 201);
  assert.equal(res.json().status, "open");
  await app.close();
});
