export function createRepositories() {
  return {
    tables: {
      list: (db) => db.query("select t.id, t.number, t.label, o.id as open_order_id, coalesce(sum(oi.line_total), 0) as open_total, coalesce(sum(oi.quantity), 0)::int as open_items from dining_tables t left join orders o on o.table_id = t.id and o.status = 'open' left join order_items oi on oi.order_id = o.id group by t.id, t.number, o.id order by t.number"),
      getById: (db, id) => db.query("select * from dining_tables where id = $1", [id]),
      lockById: (db, id) => db.query("select * from dining_tables where id = $1 for update", [id]),
      create: (db, number, label) => db.query("insert into dining_tables (number, label) values ($1, $2) returning *", [number, label ?? null]),
      remove: (db, id) => db.query("delete from dining_tables where id = $1 returning id", [id]),
      hasOpenOrder: (db, id) => db.query("select 1 from orders where table_id = $1 and status = 'open'", [id])
    },
    orders: {
      getById: (db, id) => db.query("select * from orders where id = $1", [id]),
      lockById: (db, id) => db.query("select * from orders where id = $1 for update", [id]),
      listOpen: (db) => db.query("select * from orders where status = 'open' for update"),
      getOpenByTable: (db, tableId) => db.query("select * from orders where table_id = $1 and status = 'open'", [tableId]),
      create: (db, { tableId, tableNumber, customerName }) => db.query(
        "insert into orders (table_id, table_number, customer_name, status, opened_at) values ($1, $2, $3, 'open', now()) returning *",
        [tableId, tableNumber, customerName ?? null]
      ),
      close: (db, id, { paymentMethod, total, subtotal, surcharge, cashRegisterId }) => db.query(
        "update orders set status = 'closed', payment_method = $2, total = $3, subtotal = $4, surcharge = $5, cash_register_id = $6, closed_at = now(), updated_at = now() where id = $1 returning *",
        [id, paymentMethod, total, subtotal, surcharge, cashRegisterId]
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
        getById: (db, orderId, itemId) => db.query("select * from order_items where order_id = $1 and id = $2", [orderId, itemId]),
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
    categories: {
      list: (db) => db.query("select c.*, (select count(*) from products p where p.category_id = c.id) as product_count from categories c order by c.position, c.name"),
      getById: (db, id) => db.query("select * from categories where id = $1", [id]),
      create: (db, { name, position }) => db.query(
        "insert into categories (name, position) values ($1, $2) returning *",
        [name, position]
      ),
      update: (db, id, { name, active, position }) => db.query(
        "update categories set name = coalesce($2, name), active = coalesce($3, active), position = coalesce($4, position), updated_at = now() where id = $1 returning *",
        [id, name ?? null, active ?? null, position ?? null]
      ),
      remove: (db, id) => db.query("delete from categories where id = $1 returning id", [id])
    },
    products: {
      list: (db, { activeOnly } = {}) => db.query(
        "select * from products" + (activeOnly ? " where active = true" : "") + " order by name"
      ),
      getById: (db, id) => db.query("select * from products where id = $1", [id]),
      create: (db, p) => db.query(
        "insert into products (category_id, name, description, price, active) values ($1, $2, $3, $4, $5) returning *",
        [p.categoryId, p.name, p.description, p.price, p.active]
      ),
      update: (db, id, p) => db.query(
        "update products set category_id = coalesce($2, category_id), name = coalesce($3, name), description = coalesce($4, description), price = coalesce($5, price), active = coalesce($6, active), updated_at = now() where id = $1 returning *",
        [id, p.categoryId ?? null, p.name ?? null, p.description ?? null, p.price ?? null, p.active ?? null]
      ),
      isInOpenOrder: (db, id) => db.query("select 1 from order_items oi join orders o on o.id = oi.order_id where oi.product_id = $1 and o.status = 'open' limit 1", [id]),
      remove: (db, id) => db.query("delete from products where id = $1 returning id", [id]),
      setImagePath: (db, id, imagePath) => db.query(
        "update products set image_path = $2, updated_at = now() where id = $1 returning *",
        [id, imagePath]
      )
    },
    importLocks: {
      getByHash: (db, hash) => db.query("select * from import_locks where content_hash = $1", [hash]),
      create: (db, { hash, result }) => db.query(
        "insert into import_locks (content_hash, result) values ($1, $2) returning *",
        [hash, JSON.stringify(result)]
      )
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
        if (from) { params.push(from); clauses.push("(opened_at at time zone 'America/Sao_Paulo')::date >= $" + params.length + "::date"); }
        if (to) { params.push(to); clauses.push("(opened_at at time zone 'America/Sao_Paulo')::date <= $" + params.length + "::date"); }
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
