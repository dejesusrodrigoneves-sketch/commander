import { httpError } from "../domain/errors.js";
import { lineTotal, orderTotal } from "../domain/money.js";

export const PAYMENT_METHODS = ["Pix", "Dinheiro", "Cartão de crédito", "Cartão de débito"];

function serialize(order, items) {
  return {
    id: order.id,
    tableId: order.table_id,
    tableNumber: order.table_number,
    cashRegisterId: order.cash_register_id,
    status: order.status,
    paymentMethod: order.payment_method,
    total: Number(order.total),
    openedAt: order.opened_at,
    closedAt: order.closed_at,
    cancelledAt: order.cancelled_at,
    items: items.map(i => ({
      productId: i.product_id,
      productName: i.product_name,
      unitPrice: Number(i.unit_price),
      quantity: i.quantity,
      lineTotal: Number(i.line_total)
    }))
  };
}

export function createOrdersService({ pool, repos }) {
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

  async function lockOpenOrder(client, orderId) {
    const order = (await repos.orders.lockById(client, orderId)).rows[0];
    if (!order) throw httpError(404, "order_not_found", "Comanda nao encontrada");
    if (order.status !== "open") throw httpError(409, "order_not_open", "Comanda nao esta aberta");
    return order;
  }

  async function getOrderWithItems(db, id) {
    const order = (await repos.orders.getById(db, id)).rows[0];
    if (!order) throw httpError(404, "order_not_found", "Comanda nao encontrada");
    const items = (await repos.orders.items.list(db, id)).rows;
    return serialize(order, items);
  }

  return {
    open: (tableId) => withTx(async (client) => {
      const table = (await repos.tables.lockById(client, tableId)).rows[0];
      if (!table) throw httpError(404, "table_not_found", "Mesa nao encontrada");
      const existing = await repos.orders.getOpenByTable(client, tableId);
      if (existing.rowCount > 0) throw httpError(409, "order_already_open", "Mesa ja possui comanda aberta");
      const order = (await repos.orders.create(client, { tableId, tableNumber: table.number })).rows[0];
      return serialize(order, []);
    }),
    get: (id) => getOrderWithItems(pool, id),
    receipt: (id) => getOrderWithItems(pool, id),
    addItem: (orderId, productId) => withTx(async (client) => {
      await lockOpenOrder(client, orderId);
      const product = (await repos.products.getById(client, productId)).rows[0];
      if (!product || !product.active) throw httpError(409, "product_unavailable", "Produto indisponivel para venda");
      const existing = (await repos.orders.items.findByProduct(client, orderId, productId)).rows[0];
      if (existing) {
        const qty = existing.quantity + 1;
        await repos.orders.items.updateQuantity(client, existing.id, qty, lineTotal(product.price, qty));
      } else {
        await repos.orders.items.insert(client, {
          orderId,
          productId,
          productName: product.name,
          unitPrice: product.price,
          quantity: 1,
          lineTotal: lineTotal(product.price, 1)
        });
      }
      return getOrderWithItems(client, orderId);
    }),
    setItemQuantity: (orderId, productId, quantity) => withTx(async (client) => {
      await lockOpenOrder(client, orderId);
      const q = Number(quantity);
      if (!Number.isInteger(q) || q < 0) throw httpError(400, "invalid_quantity", "Quantidade deve ser inteiro maior ou igual a zero");
      const item = (await repos.orders.items.findByProduct(client, orderId, productId)).rows[0];
      if (!item) throw httpError(404, "item_not_found", "Item nao encontrado na comanda");
      if (q === 0) {
        await repos.orders.items.remove(client, item.id);
      } else {
        await repos.orders.items.updateQuantity(client, item.id, q, lineTotal(item.unit_price, q));
      }
      return getOrderWithItems(client, orderId);
    }),
    removeItem: (orderId, productId) => withTx(async (client) => {
      await lockOpenOrder(client, orderId);
      const item = (await repos.orders.items.findByProduct(client, orderId, productId)).rows[0];
      if (!item) throw httpError(404, "item_not_found", "Item nao encontrado na comanda");
      await repos.orders.items.remove(client, item.id);
      return getOrderWithItems(client, orderId);
    }),
    cancel: (orderId) => withTx(async (client) => {
      await lockOpenOrder(client, orderId);
      const order = (await repos.orders.cancel(client, orderId)).rows[0];
      const items = (await repos.orders.items.list(client, orderId)).rows;
      return serialize(order, items);
    }),
    close: (orderId, paymentMethod) => withTx(async (client) => {
      // ordem de locks fixa em todo lugar: caixa primeiro, depois comanda (evita deadlock)
      const register = (await repos.cash.lockOpen(client)).rows[0];
      if (!register) throw httpError(409, "cash_required", "Abra o caixa antes de fechar a conta");
      await lockOpenOrder(client, orderId);
      if (!PAYMENT_METHODS.includes(paymentMethod)) throw httpError(400, "invalid_payment", "Forma de pagamento invalida");
      const items = (await repos.orders.items.list(client, orderId)).rows;
      if (items.length === 0) throw httpError(409, "empty_order", "Comanda sem itens nao pode ser fechada");
      const total = orderTotal(items);
      const closed = (await repos.orders.close(client, orderId, {
        paymentMethod, total, cashRegisterId: register.id
      })).rows[0];
      return serialize(closed, items);
    })
  };
}
