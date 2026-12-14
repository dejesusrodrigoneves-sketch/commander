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
      // auto-remoção: a mesa sai do sistema no fechamento (feature)
      assert.equal(closed.mesaRemovida, true);
      const mesaRows = (await client.query("select count(*)::int as n from dining_tables where id = $1", [table.id])).rows[0].n;
      assert.equal(mesaRows, 0);
      // histórico preservado: comanda fechada mantém numero/cliente sem a mesa
      const hist = (await client.query("select table_number, customer_name, table_id, status from orders where id = $1", [order.id])).rows[0];
      assert.equal(hist.table_number, 901);
      assert.equal(hist.table_id, null);
      assert.equal(hist.status, "closed");
      // editar produto nao altera venda fechada
      await client.query("update products set price = 99 where id = $1", [prod]);
      const again = await orders.get(closed.id);
      assert.equal(again.items[0].unitPrice, 12);
      assert.equal(again.tableNumber, 901);
      // número reutilizável: nova mesa com o MESMO número após o fechamento
      const table2 = await tables.create({ number: 901 });
      const order2 = await orders.open(table2.id);
      assert.equal(order2.status, "open");
      // cancelar comanda NÃO remove a mesa (D1); remoção manual segue funcionando
      await orders.cancel(order2.id);
      const mesa2Rows = (await client.query("select count(*)::int as n from dining_tables where id = $1", [table2.id])).rows[0].n;
      assert.equal(mesa2Rows, 1);
      await tables.remove({ id: table2.id });
      await client.query("rollback");
    } finally {
      client.release();
    }
  } finally {
    await pool.end();
  }
});
