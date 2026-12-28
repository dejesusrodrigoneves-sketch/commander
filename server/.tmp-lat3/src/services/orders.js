export const CARD_SURCHARGES = Object.freeze({
  "Cartão de débito": 0.02,
  "Cartão de crédito": 0.06
});

export function calculateSurcharge(paymentMethod, amount) {
  const rate = CARD_SURCHARGES[paymentMethod];
  if (!rate) return 0;
  return Math.round(amount * rate * 100) / 100;
}

import { httpError } from "../domain/errors.js?v=lat3";
import { lineTotal, orderTotal } from "../domain/money.js?v=lat3";

export const PAYMENT_METHODS = ["Pix", "Dinheiro", "Cartão de crédito", "Cartão de débito"];

function serializeOrder(order, items, extra = {}) {
  return {
    id: order.id,
    tableId: order.table_id,
    tableNumber: order.table_number,
    customerName: order.customer_name ?? null,
    cashRegisterId: order.cash_register_id,
    status: order.status,
    paymentMethod: order.payment_method,
    total: order.status === "open" ? orderTotal(items) : Number(order.total),
    subtotal: extra.subtotal ?? (order.status === "open" ? orderTotal(items) : Number(order.subtotal) || Number(order.total)),
    surcharge: extra.surcharge ?? (Number(order.surcharge) || 0),
    openedAt: order.opened_at,
    closedAt: order.closed_at,
    cancelledAt: order.cancelled_at,
    items: items.map(i => ({
      itemId: i.id,
      productId: i.product_id,
      productName: i.product_name,
      unitPrice: Number(i.unit_price),
      quantity: i.quantity,
      lineTotal: Number(i.line_total)
    }))
  };
}

function withTx(pool, fn) {
  // os handlers usam closure sobre os argumentos do método, então basta executar já
  return (async () => {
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
  })();
}

function createOrdersService_internal({ pool, repos }) {
  async function lockOpenOrder(client, orderId, empresaId) {
    const order = (await repos.orders.lockById(client, orderId, empresaId)).rows[0];
    if (!order) throw httpError(404, "order_not_found", "Comanda nao encontrada");
    if (order.status !== "open") throw httpError(409, "order_not_open", "Comanda nao esta aberta");
    return order;
  }

  async function getOrderWithItems(db, id, empresaId) {
    const order = (await repos.orders.getById(db, id, empresaId)).rows[0];
    if (!order) throw httpError(404, "order_not_found", "Comanda nao encontrada");
    const items = (await repos.orders.items.list(db, id, empresaId)).rows;
    return serializeOrder(order, items);
  }

  return {
    open: (tableId, empresaId) => withTx(pool, async (client) => {
      const table = (await repos.tables.lockById(client, tableId, empresaId)).rows[0];
      if (!table) throw httpError(404, "table_not_found", "Mesa nao encontrada");
      const existing = await repos.orders.getOpenByTable(client, tableId, empresaId);
      if (existing.rowCount > 0) throw httpError(409, "order_already_open", "Mesa ja possui comanda aberta");
      const order = (await repos.orders.create(client, { tableId, tableNumber: table.number, customerName: table.label ?? null, empresaId })).rows[0];
      return serializeOrder(order, []);
    }),
    get: (id, empresaId) => getOrderWithItems(pool, id, empresaId),
    receipt: (id, empresaId) => getOrderWithItems(pool, id, empresaId),
    addItem: (orderId, productId, empresaId) => withTx(pool, async (client) => {
      try {
        await lockOpenOrder(client, orderId);
        const product = (await repos.products.getById(client, productId, empresaId)).rows[0];
        if (!product || !product.active) throw httpError(409, "product_unavailable", "Produto indisponivel para venda");
        const existing = (await repos.orders.items.findByProduct(client, orderId, productId, empresaId)).rows[0];
        if (existing) {
          const qty = existing.quantity + 1;
          await repos.orders.items.updateQuantity(client, existing.id, qty, lineTotal(existing.unit_price, qty), empresaId);
        } else {
          await repos.orders.items.insert(client, {
            orderId,
            productId,
            empresaId,
            productName: product.name,
            unitPrice: product.price,
            quantity: 1,
            lineTotal: lineTotal(product.price, 1)
          });
        }
        return getOrderWithItems(client, orderId, empresaId);
      } catch (err) {
        // Log detalhado do erro PostgreSQL para diagnostico
        // Converter erros PostgreSQL em httpError com codigo adequado
        if (err.code === '42501') {
          throw httpError(403, "insufficient_privileges", "Voce nao tem permissao para acessar este pedido");
        }
        if (err.code === '23503') {
          throw httpError(400, "invalid_reference", "Referencia invalida para pedido ou produto");
        }
        if (err.code === '23502') {
          throw httpError(400, "missing_required_field", "Campo obrigatorio ausente");
        }
        if (err.code === '23505') {
          throw httpError(409, "duplicate_item", "Item ja existe na comanda");
        }
        if (err.statusCode) throw err; // ja e um httpError
        throw httpError(500, "database_error", "Erro ao adicionar item ao pedido");
      }
    }),
    setItemQuantity: (orderId, productId, quantity, empresaId) => withTx(pool, async (client) => {
      await lockOpenOrder(client, orderId);
      const q = Number(quantity);
      if (!Number.isInteger(q) || q < 0) throw httpError(400, "invalid_quantity", "Quantidade deve ser inteiro maior ou igual a zero");
      const item = (await repos.orders.items.findByProduct(client, orderId, productId, empresaId)).rows[0];
      if (!item) throw httpError(404, "item_not_found", "Item nao encontrado na comanda");
      if (q === 0) {
        await repos.orders.items.remove(client, item.id, empresaId);
      } else {
        await repos.orders.items.updateQuantity(client, item.id, q, lineTotal(item.unit_price, q), empresaId);
      }
      return getOrderWithItems(client, orderId);
    }),
    removeItem: (orderId, productId, empresaId) => withTx(pool, async (client) => {
      await lockOpenOrder(client, orderId);
      const item = (await repos.orders.items.findByProduct(client, orderId, productId, empresaId)).rows[0];
      if (!item) throw httpError(404, "item_not_found", "Item nao encontrado na comanda");
      await repos.orders.items.remove(client, item.id, empresaId);
      return getOrderWithItems(client, orderId);
    }),
    setItemQuantityById: (orderId, itemId, quantity, empresaId) => withTx(pool, async (client) => {
      await lockOpenOrder(client, orderId);
      const q = Number(quantity);
      if (!Number.isInteger(q) || q < 0) throw httpError(400, "invalid_quantity", "Quantidade deve ser inteiro maior ou igual a zero");
      const item = (await repos.orders.items.getById(client, orderId, itemId, empresaId)).rows[0];
      if (!item) throw httpError(404, "item_not_found", "Item nao encontrado na comanda");
      if (q === 0) await repos.orders.items.remove(client, item.id, empresaId);
      else await repos.orders.items.updateQuantity(client, item.id, q, lineTotal(item.unit_price, q), empresaId);
      return getOrderWithItems(client, orderId);
    }),
    removeItemById: (orderId, itemId, empresaId) => withTx(pool, async (client) => {
      await lockOpenOrder(client, orderId);
      const item = (await repos.orders.items.getById(client, orderId, itemId, empresaId)).rows[0];
      if (!item) throw httpError(404, "item_not_found", "Item nao encontrado na comanda");
      await repos.orders.items.remove(client, item.id, empresaId);
      return getOrderWithItems(client, orderId);
    }),
    cancel: (orderId, empresaId) => withTx(pool, async (client) => {
      await lockOpenOrder(client, orderId);
      const order = (await repos.orders.cancel(client, orderId, empresaId)).rows[0];
      const items = (await repos.orders.items.list(client, orderId, empresaId)).rows;
      return serializeOrder(order, items);
    }),
    close: (orderId, paymentMethod, empresaId) => withTx(pool, async (client) => {
      // ordem de locks fixa em todo lugar: caixa primeiro, depois comanda (evita deadlock)
      const register = (await repos.cash.lockOpen(client, empresaId)).rows[0];
      if (!register) throw httpError(409, "cash_required", "Abra o caixa antes de fechar a conta");
      await lockOpenOrder(client, orderId);
      if (!PAYMENT_METHODS.includes(paymentMethod)) throw httpError(400, "invalid_payment", "Forma de pagamento invalida");
      const items = (await repos.orders.items.list(client, orderId, empresaId)).rows;
      if (items.length === 0) throw httpError(409, "empty_order", "Comanda sem itens nao pode ser fechada");
      const subtotal = orderTotal(items);
      const surcharge = calculateSurcharge(paymentMethod, subtotal);
      const total = subtotal + surcharge;
      const closed = (await repos.orders.close(client, orderId, {
        paymentMethod, total, subtotal, surcharge, cashRegisterId: register.id, empresaId
      })).rows[0];
      // Auto-remoção da mesa (feature): a comanda acabou de fechar — não há comanda aberta.
      // Mesma transação: ou fecha+remove, ou nada (atomicidade). Comanda órfã (table_id
      // NULL) pula a remoção; mesa já removida afeta 0 linhas (idempotente).
      let mesaRemovida = false;
      if (closed.table_id) {
        await repos.tables.remove(client, closed.table_id, empresaId);
        mesaRemovida = true;
      }
      return { ...serializeOrder(closed, items, { subtotal, surcharge }), surcharge, subtotal, mesaRemovida };
    })
  };
}

export function createOrdersService({ pool, repos }) {
  return createOrdersService_internal({ pool, repos });
}

export { createOrdersService_internal as createOrdersService_exported, serializeOrder };
