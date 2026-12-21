// Rotas de billing (spec v2 §9.3). BFF: o front nunca fala com o Asaas.
// - webhook com rate limit DEDICADO (600/min) e excluido do global (app.js allowList);
// - token timing-safe; sem token configurado => fail-closed 401;
// - assinatura com lock FOR UPDATE + reconciliacao por externalReference (sem retry cego);
// - checkout recorrente devolve o `link` do Asaas (CheckoutSessionResponseDTO.link).
import crypto from "node:crypto";
import rateLimit from "@fastify/rate-limit";
import { requireAuth } from "../auth/middleware.js";
import { createAsaasClient } from "../billing/asaas.js";
import { processarEventoWebhook } from "../billing/events.js";

function timingSafeEquals(a, b) {
  const ba = Buffer.from(String(a || ""));
  const bb = Buffer.from(String(b || ""));
  if (ba.length === 0 || bb.length === 0 || ba.length !== bb.length) return false;
  return crypto.timingSafeEqual(ba, bb);
}

const addDays = (n) => new Date(Date.now() + n * 86400000).toISOString().slice(0, 10);

export async function billingRoutes(app) {
  const { config, pool } = app;
  const billing = config.billing || {};
  const asaas = () => app.asaasClient || createAsaasClient({ baseUrl: billing.baseUrl, apiKey: billing.apiKey });

  // Resposta da cobrança PIX avulsa (spec pix-avulsa §3.1): invoiceUrl com fallback observado.
  const pixResposta = (p) => ({
    paymentId: p.id,
    invoiceUrl: p.invoiceUrl || "https://www.asaas.com/i/" + p.id,
    walletButtonUrl: p.walletButtonUrl || null,
    dueDate: p.dueDate,
    value: p.value
  });

  // Rate limit dedicado ao webhook (H-B0.15): global:false aqui + allowList no global (app.js).
  await app.register(rateLimit, { global: false });

  app.get("/billing/preco", async () => ({ valorMensal: billing.valorMensal, trialDias: billing.trialDays }));

  app.get("/billing/status", { preHandler: [requireAuth] }, async (req, reply) => {
    const { rows } = await pool.query(
      "select billing_status, trial_ends_at, isento_cobranca, asaas_subscription_id, cobranca_valor from empresas where id = $1",
      [req.user.empresaId]
    );
    const e = rows[0];
    if (!e) return reply.code(404).send({ error: { code: "empresa_nao_encontrada", message: "Empresa nao encontrada" } });
    const diasRestantes = e.trial_ends_at ? Math.max(0, Math.ceil((new Date(e.trial_ends_at).getTime() - Date.now()) / 86400000)) : null;
    let cobrancasPendentes = 0;
    if (billing.apiKey && e.asaas_subscription_id) {
      try {
        const data = await asaas().listarCobrancas(e.asaas_subscription_id);
        cobrancasPendentes = ((data && data.data) || []).filter((p) => ["PENDING", "OVERDUE"].includes(p.status)).length;
      } catch { cobrancasPendentes = 0; }
    }
    return {
      status: e.billing_status,
      trialEndsAt: e.trial_ends_at,
      diasRestantes,
      isento: e.isento_cobranca,
      temAssinatura: Boolean(e.asaas_subscription_id),
      valorMensal: billing.valorMensal,
      cobrancasPendentes
    };
  });

  app.post("/billing/assinatura", { preHandler: [requireAuth] }, async (req, reply) => {
    if (!billing.apiKey) return reply.code(503).send({ error: { code: "billing_indisponivel", message: "Configuracao Asaas ausente" } });
    const metodo = req.body && req.body.metodo;
    if (!["pix", "cartao"].includes(metodo)) return reply.code(400).send({ error: { code: "metodo_invalido", message: "metodo deve ser pix ou cartao" } });
    const client = asaas();
    const conn = await pool.connect();
    try {
      await conn.query("begin");
      const { rows } = await conn.query(
        "select id, cpf_cnpj, asaas_customer_id, asaas_subscription_id, billing_status, isento_cobranca from empresas where id = $1 for update",
        [req.user.empresaId]
      );
      const e = rows[0];
      if (!e) { await conn.query("rollback"); return reply.code(404).send({ error: { code: "empresa_nao_encontrada", message: "Empresa nao encontrada" } }); }

      const cpf = String((req.body.cpfCnpj || e.cpf_cnpj || "")).replace(/\D/g, "");
      if (cpf.length !== 11 && cpf.length !== 14) {
        await conn.query("rollback");
        return reply.code(400).send({ error: { code: "cpf_cnpj_obrigatorio", message: "CPF/CNPJ obrigatorio (11 ou 14 digitos)" } });
      }

      let customerId = e.asaas_customer_id;
      if (!customerId) {
        const cus = await client.criarCliente({ name: (req.body.nome || "Cliente Commander"), email: req.user.email, cpfCnpj: cpf, externalReference: e.id });
        customerId = cus.id;
        await conn.query("update empresas set asaas_customer_id = $1, cpf_cnpj = $2 where id = $3", [customerId, cpf, e.id]);
      }

      if (metodo === "pix") {
        // Pix avulsa (spec pix-avulsa §3.1): sem subscription PIX (Asaas converte em BOLETO).
        // R2/R3 (plano 2026-12-20-pix-guard-409): subscription legada ativa é cancelada
        // best-effort e o id limpo; falha do cancelamento fica para saga retry do job.
        let assinaturaAntigaCancelada = false;
        if (e.asaas_subscription_id) {
          try {
            await client.cancelarAssinatura(e.asaas_subscription_id);
            assinaturaAntigaCancelada = true;
            await conn.query("update empresas set asaas_subscription_id = null, billing_updated_at = now() where id = $1", [e.id]);
          } catch (errCancel) {
            // R2 (plano 409-correction): migração segue com flag; o id FICA para o
            // saga retry do job (limpar aqui tornaria o retry impossível).
            console.error("[billing] saga: falha ao cancelar subscription legada (job refaz o DELETE):", errCancel.message);
            assinaturaAntigaCancelada = true;
          }
        }
        // Anti-duplicado: cobrança PIX PENDING/OVERDUE existente é devolvida, não recriada.
        const cobAntes = await client.listarCobrancasPorCustomer(customerId);
        const aberta = ((cobAntes && cobAntes.data) || []).find((p) => p.billingType === "PIX" && ["PENDING", "OVERDUE"].includes(p.status));
        if (aberta) {
          await conn.query("update empresas set billing_method = 'pix', billing_updated_at = now() where id = $1", [e.id]);
          await conn.query("commit");
          return { ...pixResposta(aberta), assinaturaAntigaCancelada };
        }
        let p;
        try {
          p = await client.criarCobrancaPixAvulsa({ customer: customerId, value: billing.valorMensal, dueDate: addDays(5), externalReference: e.id, description: "Assinatura Commander — mensalidade" });
        } catch (errAsaas) {
          await conn.query("rollback");
          return reply.code(502).send({ error: { code: "pix_indisponivel", message: "Falha ao criar cobranca Pix: " + (errAsaas.message || "") } });
        }
        await conn.query("update empresas set billing_method = 'pix', billing_updated_at = now() where id = $1", [e.id]);
        await conn.query("commit");
        return { ...pixResposta(p), assinaturaAntigaCancelada };
      }

      // Reconciliacao (B0.5): nunca criar cego apos timeout; procurar no gateway antes.
      // (somente caminho assinatura: cartao/boleto — pix avulsa não usa subscription)
      let subId = e.asaas_subscription_id;
      if (!subId) {
        const found = await client.buscarPorExternalReference(e.id);
        const ativa = ((found && found.data) || []).find((s) => s.status && !["INACTIVE", "REMOVED"].includes(s.status));
        if (ativa) {
          await conn.query("update empresas set asaas_subscription_id = $1, billing_updated_at = now() where id = $2", [ativa.id, e.id]);
          await conn.query("commit");
          return reply.code(409).send({ error: { code: "assinatura_ja_existente", message: "Assinatura ja existe para esta empresa", subscriptionId: ativa.id } });
        }
      }
      if (subId) {
        await conn.query("commit");
        return reply.code(409).send({ error: { code: "assinatura_ja_existente", message: "Assinatura ja existe para esta empresa", subscriptionId: subId } });
      }

      const chk = await client.criarCheckoutRecorrente({ customerId, value: billing.valorMensal, successUrl: (config.frontendUrl || "") + "/#view-billing", interest: billing.jurosMensal, fine: billing.multaAtraso, externalReference: e.id });
      await conn.query("commit");
      return { checkoutId: chk.id, checkoutUrl: chk.link };
    } catch (err) {
      await conn.query("rollback").catch(() => {});
      throw err;
    } finally {
      conn.release();
    }
  });

  app.get("/billing/cobrancas", { preHandler: [requireAuth] }, async (req, reply) => {
    if (!billing.apiKey) return reply.code(503).send({ error: { code: "billing_indisponivel", message: "Configuracao Asaas ausente" } });
    const { rows } = await pool.query("select asaas_subscription_id, billing_method, asaas_customer_id from empresas where id = $1", [req.user.empresaId]);
    const e = rows[0];
    if (!e) return { cobrancas: [] };
    const data = e.billing_method === "pix" && e.asaas_customer_id
      ? await asaas().listarCobrancasPorCustomer(e.asaas_customer_id)
      : e.asaas_subscription_id
        ? await asaas().listarCobrancas(e.asaas_subscription_id)
        : { data: [] };
    return { cobrancas: ((data && data.data) || []).map((p) => ({ id: p.id, description: p.description, value: p.value, dueDate: p.dueDate, status: p.status, invoiceUrl: p.invoiceUrl || null })) };
  });

  app.post("/webhooks/asaas", { config: { rateLimit: { max: 600, timeWindow: "1 minute" } } }, async (req, reply) => {
    if (!billing.webhookToken || !timingSafeEquals(req.headers["asaas-access-token"], billing.webhookToken)) {
      return reply.code(401).send({ error: { code: "webhook_token_invalido", message: "Token do webhook invalido" } });
    }
    try {
      const r = await processarEventoWebhook({ pool, event: req.body || {}, diasTolerancia: billing.diasTolerancia });
      return { ok: true, ...r };
    } catch (err) {
      // 500 => Asaas reentrega (at-least-once); evento ja persistido em billing_eventos.
      return reply.code(500).send({ error: { code: "webhook_process_error", message: "Falha ao processar evento" } });
    }
  });
}
