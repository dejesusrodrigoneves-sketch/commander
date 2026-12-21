import assert from "node:assert/strict";
import { runBillingJob } from "./src/billing/job.js";
const DAY = 86400000;
const NOW = new Date("2026-12-20T12:00:00Z").getTime();
function fakePoolJob(empresas, { locked = true } = {}) {
  const mk = async (sql, params = []) => {
    const s = sql.trim();
    if (/pg_try_advisory_lock/i.test(s)) return { rows: [{ locked }] };
    if (/pg_advisory_unlock/i.test(s)) return { rows: [{ locked: true }] };
    if (/update empresas set billing_status = 'aguardando_pagamento'/i.test(s)) {
      let n = 0;
      for (const e of empresas) if (e.billing_status === "trial" && e.trial_ends_at && new Date(e.trial_ends_at).getTime() < params[0] && !e.isento_cobranca) { e.billing_status = "aguardando_pagamento"; n++; }
      return { rows: new Array(n).fill({ id: "x" }), rowCount: n };
    }
    if (/select id, asaas_subscription_id from empresas where billing_status = 'ativa'/i.test(s)) return { rows: empresas.filter((e) => e.billing_status === "ativa" && e.asaas_subscription_id).map(({ id, asaas_subscription_id }) => ({ id, asaas_subscription_id })) };
    if (/update empresas set billing_status = 'inadimplente'/i.test(s)) { const e = empresas.find((x) => x.id === params[0]); if (e) e.billing_status = "inadimplente"; return { rows: [] }; }
    if (/billing_status in \('isenta', 'cancelada'\)/i.test(s)) return { rows: empresas.filter((e) => ["isenta", "cancelada"].includes(e.billing_status) && e.asaas_subscription_id).map(({ id, asaas_subscription_id }) => ({ id, asaas_subscription_id })) };
    return { rows: [] };
  };
  return { query: mk, connect: async () => ({ query: mk, release: () => {} }) };
}
const emp = [{ id: "e1", billing_status: "trial", trial_ends_at: new Date(NOW - DAY).toISOString(), isento_cobranca: false, asaas_subscription_id: null }];
try {
  const out = await runBillingJob({ pool: fakePoolJob(emp), asaas: null, now: NOW });
  console.log("out:", JSON.stringify(out));
  console.log("status:", emp[0].billing_status);
} catch (e) {
  console.log("THROW:", e.message);
  console.log((e.stack || "").split("\n").slice(1, 4).join("\n"));
}
process.exit(0);
