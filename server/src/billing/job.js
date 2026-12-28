// Job de reconciliação de cobrança (spec v2 §9.5; B1.1/N-06).
// - Advisory lock: instâncias múltiplas não duplicam (pg_try_advisory_lock).
// - Trial expira aqui como redundância do gate lazy.
// - Inadimplência por tolerância consulta o Asaas (GETs com throttle do client).
// - Saga retry: isenta/cancelada com assinatura ainda ACTIVE no Asaas recebe DELETE de novo.
// - Per-empresa try/catch: falha de uma não derruba o resto.

export const BILLING_JOB_LOCK_KEY = 7263847263;

// Juros de atraso CDC (spec v3 §4.22): rótulo por dias de atraso — contagem desde o
// 1º dia após o vencimento (J3); até `cancelamento` dias segue como está; a partir de
// `tolerancia` dias => "inadimplente"; a partir de `cancelamento` dias => "cancelada"
// (cancelamento automático no 30º dia, D12). D11=b: esta função SÓ decide o rótulo —
// nunca elimina a cobrança no Asaas (a dívida permanece viva).
export function statusPorAtraso(diasAtraso, { tolerancia = 3, cancelamento = 30 } = {}) {
  if (diasAtraso >= cancelamento) return "cancelada";
  if (diasAtraso >= tolerancia) return "inadimplente";
  return null;
}

export async function runBillingJob({ pool, asaas, now = Date.now(), diasTolerancia = 3, valorMensal = null, diasCancelamento = 30 }) {
  if (!pool) return { skipped: true, reason: "no_pool" };
  const client = await pool.connect();
  let locked = false;
  try {
    const lockRes = await client.query("select pg_try_advisory_lock($1) as locked", [BILLING_JOB_LOCK_KEY]);
    locked = Boolean(lockRes.rows[0] && lockRes.rows[0].locked);
    if (!locked) return { skipped: true, reason: "lock" };

    const out = { trialsExpirados: 0, inadimplentes: 0, canceladas: 0, sagaRefed: 0, pixCriadas: 0, errors: [] };

    // 1) Trials vencidos => aguardando_pagamento (gate já bloqueia lazy; aqui persiste).
    const t = await client.query(
      "update empresas set billing_status = 'aguardando_pagamento', billing_updated_at = now() where billing_status = 'trial' and trial_ends_at < $1 and isento_cobranca = false returning id",
      [new Date(now).toISOString()]
    );
    out.trialsExpirados = t.rowCount ?? t.rows.length;

    // 2) Empresas ativas com assinatura: reconcilia OVERDUE acima da tolerância.
    const ativas = await client.query(
      "select id, asaas_subscription_id from empresas where billing_status = 'ativa' and asaas_subscription_id is not null"
    );
    for (const e of ativas.rows) {
      try {
        if (!asaas) continue;
        const cob = await asaas.listarCobrancas(e.asaas_subscription_id);
        const pend = ((cob && cob.data) || []).filter((p) => p.status === "OVERDUE");
        const tolerado = pend.filter((p) => p.dueDate && (now - new Date(p.dueDate).getTime()) / 86400000 >= diasTolerancia);
        if (tolerado.length) {
          await client.query("update empresas set billing_status = 'inadimplente', billing_updated_at = now() where id = $1", [e.id]);
          out.inadimplentes++;
        }
      } catch (err) {
        out.errors.push({ id: e.id, message: err.message });
      }
    }

    // 4) Pix avulsa (spec pix-avulsa §3.2): empresa billing_method='pix' ganha a
    // cobrança do mês quando não há PIX aberta; OVERDUE ≥ tolerância => inadimplente.
    const pixEmps = await client.query(
      "select id, asaas_customer_id, asaas_subscription_id, billing_status from empresas where billing_method = 'pix' and asaas_customer_id is not null and billing_status in ('ativa', 'trial', 'inadimplente', 'aguardando_pagamento')"
    );
    for (const e of pixEmps.rows) {
      try {
        if (!asaas) continue;
        // R2 (plano 409-correction): subscription legada residual em empresa pix é
        // cancelada best-effort aqui (saga retry); falha entra em errors sem abortar.
        if (e.asaas_subscription_id) {
          try {
            await asaas.cancelarAssinatura(e.asaas_subscription_id);
            await client.query("update empresas set asaas_subscription_id = null, billing_updated_at = now() where id = $1", [e.id]);
          } catch (errCancel) {
            out.errors.push({ id: e.id, message: "saga subscription legada: " + errCancel.message });
          }
        }
        const list = await asaas.listarCobrancasPorCustomer(e.asaas_customer_id);
        const items = (list && list.data) || [];
        const open = items.find((p) => p.billingType === "PIX" && ["PENDING", "OVERDUE"].includes(p.status));
        if (!open) {
          // Guard (seleção ampliada p/ cancelamento 30d): não emitir mensalidade nova
          // para empresa já inadimplente — ela não "renasce" cobrança aqui.
          if (e.billing_status === "ativa" || e.billing_status === "trial") {
            await asaas.criarCobrancaPixAvulsa({ customer: e.asaas_customer_id, value: valorMensal, dueDate: pixDueDate(now), externalReference: e.id, description: "Assinatura Commander — mensalidade" });
            out.pixCriadas++;
          }
        } else if (open.status === "OVERDUE" && open.dueDate) {
          // Juros de atraso CDC (spec v3 §4.22): registro de acompanhamento até 29 dias (J4);
          // cancelamento automático no 30º dia (D12); dívida viva (D11=b) — a cobrança no
          // Asaas NÃO é eliminada aqui, só o rótulo muda.
          const dias = (now - new Date(open.dueDate).getTime()) / 86400000;
          const target = statusPorAtraso(dias, { tolerancia: diasTolerancia, cancelamento: diasCancelamento });
          if (target && target !== e.billing_status) {
            await client.query("update empresas set billing_status = $1, billing_updated_at = now() where id = $2", [target, e.id]);
            if (target === "cancelada") out.canceladas++;
            else out.inadimplentes++;
          }
        }
      } catch (err) {
        out.errors.push({ id: e.id, message: err.message });
      }
    }

    // 3) Saga retry: isenta/cancelada cuja assinatura ainda está ACTIVE no Asaas.
    const sagas = await client.query(
      "select id, asaas_subscription_id from empresas where billing_status in ('isenta', 'cancelada') and asaas_subscription_id is not null"
    );
    for (const e of sagas.rows) {
      try {
        if (!asaas) continue;
        const sub = await asaas.buscarAssinatura(e.asaas_subscription_id);
        if (sub && sub.status === "ACTIVE") {
          await asaas.cancelarAssinatura(e.asaas_subscription_id);
          out.sagaRefed++;
        }
      } catch (err) {
        out.errors.push({ id: e.id, message: err.message });
      }
    }

    return out;
  } finally {
    if (locked) {
      try { await client.query("select pg_advisory_unlock($1)", [BILLING_JOB_LOCK_KEY]); } catch { /* best-effort */ }
    }
    client.release();
  }
}

// Vencimento da cobrança pix do mês: dia 5 do mês corrente se hoje <= 5, senão mês seguinte.
export function pixDueDate(now) {
  const d = new Date(now);
  const target = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 5));
  if (d.getUTCDate() > 5) target.setUTCMonth(target.getUTCMonth() + 1);
  return target.toISOString().slice(0, 10);
}
