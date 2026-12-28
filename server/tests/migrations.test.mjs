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
    // Guard de schema: colunas referenciadas em SQL estático dos repositories
    // precisam existir (a ausência de orders.subtotal/surcharge derrubou o
    // POST /orders/:id/close com 42703 — ver plano 2026-12-12-comanda-close).
    {
      const cols = await pool.query(
        "select column_name from information_schema.columns where table_schema = 'public' and table_name = 'orders'"
      );
      const names = cols.rows.map(r => r.column_name);
      for (const col of ["id", "table_id", "table_number", "status", "payment_method", "total", "customer_name", "empresa_id", "subtotal", "surcharge"]) {
        assert.ok(names.includes(col), "coluna ausente em orders: " + col);
      }
    }
    const c = await pool.connect();
    // 23505 aborta a transação: cada violação esperada roda dentro de savepoint.
    async function expectViolation(sql, params, constraintRe) {
      await c.query("savepoint sp_violation");
      try {
        await c.query(sql, params);
      } catch (e) {
        await c.query("rollback to savepoint sp_violation");
        assert.match(e.constraint || e.message, constraintRe);
        return;
      }
      await c.query("release savepoint sp_violation");
      throw new Error("esperado violação " + constraintRe + " mas o insert foi aceito");
    }
    try {
      await c.query("begin");
      const EMP_A = "aaaaaaaa-0000-0000-0000-000000000001";
      const EMP_B = "bbbbbbbb-0000-0000-0000-000000000002";
      await c.query("insert into empresas (id, nome) values ($1, 'test-a'), ($2, 'test-b')", [EMP_A, EMP_B]);
      await c.query("insert into dining_tables (number) values (1)");
      await c.query("insert into orders (table_id, table_number, status) select id, 1, 'open' from dining_tables where number = 1");
      await expectViolation(
        "insert into orders (table_id, table_number, status) select id, 1, 'open' from dining_tables where number = 1",
        [],
        /one_open_order_per_table/
      );
      // 0009: numero de mesa é único POR EMPRESA (mesma empresa bloqueia; outra empresa permite)
      await c.query("insert into dining_tables (empresa_id, number) values ($1, 7)", [EMP_A]);
      await c.query("insert into dining_tables (empresa_id, number) values ($1, 7)", [EMP_B]);
      await expectViolation("insert into dining_tables (empresa_id, number) values ($1, 7)", [EMP_A], /dining_tables_number_empresa_unique/);
      // 0009: caixa aberto é único POR EMPRESA
      await c.query("insert into cash_registers (status, opening_amount, empresa_id) values ('open', 100, $1)", [EMP_A]);
      await c.query("insert into cash_registers (status, opening_amount, empresa_id) values ('open', 50, $1)", [EMP_B]);
      await expectViolation("insert into cash_registers (status, opening_amount, empresa_id) values ('open', 50, $1)", [EMP_A], /one_open_cash_register_por_empresa/);
      await c.query("rollback");
    } finally {
      c.release();
    }
  } finally {
    await pool.end();
  }
});

