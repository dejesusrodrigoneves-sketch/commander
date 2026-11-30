export function createRepositories() {
  return {
    tables: {
      list: (db) => db.query("select t.id, t.number, o.id as open_order_id from dining_tables t left join orders o on o.table_id = t.id and o.status = 'open' order by t.number"),
      getById: (db, id) => db.query("select * from dining_tables where id = $1", [id]),
      lockById: (db, id) => db.query("select * from dining_tables where id = $1 for update", [id]),
      create: (db, number) => db.query("insert into dining_tables (number) values ($1) returning *", [number]),
      remove: (db, id) => db.query("delete from dining_tables where id = $1 returning id", [id]),
      hasOpenOrder: (db, id) => db.query("select 1 from orders where table_id = $1 and status = 'open'", [id])
    },
    orders: {
      getById: (db, id) => db.query("select * from orders where id = $1", [id]),
      lockById: (db, id) => db.query("select * from orders where id = $1 for update", [id]),
      listOpen: (db) => db.query("select * from orders where status = 'open' for update"),
      getOpenByTable: (db, tableId) => db.query("select * from orders where table_id = $1 and status = 'open'", [tableId]),
      create: (db, { tableId, tableNumber }) => db.query(
        "insert into orders (table_id, table_number, status, opened_at) values ($1, $2, 'open', now()) returning *",
        [tableId, tableNumber]
      ),
      close: (db, id, { paymentMethod, total, cashRegisterId }) => db.query(
        "update orders set status = 'closed', payment_method = $2, total = $3, cash_register_id = $4, closed_at = now(), updated_at = now() where id = $1 returning *",
        [id, paymentMethod, total, cashRegisterId]
      ),
      cancel: (db, id) => db.query(
        "update orders set status = 'cancelled', cancelled_at = now(), updated_at = now() where id = $1 returning *",
        [id]
      ),
      cashSalesSum: (db, registerId) => db.query(
        "select coalesce(sum(total), 0) as sum from orders where cash_register_id = $1 and status = 'closed' and payment_method = 'Dinheiro'",
        [registerId]
      ),
      byRegister: (db, registerId) => db.query(
        "select * from orders where cash_register_id = $1 and status = 'closed' order by closed_at",
        [registerId]
      ),
      totalsByPayment: (db, registerId) => db.query(
        "select payment_method, coalesce(sum(total), 0) as total, count(*)::int as count from orders where cash_register_id = $1 and status = 'closed' group by payment_method order by payment_method",
        [registerId]
      ),
      items: {
        list: (db, orderId) => db.query("select * from order_items where order_id = $1 order by created_at", [orderId]),
        findByProduct: (db, orderId, productId) => db.query("select * from order_items where order_id = $1 and product_id = $2", [orderId, productId]),
        insert: (db, item) => db.query(
          "insert into order_items (order_id, product_id, product_name, unit_price, quantity, line_total) values ($1, $2, $3, $4, $5, $6) returning *",
          [item.orderId, item.productId, item.productName, item.unitPrice, item.quantity, item.lineTotal]
        ),
        updateQuantity: (db, id, quantity, lineTotalValue) => db.query(
          "update order_items set quantity = $2, line_total = $3 where id = $1 returning *",
          [id, quantity, lineTotalValue]
        ),
        remove: (db, id) => db.query("delete from order_items where id = $1", [id])
      }
    },
    products: {
      getById: (db, id) => db.query("select * from products where id = $1", [id])
    },
    cash: {
      getOpen: (db) => db.query("select * from cash_registers where status = 'open'"),
      lockOpen: (db) => db.query("select * from cash_registers where status = 'open' for update"),
      getById: (db, id) => db.query("select * from cash_registers where id = $1", [id]),
      create: (db, openingAmount) => db.query(
        "insert into cash_registers (status, opening_amount) values ('open', $1) returning *",
        [openingAmount]
      ),
      close: (db, id, { expected, informed, difference, notes }) => db.query(
        "update cash_registers set status = 'closed', closed_at = now(), expected_cash = $2, informed_cash = $3, difference = $4, notes = $5 where id = $1 returning *",
        [id, expected, informed, difference, notes ?? null]
      ),
      list: (db, { from, to } = {}) => {
        const clauses = [];
        const params = [];
        if (from) { params.push(from); clauses.push("opened_at >= $" + params.length); }
        if (to) { params.push(to); clauses.push("opened_at <= $" + params.length); }
        const where = clauses.length ? "where " + clauses.join(" and ") : "";
        return db.query("select * from cash_registers " + where + " order by opened_at desc limit 200", params);
      },
      movements: {
        create: (db, { registerId, type, amount, description }) => db.query(
          "insert into cash_movements (cash_register_id, type, amount, description) values ($1, $2, $3, $4) returning *",
          [registerId, type, amount, description]
        ),
        list: (db, registerId) => db.query(
          "select * from cash_movements where cash_register_id = $1 order by created_at",
          [registerId]
        )
      }
    }
  };
}
