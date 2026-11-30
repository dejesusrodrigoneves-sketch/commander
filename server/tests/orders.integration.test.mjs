import test from "node:test";
import assert from "node:assert/strict";
import pg from "pg";
import { runMigrations } from "../scripts/migrate.js";
import { createRepositories } from "../src/repositories/index.js";
import { createTablesService } from "../src/services/tables.js";
import { createOrdersService } from "../src/services/orders.js";

test("integracao: invariantes de comanda (requer TEST_DATABASE_URL)", async (t) => {
  if (!process.env.TEST_DATABASE_URL) return t.skip("TEST_DATABASE_URL ausente");
  const pool = new pg.Pool({ connectionString: process.env.TEST_DATABASE_URL, ssl: { rejectUnauthorized: false } });
  try {
    await runMigrations(pool);
    const repos = createRepositories();
    const tables = createTablesService({ pool, repos });
    const orders = createOrdersService({ pool, repos });
    const client = await pool.connect();
    try {
      await client.query("begin");
      await client.query("insert into categories (name) values ('Bebidas') returning id");
      const cat = (await client.query("insert into categories (name) values ('TesteCat') returning id")).rows[0].id;
      const prod = (await client.query("insert into products (category_id, name, price) values ($1, 'Cerveja', 12) returning id", [cat])).rows[0].id;
      const table = await tables.create({ number: 901 });
      const order = await orders.open(table.id);
      await assert.rejects(() => orders.open(table.id), /order_already_open/);
      await orders.addItem(order.id, prod);
      await assert.rejects(() => orders.close(order.id, "Pix"), /cash_required/);
      const reg = (await client.query("insert into cash_registers (status, opening_amount) values ('open', 100) returning id")).rows[0].id;
      const closed = await orders.close(order.id, "Pix");
      assert.equal(closed.status, "closed");
      assert.equal(closed.total, 12);
      assert.equal(closed.cashRegisterId, reg);
      // editar produto nao altera venda fechada
      await client.query("update products set price = 99 where id = $1", [prod]);
      const again = await orders.get(closed.id);
      assert.equal(again.items[0].unitPrice, 12);
      // mesa liberada: pode abrir nova comanda
      const order2 = await orders.open(table.id);
      assert.equal(order2.status, "open");
      // remover mesa com comanda aberta falha
      await assert.rejects(() => tables.remove({ id: table.id }), /table_has_open_order/);
      await orders.cancel(order2.id);
      await tables.remove({ id: table.id });
      await client.query("rollback");
    } finally {
      client.release();
    }
  } finally {
    await pool.end();
  }
});
