import test from "node:test";
import assert from "node:assert/strict";
import { loadInitialData } from "../js/bootstrap.js";

test("loadInitialData retorna dados quando a API responde", async () => {
  const api = {
    listTables: async () => [{ id: "t1" }],
    listCategories: async () => [{ id: "c1" }],
    listProducts: async () => [{ id: "p1" }],
    todaySales: async () => ({ total: 123.45 })
  };
  const { data, failed } = await loadInitialData(api);
  assert.deepEqual(failed, []);
  assert.equal(data.tables.length, 1);
  assert.equal(data.todaySales, 123.45);
});

test("loadInitialData usa fallbacks e não quebra quando um endpoint falha (ex.: stats 500)", async () => {
  const api = {
    listTables: async () => { const e = new Error("Erro HTTP 500"); e.status = 500; throw e; },
    listCategories: async () => [],
    listProducts: async () => [],
    todaySales: async () => null // corpo vazio → null, não pode quebrar em .total
  };
  const { data, failed } = await loadInitialData(api);
  assert.equal(failed.length, 1);
  assert.deepEqual(data.tables, []);
  assert.equal(data.todaySales, 0); // fallback, sem TypeError
});
