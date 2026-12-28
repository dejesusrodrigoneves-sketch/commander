import { httpError } from "../domain/errors.js?v=lat3";

export function createTablesService({ pool, repos }) {
  return {
    async list({ empresaId } = {}) {
      const { rows } = await repos.tables.list(pool, empresaId);
      return rows.map(row => ({ id: row.id, number: row.number, label: row.label ?? null, openOrderId: row.open_order_id, openTotal: Number(row.open_total), openItems: row.open_items }));
    },
    async create({ number, label, empresaId }) {
      const n = Number(number);
      if (!Number.isInteger(n) || n <= 0) {
        throw httpError(400, "invalid_table_number", "Numero da mesa deve ser inteiro positivo");
      }
      try {
        const { rows } = await repos.tables.create(pool, n, typeof label === "string" ? label.trim().slice(0, 100) || null : null, empresaId);
        return rows[0];
      } catch (e) {
        if (e.code === "23505") throw httpError(409, "table_number_taken", "Ja existe uma mesa com esse numero");
        throw e;
      }
    },
    async remove({ id, empresaId }) {
      const client = await pool.connect();
      try {
        await client.query("begin");
        const table = await repos.tables.lockById(client, id, empresaId);
        if (!table.rows[0]) throw httpError(404, "table_not_found", "Mesa nao encontrada");
        const open = await repos.tables.hasOpenOrder(client, id, empresaId);
        if (open.rowCount > 0) throw httpError(409, "table_has_open_order", "Mesa possui comanda aberta");
        const del = await repos.tables.remove(client, id, empresaId);
        if (!del.rowCount) throw httpError(404, "table_not_found", "Mesa nao encontrada");
        await client.query("commit");
        return { ok: true };
      } catch (e) {
        await client.query("rollback");
        throw e;
      } finally {
        client.release();
      }
    }
  };
}
