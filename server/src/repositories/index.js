export function createRepositories() {
  return {
    tables: {
      list: (db, empresaId) => {
        const clauses = [];
        const params = [];
        if (empresaId) { params.push(empresaId); clauses.push("t.empresa_id = $" + params.length); }
        const where = clauses.length ? "WHERE " + clauses.join(" AND ") : "";
        return db.query(

          "select t.id, t.number, t.label, o.id as open_order_id, coalesce(sum(oi.line_total), 0) as open_total, coalesce(sum(oi.quantity), 0)::int as open_items from dining_tables t left join orders o on o.table_id = t.id and o.status = 'open' left join order_items oi on oi.order_id = o.id " + where + " group by t.id, t.number, o.id order by t.number",
          params
        );
      },
      getById: (db, id, empresaId) => {
        const params = [id];
        let where = "where id = $" + params.length;
        if (empresaId) { params.push(empresaId); where += " AND empresa_id = $" + params.length; }
        return db.query("select * from dining_tables " + where, params);
      },
      lockById: (db, id, empresaId) => {
        const params = [id];
        let where = "where id = $" + params.length;
        if (empresaId) { params.push(empresaId); where += " AND empresa_id = $" + params.length; }
        return db.query("select * from dining_tables " + where + " for update", params);
      },
      create: (db, number, label, empresaId) => db.query(

        "insert into dining_tables (number, label, empresa_id) values ($1, $2, $3) returning *",
        [number, label ?? null, empresaId ?? null],
      ),
      remove: (db, id, empresaId) => {
        const params = [id];
        let where = "where id = $" + params.length;
        if (empresaId) { params.push(empresaId); where += " AND empresa_id = $" + params.length; }
        return db.query("delete from dining_tables " + where + " returning id", params);
      },
      hasOpenOrder: (db, id, empresaId) => {
        const params = [id];
        let where = "where table_id = $" + params.length + " and status = 'open'";
        if (empresaId) { params.push(empresaId); where += " AND empresa_id = $" + params.length; }
        return db.query("select 1 from orders " + where, params);
      },
    },
    orders: {
      getById: (db, id, empresaId) => {
        const params = [id];
        let where = "where id = $" + params.length;
        if (empresaId) { params.push(empresaId); where += " AND empresa_id = $" + params.length; }
        return db.query("select * from orders " + where, params);
      },
      lockById: (db, id, empresaId) => {
        const params = [id];
        let where = "where id = $" + params.length;
        if (empresaId) { params.push(empresaId); where += " AND empresa_id = $" + params.length; }
        return db.query("select * from orders " + where + " for update", params);
      },
      listOpen: (db, empresaId) => {
        const params = [];
        let where = "where status = 'open'";
        if (empresaId) { params.push(empresaId); where += " AND empresa_id = $" + params.length; }
        return db.query("select * from orders " + where + " for update", params);
      },
      getOpenByTable: (db, tableId, empresaId) => {
        const params = [tableId];
        let where = "where table_id = $" + params.length + " and status = 'open'";
        if (empresaId) { params.push(empresaId); where += " AND empresa_id = $" + params.length; }
        return db.query("select * from orders " + where, params);
      },
      create: (db, { tableId, tableNumber, customerName, empresaId }) => db.query(

        "insert into orders (table_id, table_number, customer_name, empresa_id, status, opened_at) values ($1, $2, $3, $4, 'open', now()) returning *",
        [tableId, tableNumber, customerName ?? null, empresaId ?? null],
      ),
      close: (db, id, { paymentMethod, total, subtotal, surcharge, cashRegisterId, empresaId }) => db.query(

        "update orders set status = 'closed', payment_method = $2, total = $3, subtotal = $4, surcharge = $5, cash_register_id = $6, closed_at = now(), updated_at = now() where id = $1 and ($7::uuid is null or empresa_id = $7) returning *",
        [id, paymentMethod, total, subtotal, surcharge, cashRegisterId, empresaId ?? null],
      ),
      cancel: (db, id, empresaId) => db.query(

        "update orders set status = 'cancelled', cancelled_at = now(), updated_at = now() where id = $1 and ($2::uuid is null or empresa_id = $2) returning *",
        [id, empresaId ?? null],
      ),
      cashSalesSum: (db, registerId) => db.query(

        "select coalesce(sum(total), 0) as sum from orders where cash_register_id = $1 and status = 'closed' and payment_method = 'Dinheiro'",
        [registerId],
      ),
      byRegister: (db, registerId, empresaId) => db.query(

        "select * from orders where cash_register_id = $1 and status = 'closed' and ($2::uuid is null or empresa_id = $2) order by closed_at",
        [registerId, empresaId ?? null],
      ),
      totalsByPayment: (db, registerId, empresaId) => db.query(

        "select payment_method, coalesce(sum(total), 0) as total, count(*)::int as count from orders where cash_register_id = $1 and status = 'closed' and ($2::uuid is null or empresa_id = $2) group by payment_method order by payment_method",
        [registerId, empresaId ?? null],
      ),
      items: {
        list: (db, orderId, empresaId) => {
          const params = [orderId];
          let where = "where oi.order_id = $" + params.length;
          if (empresaId) { params.push(empresaId); where += " AND o.empresa_id = $" + params.length; }
          return db.query(

            "select oi.* from order_items oi join orders o on o.id = oi.order_id " + where + " order by oi.created_at",
            params,
          );
        },
        findByProduct: (db, orderId, productId, empresaId) => {
          const params = [orderId, productId];
          let where = "where oi.order_id = $1::uuid and oi.product_id = $2::uuid";
          if (empresaId) { params.push(empresaId); where += " AND o.empresa_id = $" + params.length; }
          return db.query("select oi.* from order_items oi join orders o on o.id = oi.order_id " + where, params);
        },
        getById: (db, orderId, itemId, empresaId) => {
          const params = [orderId, itemId];
          let where = "where oi.order_id = $1::uuid and oi.id = $2::uuid";
          if (empresaId) { params.push(empresaId); where += " AND o.empresa_id = $" + params.length; }
          return db.query("select oi.* from order_items oi join orders o on o.id = oi.order_id " + where, params);
        },
        insert: (db, item, empresaId) => db.query(

          "insert into order_items (order_id, product_id, product_name, unit_price, quantity, line_total) values ($1::uuid, $2::uuid, $3, $4, $5, $6) returning *",
          [item.orderId, item.productId, item.productName, item.unitPrice, item.quantity, item.lineTotal],
        ),
        updateQuantity: (db, id, quantity, lineTotalValue, empresaId) => db.query(

        "update order_items oi set quantity = $2, line_total = $3 where oi.id = $1::uuid and ($4::uuid is null or exists (select 1 from orders o where o.id = oi.order_id and o.empresa_id = $4)) returning oi.*",
        [id, quantity, lineTotalValue, empresaId ?? null],
        ),
        remove: (db, id, empresaId) => db.query(
        "delete from order_items oi where oi.id = $1::uuid and ($2::uuid is null or exists (select 1 from orders o where o.id = oi.order_id and o.empresa_id = $2))",
        [id, empresaId ?? null],
      ),
      },
    },
    categories: {
      list: (db, empresaId) => {
        const params = [];
        let where = "";
        if (empresaId) { params.push(empresaId); where = "where c.empresa_id = $" + params.length; }
        return db.query(

          "select c.*, (select count(*) from products p where p.category_id = c.id) as product_count from categories c " + where + " order by c.position, c.name",
          params,
        );
      },
      getById: (db, id, empresaId) => {
        const params = [id];
        let where = "where id = $" + params.length;
        if (empresaId) { params.push(empresaId); where += " AND empresa_id = $" + params.length; }
        return db.query("select * from categories " + where, params);
      },
      create: (db, { name, position }, empresaId) => db.query(

        "insert into categories (name, position, empresa_id) values ($1, $2, $3) returning *",
        [name, position, empresaId ?? null],
      ),
      update: (db, id, { name, active, position }, empresaId) => {
        const params = [id];
        let sets = [];
        if (name !== undefined) { params.push(name); sets.push("name = $" + params.length); }
        if (active !== undefined) { params.push(active); sets.push("active = $" + params.length); }
        if (position !== undefined) { params.push(position); sets.push("position = $" + params.length); }
        sets.push("updated_at = now()");
        let where = "where id = $1::uuid";
        if (empresaId) { params.push(empresaId); where += " AND empresa_id = $" + params.length; }
        return db.query(

          "update categories set " + sets.join(", ") + " " + where + " returning *",
          params,
        );
      },
      remove: (db, id, empresaId) => {
        const params = [id];
        let where = "where id = $" + params.length;
        if (empresaId) { params.push(empresaId); where += " AND empresa_id = $" + params.length; }
        return db.query("delete from categories " + where + " returning id", params);
      },
    },
    products: {
      list: (db, { activeOnly } = {}, empresaId) => {
        const params = [];
        let where = "";
        const conditions = [];
        if (activeOnly) { params.push(true); conditions.push("active = $" + params.length); }
        if (empresaId) { params.push(empresaId); conditions.push("empresa_id = $" + params.length); }
        if (conditions.length) where = "where " + conditions.join(" AND ");
        return db.query("select * from products " + where + " order by name", params);
      },
      getById: (db, id, empresaId) => {
        const params = [id];
        let where = "where id = $1::uuid";
        if (empresaId) { params.push(empresaId); where += " AND empresa_id = $" + params.length; }
        return db.query("select * from products " + where, params);
      },
      create: (db, p, empresaId) => db.query(

        "insert into products (category_id, name, description, price, active, empresa_id) values ($1::uuid, $2, $3, $4, $5, $6) returning *",
        [p.categoryId, p.name, p.description, p.price, p.active, empresaId ?? null],
      ),
      update: (db, id, p, empresaId) => {
        const params = [id];
        let sets = [];
        if (p.categoryId !== undefined) { params.push(p.categoryId); sets.push("category_id = $" + params.length); }
        if (p.name !== undefined) { params.push(p.name); sets.push("name = $" + params.length); }
        if (p.description !== undefined) { params.push(p.description); sets.push("description = $" + params.length); }
        if (p.price !== undefined) { params.push(p.price); sets.push("price = $" + params.length); }
        if (p.active !== undefined) { params.push(p.active); sets.push("active = $" + params.length); }
        sets.push("updated_at = now()");
        let where = "where id = $1::uuid";
        if (empresaId) { params.push(empresaId); where += " AND empresa_id = $" + params.length; }
        return db.query(

          "update products set " + sets.join(", ") + " " + where + " returning *",
          params,
        );
      },
      isInOpenOrder: (db, id, empresaId) => {
        const params = [id];
        let where = "where oi.product_id = $1::uuid and o.status = 'open'";
        if (empresaId) { params.push(empresaId); where += " AND o.empresa_id = $" + params.length; }
        return db.query("select 1 from order_items oi join orders o on o.id = oi.order_id " + where + " limit 1", params);
      },
      remove: (db, id, empresaId) => {
        const params = [id];
        let where = "where id = $" + params.length;
        if (empresaId) { params.push(empresaId); where += " AND empresa_id = $" + params.length; }
        return db.query("delete from products " + where + " returning id", params);
      },
      setImagePath: (db, id, imagePath, empresaId) => {
        const params = [id, imagePath];
        let where = "where id = $" + params.length;
        if (empresaId) { params.push(empresaId); where += " AND empresa_id = $" + params.length; }
        return db.query(

          "update products set image_path = $2, updated_at = now() " + where + " returning *",
          params,
        );
      },
    },
    cash: {
      getOpen: (db, empresaId) => {
        const params = [];
        let where = "where status = 'open'";
        if (empresaId) { params.push(empresaId); where += " AND empresa_id = $" + params.length; }
        return db.query("select * from cash_registers " + where, params);
      },
      lockOpen: (db, empresaId) => {
        const params = [];
        let where = "where status = 'open'";
        if (empresaId) { params.push(empresaId); where += " AND empresa_id = $" + params.length; }
        return db.query("select * from cash_registers " + where + " for update", params);
      },
      getById: (db, id, empresaId) => {
        const params = [id];
        let where = "where id = $" + params.length;
        if (empresaId) { params.push(empresaId); where += " AND empresa_id = $" + params.length; }
        return db.query("select * from cash_registers " + where, params);
      },
      create: (db, openingAmount, empresaId) => db.query(

        "insert into cash_registers (status, opening_amount, empresa_id) values ('open', $1, $2) returning *",
        [openingAmount, empresaId ?? null],
      ),
      close: (db, id, { expected, informed, difference, notes, empresaId }) => db.query(

        "update cash_registers set status = 'closed', closed_at = now(), expected_cash = $2, informed_cash = $3, difference = $4, notes = $5 where id = $1 and ($6::uuid is null or empresa_id = $6) returning *",
        [id, expected, informed, difference, notes ?? null, empresaId ?? null],
      ),
      list: (db, { from, to } = {}, empresaId) => {
        const params = [];
        const clauses = [];
        if (from) { params.push(from); clauses.push("(opened_at at time zone 'America/Sao_Paulo')::date >= $" + params.length); }
        if (to) { params.push(to); clauses.push("(opened_at at time zone 'America/Sao_Paulo')::date <= $" + params.length); }
        if (empresaId) { params.push(empresaId); clauses.push("empresa_id = $" + params.length); }
        const where = clauses.length ? "where " + clauses.join(" and ") : "";
        return db.query("select * from cash_registers " + where + " order by opened_at desc limit 200", params);
      },
      movements: {
        create: (db, { registerId, type, amount, description }, empresaId) => db.query(

          "insert into cash_movements (cash_register_id, type, amount, description) values ($1, $2, $3, $4) returning *",
          [registerId, type, amount, description],
        ),
        list: (db, registerId, empresaId) => db.query(

          "select cm.* from cash_movements cm join cash_registers cr on cr.id = cm.cash_register_id where cm.cash_register_id = $1 and ($2::uuid is null or cr.empresa_id = $2) order by cm.created_at",
          [registerId, empresaId ?? null],
        ),
      },
    },
    superadmin: {
      pendentes: (db) => db.query(
        "select id, email, nome, created_at from usuarios where status = $1 order by created_at",
        ["pendente"],
      ),
      setStatusPendenteGuard: (db, id, status) => db.query(
        "update usuarios set status = $2, updated_at = now() where id = $1 and status = 'pendente' returning id, email",
        [id, status],
      ),
      alvoPorId: (db, id) => db.query(
        "select id, email, nome, role, empresa_id, status from usuarios where id = $1",
        [id],
      ),
      empresas: (db) => db.query(
        "select e.id, e.nome, e.created_at, e.billing_status, e.trial_ends_at, e.isento_cobranca, (e.asaas_subscription_id is not null) as tem_assinatura, e.cobranca_valor, e.billing_updated_at, e.cpf_cnpj, (select count(*) from usuarios u where u.empresa_id = e.id)::int as usuarios, (select count(*) from orders o where o.empresa_id = e.id and o.status = 'closed')::int as comandas_fechadas from empresas e order by e.created_at desc",
        [],
      ),
      // Billing (spec v2 §9.7): leitura + guards idempotentes/atômicos.
      billingEmpresaPorId: (db, id) => db.query(
        "select id, billing_status, isento_cobranca, asaas_subscription_id, trial_ends_at from empresas where id = $1",
        [id],
      ),
      isentarEmpresaGuard: (db, id) => db.query(
        "update empresas set isento_cobranca = true, billing_status = 'isenta', billing_updated_at = now() where id = $1 and not (isento_cobranca and billing_status = 'isenta') returning id",
        [id],
      ),
      retomarEmpresaGuard: (db, id) => db.query(
        "update empresas set isento_cobranca = false, billing_status = 'aguardando_pagamento', billing_updated_at = now() where id = $1 and billing_status in ('isenta', 'cancelada') returning id",
        [id],
      ),
      cancelarEmpresaGuard: (db, id) => db.query(
        "update empresas set isento_cobranca = false, billing_status = 'cancelada', billing_updated_at = now() where id = $1 and asaas_subscription_id is not null and billing_status <> 'cancelada' returning id",
        [id],
      ),
      usuariosDaEmpresa: (db, empresaId) => db.query(
        "select id, email, nome, role from usuarios where empresa_id = $1 order by email",
        [empresaId],
      ),
      auditoria: (db) => db.query(
        "select attempt_id, actor_usuario_id, action, target_email, resultado, motivo, ip, dispositivo, sistema, created_at from audit_log order by created_at desc limit 100",
        [],
      ),
    },
    auditLog: {
      registrar: (db, a) => db.query(
        "insert into audit_log (attempt_id, actor_usuario_id, action, target_usuario_id, target_email, resultado, motivo, detalhe, ip, user_agent, dispositivo, sistema) values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12) returning id",
        [a.attemptId, a.actorId ?? null, a.action, a.targetId ?? null, a.targetEmail ?? null, a.resultado ?? null, a.motivo ?? null, a.detalhe ?? null, a.ip ?? null, a.userAgent ?? null, a.dispositivo ?? null, a.sistema ?? null],
      ),
      atualizarResultado: (db, attemptId, resultado, motivo) => db.query(
        "update audit_log set resultado = $2, motivo = $3 where attempt_id = $1 and action = 'reset_senha_tentativa'",
        [attemptId, resultado, motivo],
      ),
    },
  };
}
