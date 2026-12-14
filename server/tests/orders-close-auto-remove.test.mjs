import { test } from "node:test";
import assert from "node:assert/strict";
import { createOrdersService } from "../src/services/orders.js";

// Feature: auto-remoção da mesa ao fechar a conta (spec 2026-12-13).
// Fakes do repos capturam as chamadas; o hook do close deve chamar
// repos.tables.remove(client, table_id, empresaId) na MESMA transação.

const EMP = "eeeeeeee-0000-0000-0000-000000000001";

function fakePool() {
  return {
    query: async () => ({ rows: [] }),
    connect: async () => ({ query: async () => ({ rows: [] }), release() {} })
  };
}

const CLOSED_ROW = (tableId) => ({
  id: "o-1", status: "closed", table_id: tableId, table_number: 5,
  customer_name: "Ana", payment_method: "Pix", total: 100,
  cash_register_id: "reg-1", opened_at: new Date(), closed_at: new Date(),
  cancelled_at: null
});

function makeRepos({ closeRow }) {
  const calls = { close: [], remove: [], cancel: [] };
  return {
    calls,
    cash: {
      lockOpen: async () => ({ rows: [{ id: "reg-1", opening_amount: 100, opened_at: new Date(), empresa_id: EMP, status: "open" }] })
    },
    orders: {
      lockById: async () => ({ rows: [{ id: "o-1", status: "open", table_id: "t-1", table_number: 5, customer_name: "Ana" }] }),
      close: async (db, id, payload) => {
        calls.close.push({ id, payload });
        return { rows: [CLOSED_ROW(closeRow)] };
      },
      cancel: async (db, id, empresaId) => {
        calls.cancel.push({ id, empresaId });
        return { rows: [{ id: "o-1", status: "cancelled", table_id: "t-1", table_number: 5, customer_name: "Ana", total: 100, opened_at: new Date(), cancelled_at: new Date() }] };
      },
      items: {
        list: async () => ({ rows: [{ id: "i-1", product_id: "p-1", product_name: "Cerveja", unit_price: 50, quantity: 2, line_total: 100 }] })
      }
    },
    tables: {
      remove: async (db, id, empresaId) => {
        calls.remove.push({ tableId: id, empresaId });
        return { rowCount: 1, rows: [] };
      }
    }
  };
}

test("fechar comanda remove a mesa automaticamente (mesma transação)", async () => {
  const repos = makeRepos({ closeRow: "t-1" });
  const orders = createOrdersService({ pool: fakePool(), repos });
  const res = await orders.close("o-1", "Pix", EMP);
  assert.equal(res.status, "closed");
  assert.equal(res.mesaRemovida, true, "resposta deve indicar a mesa liberada");
  assert.equal(repos.calls.close.length, 1);
  assert.deepEqual(repos.calls.remove, [{ tableId: "t-1", empresaId: EMP }]);
});

test("comanda órfã (table_id NULL) pula a remoção e responde mesaRemovida false", async () => {
  const repos = makeRepos({ closeRow: null });
  const orders = createOrdersService({ pool: fakePool(), repos });
  const res = await orders.close("o-1", "Pix", EMP);
  assert.equal(res.mesaRemovida, false);
  assert.equal(repos.calls.remove.length, 0);
});

test("cancelar comanda NÃO remove a mesa (D1)", async () => {
  const repos = makeRepos({ closeRow: "t-1" });
  const orders = createOrdersService({ pool: fakePool(), repos });
  const res = await orders.cancel("o-1", EMP);
  assert.equal(res.status, "cancelled");
  assert.equal(repos.calls.remove.length, 0, "cancel não deve tocar em dining_tables");
  assert.equal(repos.calls.cancel.length, 1);
});
