// Gate de cobrança (spec v2 §9.4; B0.7).
// Hook global: hooks de instância rodam antes dos preHandlers de rota, então o gate
// resolve a sessão por conta própria (mesma fonte do requireAuth) e NUNCA interpreta
// falha de sessão como rota pública; erro de dados é fail-closed (500).
import { getSession } from "../auth/store.js?v=lat3";

// Allowlist por método + prefixo exato (não substring).
const ALLOWLIST = [
  { methods: null, prefixes: ["/api/auth", "/api/billing", "/api/webhooks", "/api/health", "/api/superadmin"] },
  { methods: ["POST"], prefixes: ["/api/companies"] }
];

function pathOf(url) {
  return String(url || "").split("?")[0];
}

export function inAllowlist(method, url) {
  const p = pathOf(url);
  for (const rule of ALLOWLIST) {
    if (rule.methods && !rule.methods.includes(method)) continue;
    for (const pre of rule.prefixes) {
      if (p === pre || p.startsWith(pre + "/")) return true;
    }
  }
  return false;
}

export function createBillingGate({ config, pool, resolveSession }) {
  const billing = (config && config.billing) || {};
  const resolve = resolveSession || (async (req) => {
    const id = (req.cookies && (req.cookies.session || req.cookies["__Host-session"])) || null;
    return id ? getSession(id) : null;
  });

  return async function requireBillingAtivo(req, reply) {
    if (billing.gateEnabled === false) return; // kill switch (H-B0.12)
    const method = String(req.method || "GET").toUpperCase();
    if (method === "GET" || method === "HEAD" || method === "OPTIONS") return; // somente leitura
    if (inAllowlist(method, req.url)) return;

    const session = await resolve(req);
    if (!session) return; // rota pública real: requireAuth responde 401 depois
    if (!session.empresaId) return; // superadmin global

    let row = null;
    try {
      const res = await pool.query(
        "select billing_status, trial_ends_at, isento_cobranca from empresas where id = $1",
        [session.empresaId]
      );
      row = res.rows[0] || null;
    } catch (err) {
      // B0.7(c): erro de dados nunca libera mutação.
      reply.code(500).send({ error: { code: "billing_gate_indisponivel", message: "Falha ao verificar situacao de cobranca" } });
      return;
    }
    if (!row) return; // empresa inexistente: a camada de auth lida
    if (row.isento_cobranca === true) return;

    const blocked = ["aguardando_pagamento", "inadimplente", "cancelada"];
    if (blocked.includes(row.billing_status)) {
      reply.code(402).send({ error: { code: "billing_inativo", status: row.billing_status, trialEndsAt: row.trial_ends_at } });
      return;
    }
    // Trial lazy (invariante 7): expira no request, não depende do job.
    if (row.billing_status === "trial" && row.trial_ends_at && new Date(row.trial_ends_at).getTime() < Date.now()) {
      reply.code(402).send({ error: { code: "billing_inativo", status: "trial_expirado", trialEndsAt: row.trial_ends_at } });
    }
  };
}
