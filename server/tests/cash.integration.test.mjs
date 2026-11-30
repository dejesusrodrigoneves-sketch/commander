import test from "node:test";
import assert from "node:assert/strict";
import pg from "pg";
import { runMigrations } from "../scripts/migrate.js";
import { createRepositories } from "../src/repositories/index.js";
import { createTablesService } from "../src/services/tables.js";
import { createOrdersService } from "../src/services/orders.js";
import { createCashService } from "../src/services/cash.js";

test("integracao: caixa completo (requer TEST_DATABASE_URL)", async (t) => {
  if (!process.env.TEST_DATABASE_URL) return t.skip("TEST_DATABASE_URL ausente");
  const pool = new pg.Pool({ connectionString: process.env.TEST_DATABASE_URL, ssl: { rejectUnauthorized: false } });
  try {
    await runMigrations(pool);
    const repos = createRepositories();
    const tables = createTablesService({ pool, repos });
    const orders = createOrdersService({ pool, repos });
    const cash = createCashService({ pool, repos });
    const client = await pool.connect();
    try {
      await client.query("begin");
      const cat = (await client.query("insert into categories (name) values ('CatTeste') returning id")).rows[0].id;
      const prod = (await client.query("insert into products (category_id, name, price) values ($1, 'Item', 20) returning id", [cat])).rows[0].id;
      const table = await tables.create({ number: 902 });
      const reg = await cash.open({ openingAmount: 100 });
      await assert.rejects(() => cash.open({ openingAmount: 50 }), /cash_already_open/);
      const order = await orders.open(table.id);
      await orders.addItem(order.id, prod);
      await orders.addItem(order.id, prod);
      // fechar caixa com comanda aberta falha
      await assert.rejects(() => cash.close({ informedCash: 0 }), /open_orders_exist/);
      await cash.addMovement({ type: "withdrawal", amount: 30, description: "retirada" });
      await cash.addMovement({ type: "addition", amount: 50, description: "reforco" });
      await orders.close(order.id, "Dinheiro");
      const closed = await cash.close({ informedCash: 140 });
      // esperado = 100 + 40 (venda dinheiro) + 50 - 30 = 160; informado 140; diff -20
      assert.equal(closed.status, "closed");
      assert.equal(closed.expectedCash, 160);
      assert.equal(closed.informedCash, 140);
      assert.equal(closed.difference, -20);
      const report = await cash.report(reg.id);
      assert.equal(report.salesTotal, 40);
      assert.equal(report.totalsByPayment[0].paymentMethod, "Dinheiro");
      await assert.rejects(() => cash.close({ informedCash: 0 }), /cash_not_open/);
      await client.query("rollback");
    } finally {
      client.release();
    }
  } finally {
    await pool.end();
  }
});
