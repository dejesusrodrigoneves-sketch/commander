import test from "node:test";
import assert from "node:assert/strict";
import { legacyPayloadSchema, summarizeLegacy, stableHash } from "../src/domain/legacy-import.js";

const sample = {
  formatVersion: 1,
  source: "gestao-bar-v1",
  exportedAt: "2026-11-24T20:00:00.000Z",
  data: {
    products: [
      { id: "p1", name: "Cerveja", category: "Bebidas", price: 12, active: true },
      { id: "p2", name: "Batata", category: "Porcoes", price: 35, active: true }
    ],
    tables: [
      { id: 1, openedAt: "2026-11-24T21:00:00.000Z", items: [{ productId: "p1", name: "Cerveja", price: 12, quantity: 2 }] },
      { id: 2, openedAt: null, items: [] }
    ],
    history: [
      { id: "h1", table: 3, items: [{ productId: "p2", name: "Batata", price: 35, quantity: 1 }], total: 35, payment: "Pix", closedAt: "2026-11-23T22:00:00.000Z" }
    ]
  }
};

test("schema aceita payload valido e rejeita estrutura errada", () => {
  assert.doesNotThrow(() => legacyPayloadSchema.parse(sample));
  assert.throws(() => legacyPayloadSchema.parse({ formatVersion: 2, data: {} }));
  assert.throws(() => legacyPayloadSchema.parse({ formatVersion: 1, data: { products: [{}], tables: [], history: [] } }));
});

test("summarizeLegacy conta categorias, produtos, mesas, comandas abertas e vendas", () => {
  const s = summarizeLegacy(sample);
  assert.deepEqual(s, { categories: 2, products: 2, tables: 2, openOrders: 1, closedSales: 1 });
});

test("stableHash ignora ordem das chaves e muda com o conteudo", () => {
  const reordered = { data: sample.data, formatVersion: 1, exportedAt: sample.exportedAt, source: sample.source };
  assert.equal(stableHash(sample), stableHash(reordered));
  const changed = JSON.parse(JSON.stringify(sample));
  changed.data.products[0].price = 13;
  assert.notEqual(stableHash(sample), stableHash(changed));
});
