import test from "node:test";
import assert from "node:assert/strict";
import { migrateAtBoot } from "../src/migrate-boot.js";

test("migrateAtBoot aplica migrações e retorna a lista", async () => {
  const pool = { query: async (sql) => {
    if (/schema_migrations/.test(sql) && /select/i.test(sql)) return { rows: [] };
    if (/create table if not exists schema_migrations/.test(sql)) return { rows: [] };
    return { rows: [] };
  }, connect: async () => ({ query: async () => ({ rows: [] }), release: () => {} }) };
  const applied = await migrateAtBoot(pool);
  assert.ok(Array.isArray(applied));
  assert.ok(applied.length >= 3, "esperava >= 3 migrações, veio: " + applied.join(","));
});

test("migrateAtBoot engole erro de conexão (ENETUNREACH) e não quebra o boot", async () => {
  const pool = { query: async () => { const e = new Error("connect ENETUNREACH"); e.code = "ENETUNREACH"; throw e; } };
  const result = await migrateAtBoot(pool); // não pode jogar
  assert.equal(result, null);
});
