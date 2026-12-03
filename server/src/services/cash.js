import { httpError } from "../domain/errors.js";
import { round2 } from "../domain/money.js";
import { expectedCash, cashDifference } from "../domain/cash.js";

function serializeRegister(reg, extra = {}) {
  if (!reg) return null;
  return {
    id: reg.id,
    status: reg.status,
    openingAmount: Number(reg.opening_amount),
    openedAt: reg.opened_at,
    closedAt: reg.closed_at,
    expectedCash: reg.expected_cash != null ? Number(reg.expected_cash) : null,
    informedCash: reg.informed_cash != null ? Number(reg.informed_cash) : null,
    difference: reg.difference != null ? Number(reg.difference) : null,
    notes: reg.notes,
    ...extra
  };
}

export function createCashService({ pool, repos }) {
  async function withTx(fn) {
    const client = await pool.connect();
    try {
      await client.query("begin");
      const result = await fn(client);
      await client.query("commit");
      return result;
    } catch (e) {
      await client.query("rollback");
      throw e;
    } finally {
      client.release();
    }
  }

  return {
    async open({ openingAmount }) {
      const amount = Number(openingAmount);
      if (!Number.isFinite(amount) || amount < 0) {
        throw httpError(400, "invalid_opening_amount", "Troco inicial deve ser maior ou igual a zero");
      }
      try {
        return await withTx(async (client) => {
          const existing = (await repos.cash.lockOpen(client)).rows[0];
          if (existing) throw httpError(409, "cash_already_open", "Ja existe um caixa aberto");
          const { rows } = await repos.cash.create(client, round2(amount));
          return serializeRegister(rows[0]);
        });
      } catch (error) {
        if (error.code === "23505") throw httpError(409, "cash_already_open", "Ja existe um caixa aberto");
        throw error;
      }
    },
    async getCurrent() {
      const { rows } = await repos.cash.getOpen(pool);
      return serializeRegister(rows[0] || null);
    },
    async addMovement({ type, amount, description }) {
      if (!["withdrawal", "addition"].includes(type)) {
        throw httpError(400, "invalid_movement_type", "Tipo deve ser 'withdrawal' (retirada) ou 'addition' (reforco)");
      }
      const value = Number(amount);
      if (!Number.isFinite(value) || value <= 0) {
        throw httpError(400, "invalid_amount", "Valor da movimentacao deve ser positivo");
      }
      if (!description || !String(description).trim()) {
        throw httpError(400, "invalid_description", "Informe uma descricao para a movimentacao");
      }
      return withTx(async (client) => {
        const reg = (await repos.cash.lockOpen(client)).rows[0];
        if (!reg) throw httpError(409, "cash_not_open", "Nao ha caixa aberto");
        const { rows } = await repos.cash.movements.create(client, {
          registerId: reg.id,
          type,
          amount: round2(value),
          description: String(description).trim().slice(0, 200)
        });
        return rows[0];
      });
    },
    async close({ informedCash, notes }) {
      return withTx(async (client) => {
        // ordem de locks fixa: caixa primeiro, depois comandas (evita deadlock com closeOrder)
        const reg = (await repos.cash.lockOpen(client)).rows[0];
        if (!reg) throw httpError(409, "cash_not_open", "Nao ha caixa aberto");
        const openOrders = await repos.orders.listOpen(client);
        if (openOrders.rowCount > 0) {
          const tables = openOrders.rows.map(r => r.table_number).join(", ");
          throw httpError(409, "open_orders_exist", "Feche as comandas abertas antes de fechar o caixa (mesas: " + tables + ")");
        }
        const cashSales = Number((await repos.orders.cashSalesSum(client, reg.id)).rows[0].sum);
        const movements = (await repos.cash.movements.list(client, reg.id)).rows;
        const additions = movements.filter(m => m.type === "addition").reduce((s, m) => s + Number(m.amount), 0);
        const withdrawals = movements.filter(m => m.type === "withdrawal").reduce((s, m) => s + Number(m.amount), 0);
        const expected = expectedCash({ openingAmount: reg.opening_amount, cashSales, additions, withdrawals });
        const informed = Number(informedCash);
        if (!Number.isFinite(informed) || informed < 0) {
          throw httpError(400, "invalid_informed_cash", "Dinheiro contado deve ser maior ou igual a zero");
        }
        const difference = cashDifference(informed, expected);
        const { rows } = await repos.cash.close(client, reg.id, {
          expected, informed: round2(informed), difference, notes: notes ? String(notes).slice(0, 500) : null
        });
        return serializeRegister(rows[0]);
      });
    },
    async history(filter = {}) {
      const { rows } = await repos.cash.list(pool, filter);
      return rows.map(r => serializeRegister(r));
    },
    async report(id) {
      const reg = (await repos.cash.getById(pool, id)).rows[0];
      if (!reg) throw httpError(404, "register_not_found", "Caixa nao encontrado");
      const movements = (await repos.cash.movements.list(pool, id)).rows;
      const totals = (await repos.orders.totalsByPayment(pool, id)).rows.map(r => ({
        paymentMethod: r.payment_method, total: Number(r.total), count: r.count
      }));
      const sales = (await repos.orders.byRegister(pool, id)).rows;
      const orders = [];
      for (const sale of sales) {
        const items = (await repos.orders.items.list(pool, sale.id)).rows;
        orders.push({
          id: sale.id,
          tableNumber: sale.table_number,
          paymentMethod: sale.payment_method,
          total: Number(sale.total),
          closedAt: sale.closed_at,
          items: items.map(i => ({
            productName: i.product_name, unitPrice: Number(i.unit_price),
            quantity: i.quantity, lineTotal: Number(i.line_total)
          }))
        });
      }
      const salesTotal = totals.reduce((s, t) => s + t.total, 0);
      return {
        register: serializeRegister(reg),
        movements: movements.map(m => ({ id: m.id, type: m.type, amount: Number(m.amount), description: m.description, createdAt: m.created_at })),
        totalsByPayment: totals,
        salesTotal,
        orders
      };
    }
  };
}
