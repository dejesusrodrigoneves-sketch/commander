import test from "node:test";
import assert from "node:assert/strict";
import legacy from "./export-legacy.cjs";

const bootstrap = {
  products: Array.from({ length: 12 }, (_, i) => ({ id: "p" + (i + 1), name: "Item " + (i + 1), category: "Bebidas", price: 10, active: true })),
  tables: Array.from({ length: 12 }, (_, i) => ({ id: i + 1, openedAt: null, items: [] })),
  history: []
};

const saved = JSON.stringify({
  products: [{ id: "p1", name: "Cerveja", category: "Bebidas", price: 12, active: true }],
  tables: [{ id: 1, openedAt: "2026-11-24T20:00:00.000Z", items: [{ productId: "p1", name: "Cerveja", price: 12, quantity: 2 }] }],
  history: [{ id: "h1", table: 2, items: [], total: 50, payment: "Pix", closedAt: "2026-11-23T22:00:00.000Z" }]
});

test("buildLegacyExport preserva dados salvos do localStorage", () => {
  const out = legacy.buildLegacyExport(saved, bootstrap);
  assert.equal(out.formatVersion, 1);
  assert.equal(out.source, "gestao-bar-v1");
  assert.ok(!Number.isNaN(Date.parse(out.exportedAt)));
  assert.equal(out.data.products.length, 1);
  assert.equal(out.data.tables[0].items[0].quantity, 2);
  assert.equal(out.data.history[0].total, 50);
});

test("buildLegacyExport usa bootstrap quando nao ha dados salvos", () => {
  const out = legacy.buildLegacyExport(null, bootstrap);
  assert.equal(out.data.products.length, 12);
  assert.equal(out.data.tables.length, 12);
  assert.deepEqual(out.data.history, []);
});

test("buildLegacyExport rejeita JSON malformado", () => {
  assert.throws(() => legacy.buildLegacyExport("{nao-e-json", bootstrap));
});

test("buildLegacyExport rejeita payload sem arrays obrigatorios", () => {
  assert.throws(() => legacy.buildLegacyExport(JSON.stringify({ products: "x" }), bootstrap));
});
