import crypto from "node:crypto";
import { httpError } from "../domain/errors.js?v=lat3";
import { legacyPayloadSchema, stableHash, summarizeLegacy } from "../domain/legacy-import.js?v=lat3";
import { PAYMENT_METHODS } from "./orders.js?v=lat3";
import { lineTotal } from "../domain/money.js?v=lat3";

const IMPORT_LOCK_KEY = "commander-legacy-import";

export function createImportLegacyService({ pool, repos }) {
  async function isEligible(client) {
    for (const table of ["categories", "products", "dining_tables", "orders", "cash_registers"]) {
      const { rowCount } = await client.query("select 1 from " + table + " limit 1");
      if (rowCount > 0) return false;
    }
    const locks = await client.query("select 1 from import_locks limit 1");
    return locks.rowCount === 0;
  }

  async function doImport(client, parsed) {
    const { products, tables, history } = parsed.data;
    const productIdMap = {};
    const tableIdMap = {};
    const catIdByLower = {};

    const catNames = [...new Set(products.map(p => p.category.trim()).filter(Boolean))];
    for (const name of catNames) {
      const { rows } = await client.query(
        "insert into categories (name) values ($1) on conflict (lower(btrim(name))) do update set name = categories.name returning id, name",
        [name]
      );
      catIdByLower[rows[0].name.trim().toLowerCase()] = rows[0].id;
    }

    for (const p of products) {
      const id = crypto.randomUUID();
      productIdMap[p.id] = id;
      await client.query(
        "insert into products (id, category_id, name, price, active) values ($1, $2, $3, $4, $5)",
        [id, catIdByLower[p.category.trim().toLowerCase()], p.name, p.price, p.active !== false]
      );
    }

    for (const t of tables) {
      const id = crypto.randomUUID();
      tableIdMap[String(t.id)] = id;
      const number = Number.isInteger(Number(t.id)) && Number(t.id) > 0 ? Number(t.id) : null;
      if (number == null) throw httpError(400, "invalid_legacy_table", "Mesa legada sem numero valido: " + t.id);
      await client.query("insert into dining_tables (id, number) values ($1, $2)", [id, number]);
    }

    async function insertItems(orderId, items) {
      for (const item of items) {
        const productId = item.productId ? productIdMap[item.productId] || null : null;
        await client.query(
          "insert into order_items (order_id, product_id, product_name, unit_price, quantity, line_total) values ($1, $2, $3, $4, $5, $6)",
          [orderId, productId, item.name, item.price, item.quantity, lineTotal(item.price, item.quantity)]
        );
      }
    }

    let openCount = 0;
    for (const t of tables) {
      if (!t.openedAt) continue;
      openCount++;
      const orderId = crypto.randomUUID();
      await client.query(
        "insert into orders (id, table_id, table_number, status, opened_at, source) values ($1, $2, $3, 'open', $4, 'legacy_localstorage')",
        [orderId, tableIdMap[String(t.id)], Number(t.id), t.openedAt]
      );
      await insertItems(orderId, t.items);
    }

    let salesCount = 0;
    for (const sale of history) {
      salesCount++;
      if (!PAYMENT_METHODS.includes(sale.payment)) {
        throw httpError(400, "invalid_legacy_payment", "Venda legada com forma de pagamento desconhecida: " + sale.payment);
      }
      const orderId = crypto.randomUUID();
      await client.query(
        "insert into orders (id, table_id, table_number, status, payment_method, total, opened_at, closed_at, source) values ($1, $2, $3, 'closed', $4, $5, null, $6, 'legacy_localstorage')",
        [orderId, tableIdMap[String(sale.table)] || null, Number(sale.table) || 0, sale.payment, sale.total, sale.closedAt]
      );
      await insertItems(orderId, sale.items);
    }

    return { categories: catNames.length, products: products.length, tables: tables.length, openOrders: openCount, closedSales: salesCount };
  }

  return {
    preview(payload) {
      return summarizeLegacy(legacyPayloadSchema.parse(payload));
    },
    async confirm(payload) {
      const parsed = legacyPayloadSchema.parse(payload);
      const hash = stableHash(parsed);
      const existing = await repos.importLocks.getByHash(pool, hash);
      if (existing.rows[0]) return { ...existing.rows[0].result, idempotent: true };
      const client = await pool.connect();
      try {
        await client.query("begin");
        await client.query("select pg_advisory_xact_lock(hashtext($1))", [IMPORT_LOCK_KEY]);
        const again = await repos.importLocks.getByHash(client, hash);
        if (again.rows[0]) {
          await client.query("commit");
          return { ...again.rows[0].result, idempotent: true };
        }
        if (!(await isEligible(client))) {
          throw httpError(409, "import_not_allowed", "O banco ja possui dados; a importacao legada esta bloqueada");
        }
        const imported = await doImport(client, parsed);
        const result = { imported, contentHash: hash };
        await repos.importLocks.create(client, { hash, result });
        await client.query("commit");
        return { ...result, idempotent: false };
      } catch (e) {
        await client.query("rollback");
        throw e;
      } finally {
        client.release();
      }
    }
  };
}
