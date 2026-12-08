import test from "node:test";
import assert from "node:assert/strict";
import { migrateAtBoot } from "../src/migrate-boot.js";

test("migrateAtBoot aplica migrações e retorna { applied, error: null }", async () => {
  const pool = {
    query: async () => ({ rows: [] }),
    connect: async () => ({ query: async () => ({ rows: [] }), release: () => {} })
  };
  const result = await migrateAtBoot(pool);
  assert.ok(result && typeof result === "object");
  assert.equal(result.error, null);
  assert.ok(Array.isArray(result.applied), "applied deve ser array");
  assert.ok(result.applied.length >= 3, "esperava >= 3 migrações, veio: " + result.applied.join(","));
});

test("migrateAtBoot captura o erro (ENETUNREACH), não joga e reporta o diagnóstico", async () => {
  const pool = {
    query: async () => {
      const e = new Error("connect ENETUNREACH");
      e.code = "ENETUNREACH";
      throw e;
    }
  };
  const result = await migrateAtBoot(pool); // não pode jogar
  assert.equal(result.applied, null);
  assert.equal(result.error.code, "ENETUNREACH");
  assert.match(result.error.message, /ENETUNREACH/);
});
