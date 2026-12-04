import test from "node:test";
import assert from "node:assert/strict";
import { createTablesService } from "../src/services/tables.js";
import { createOrdersService, serializeOrder } from "../src/services/orders.js";

function txPool(){const client={query:async()=>({rows:[],rowCount:0}),release:()=>{}};return {connect:async()=>client};}

test("tables.create persiste label (nome da pessoa)", async () => {
  let created;
  const repos = { tables: {
    create: async (db, number, label) => { created = { number, label }; return { rows: [{ id: "t1", number, label }] }; },
    list: async () => ({ rows: [{ id: "t1", number: 5, label: "Ana", open_order_id: null, open_total: 0, open_items: 0 }] })
  }};
  const svc = createTablesService({ pool: txPool(), repos });
  const t = await svc.create({ number: 5, label: "Ana" });
  assert.deepEqual(created, { number: 5, label: "Ana" });
  const list = await svc.list();
  assert.equal(list[0].label, "Ana");
});

test("orders.open copia o label da mesa para customer_name da comanda", async () => {
  let created;
  const repos = {
    tables: { lockById: async () => ({ rows: [{ id: "t1", number: 8, label: "Ana" }] }) },
    orders: {
      getOpenByTable: async () => ({ rowCount: 0 }),
      create: async (db, data) => { created = data; return { rows: [{ id: "o1", table_id: "t1", table_number: 8, status: "open", customer_name: data.customerName, opened_at: null, closed_at: null, cancelled_at: null, total: 0 }] }; },
      getById: async () => ({ rows: [{ id: "o1", table_id: "t1", table_number: 8, status: "open", customer_name: "Ana", total: 0 }] }),
      items: { list: async () => ({ rows: [] }) }
    }
  };
  const svc = createOrdersService({ pool: txPool(), repos });
  const order = await svc.open("t1");
  assert.equal(created.customerName, "Ana");
  assert.equal(order.customerName, "Ana");
});

test("serializeOrder expõe customerName", () => {
  const r = serializeOrder({ id: "o1", table_id: "t1", table_number: 8, status: "open", total: 0, customer_name: "Ana" }, []);
  assert.equal(r.customerName, "Ana");
});
