import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import pg from "pg";
import { runMigrations } from "../scripts/migrate.js";

function fakePool({ applied = [], failOn = null } = {}) {
  const calls = [];
  const client = {
    query: async (sql, params) => {
      calls.push(sql);
      if (failOn && sql.includes(failOn)) throw new Error("boom");
      if (/select version from schema_migrations/i.test(sql)) {
        return { rows: applied.map(v => ({ version: v })) };
      }
      return { rows: [] };
    },
    release: () => {}
  };
  const pool = {
    query: client.query,
    connect: async () => client,
    calls
  };
  return pool;
}

function tempMigrations(files) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "migrations-"));
  for (const [name, sql] of Object.entries(files)) fs.writeFileSync(path.join(dir, name), sql);
  return dir;
}

test("runMigrations aplica somente o que falta, em ordem", async () => {
  const dir = tempMigrations({ "0001_a.sql": "create table a (id int);", "0002_b.sql": "create table b (id int);" });
  const pool = fakePool({ applied: ["0001_a.sql"] });
  const appliedNow = await runMigrations(pool, dir);
  assert.deepEqual(appliedNow, ["0002_b.sql"]);
  assert.ok(pool.calls.some(c => c === "begin"));
  assert.ok(pool.calls.some(c => c === "commit"));
});

test("runMigrations faz rollback e propaga erro quando uma migracao falha", async () => {
  const dir = tempMigrations({ "0001_a.sql": "create table a (id int);" });
  const pool = fakePool({ applied: [], failOn: "create table a" });
  await assert.rejects(() => runMigrations(pool, dir), /boom/);
  assert.ok(pool.calls.includes("rollback"));
  assert.ok(!pool.calls.includes("commit"));
});

test("integracao: restricoes do esquema (requer TEST_DATABASE_URL)", async (t) => {
  if (!process.env.TEST_DATABASE_URL) return t.skip("TEST_DATABASE_URL ausente");
  const pool = new pg.Pool({ connectionString: process.env.TEST_DATABASE_URL, ssl: { rejectUnauthorized: false } });
  try {
    await runMigrations(pool);
    const c = await pool.connect();
    try {
      await c.query("begin");
      await c.query("insert into dining_tables (number) values (1)");
      await c.query("insert into orders (table_id, table_number, status) select id, 1, 'open' from dining_tables where number = 1");
      await assert.rejects(
        c.query("insert into orders (table_id, table_number, status) select id, 1, 'open' from dining_tables where number = 1"),
        /one_open_order_per_table/
      );
      await c.query("insert into cash_registers (status, opening_amount) values ('open', 100)");
      await assert.rejects(
        c.query("insert into cash_registers (status, opening_amount) values ('open', 50)"),
        /one_open_cash_register/
      );
      await c.query("rollback");
    } finally {
      c.release();
    }
  } finally {
    await pool.end();
  }
});
