import test from "node:test";
import assert from "node:assert/strict";
import { createApiClient } from "../js/api.js";

function mockFetch(routes) {
  return async (url, opts = {}) => {
    const key = (opts.method || "GET") + " " + url;
    const handler = routes[key];
    if (!handler) return { ok: false, status: 404, json: async () => ({ error: { code: "not_found", message: "nf" } }) };
    return handler(opts);
  };
}

test("GET retorna json parseado", async () => {
  const api = createApiClient("http://api", mockFetch({
    "GET http://api/api/tables": () => ({ ok: true, status: 200, json: async () => [{ id: "t1" }] })
  }));
  const tables = await api.listTables();
  assert.equal(tables[0].id, "t1");
});

test("erro HTTP mapeia status e code", async () => {
  const api = createApiClient("http://api", mockFetch({
    "POST http://api/api/cash/open": () => ({ ok: false, status: 409, json: async () => ({ error: { code: "cash_already_open", message: "Ja existe caixa aberto" } }) })
  }));
  await assert.rejects(() => api.cashOpen({ openingAmount: 10 }), (e) => e.status === 409 && e.code === "cash_already_open");
});

test("POST envia JSON com header correto", async () => {
  let seen;
  const api = createApiClient("http://api", mockFetch({
    "POST http://api/api/tables": (opts) => { seen = opts; return { ok: true, status: 201, json: async () => ({ id: "t2" }) }; }
  }));
  await api.createTable({ number: 7 });
  assert.equal(seen.headers["Content-Type"], "application/json");
  assert.equal(JSON.parse(seen.body).number, 7);
});

test("upload de imagem envia FormData sem Content-Type manual", async () => {
  let seen;
  const api = createApiClient("http://api", mockFetch({
    "POST http://api/api/products/p1/image": (opts) => { seen = opts; return { ok: true, status: 200, json: async () => ({ imagePath: "x.webp" }) }; }
  }));
  const fd = new FormData();
  fd.append("file", new Blob(["abc"]), "foto.png");
  await api.uploadProductImage("p1", fd);
  assert.ok(seen.body instanceof FormData);
  assert.equal(seen.headers["Content-Type"], undefined);
});
