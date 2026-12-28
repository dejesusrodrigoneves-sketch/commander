import { dayKeySaoPaulo } from "../domain/dates.js?v=lat3";

export function createStatsService({ pool }) {
  return {
    async today({ empresaId } = {}) {
      const date = dayKeySaoPaulo(new Date());
      const { rows } = await pool.query(
        "select coalesce(sum(total), 0) as total, count(*)::int as sales from orders where status = 'closed' and (closed_at at time zone 'America/Sao_Paulo')::date = $1::date and ($2::uuid is null or empresa_id = $2)",
        [date, empresaId ?? null]
      );
      return { date, total: Number(rows[0].total), sales: rows[0].sales };
    }
  };
}
