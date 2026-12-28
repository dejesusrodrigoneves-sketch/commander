// Eventos de webhook Asaas (spec v2 §9.3; B0.2/B0.3/H-B0.2b/H-F5).
// - Persistir ANTES do 200: INSERT … ON CONFLICT (source,event_id) DO NOTHING;
//   conflito => 200 duplicado sem reproessar.
// - Resolvedor de empresa em ordem: external_reference -> subscription -> customer (B0.4).
// - Guardas de estado (B0.1.1): nenhum evento transiciona isenta/cancelada.
// - CONFIRMED/RECEIVED/CHECKOUT_PAID => ativa; OVERDUE com tolerância;
//   REFUNDED/CHARGEBACK => requer_revisao sem revogar (D2); desconhecido => ignorado.

const KNOWN_TYPES = new Set([
  "PAYMENT_CREATED", "PAYMENT_AWAITING_RISK_ANALYSIS", "PAYMENT_APPROVED_BY_RISK_ANALYSIS",
  "PAYMENT_REPROVED_BY_RISK_ANALYSIS", "PAYMENT_AUTHORIZED", "PAYMENT_UPDATED",
  "PAYMENT_CONFIRMED", "PAYMENT_RECEIVED", "PAYMENT_CREDIT_CARD_CAPTURE_REFUSED",
  "PAYMENT_ANTICIPATED", "PAYMENT_OVERDUE", "PAYMENT_DELETED", "PAYMENT_RESTORED",
  "PAYMENT_REFUNDED", "PAYMENT_PARTIALLY_REFUNDED", "PAYMENT_REFUND_IN_PROGRESS",
  "PAYMENT_REFUND_DENIED", "PAYMENT_RECEIVED_IN_CASH_UNDONE",
  "PAYMENT_CHARGEBACK_REQUESTED", "PAYMENT_AWAITING_CHARGEBACK_REVERSAL", "PAYMENT_CHARGEBACK_DISPUTE",
  "SUBSCRIPTION_CREATED", "SUBSCRIPTION_UPDATED", "SUBSCRIPTION_INACTIVATED", "SUBSCRIPTION_DELETED",
  "CHECKOUT_CREATED", "CHECKOUT_PAID", "CHECKOUT_CANCELED", "CHECKOUT_EXPIRED"
]);

const CONFIRMAR = new Set(["PAYMENT_CONFIRMED", "PAYMENT_RECEIVED", "CHECKOUT_PAID"]);
const REVISA = new Set([
  "PAYMENT_REFUNDED", "PAYMENT_PARTIALLY_REFUNDED", "PAYMENT_REFUND_IN_PROGRESS",
  "PAYMENT_REFUND_DENIED", "PAYMENT_CHARGEBACK_REQUESTED",
  "PAYMENT_AWAITING_CHARGEBACK_REVERSAL", "PAYMENT_CHARGEBACK_DISPUTE"
]);

const DAY = 86400000;

export async function resolverEmpresa(pool, event) {
  const p = event.payment || {};
  const candidates = [];
  if (event.externalReference) candidates.push(["id", event.externalReference]);
  if (p.subscription) candidates.push(["asaas_subscription_id", p.subscription]);
  if (p.customer) candidates.push(["asaas_customer_id", p.customer]);
  for (const [col, val] of candidates) {
    const { rows } = await pool.query(`select id from empresas where ${col} = $1`, [val]);
    if (rows[0]) return rows[0].id;
  }
  return null;
}

export async function processarEventoWebhook({ pool, event, now = Date.now(), diasTolerancia = 3 }) {
  // (1) persistir ANTES de qualquer transição
  const ins = await pool.query(
    "insert into billing_eventos (source, event_id, event_type, payment_id, subscription_id, customer_id, external_reference, status) values ('asaas', $1, $2, $3, $4, $5, $6, 'pendente') on conflict (source, event_id) do nothing returning id",
    [event.id, event.event, (event.payment && event.payment.id) || null, (event.payment && event.payment.subscription) || null, (event.payment && event.payment.customer) || null, event.externalReference || null]
  );
  if (!ins.rows.length) {
    const ex = await pool.query("select status from billing_eventos where source = 'asaas' and event_id = $1", [event.id]);
    return { duplicado: true, status: (ex.rows[0] || {}).status || "pendente" };
  }
  const eventId = ins.rows[0].id;
  const tipo = event.event;
  const marca = async (status) => {
    await pool.query(`update billing_eventos set status = '${status}', processado_em = now(), tentativas = tentativas + 1 where id = $1`, [eventId]);
  };

  if (!KNOWN_TYPES.has(tipo)) {
    await marca("ignorado");
    return { processado: false, ignorado: true };
  }

  const empresaId = await resolverEmpresa(pool, event);
  if (!empresaId) {
    await marca("processado");
    return { processado: true, semDono: true };
  }

  const emp = await pool.query("select billing_status, isento_cobranca, asaas_subscription_id, trial_ends_at from empresas where id = $1", [empresaId]);
  const row = (emp.rows || [])[0] || {};
  const terminal = row.isento_cobranca === true || row.billing_status === "isenta" || row.billing_status === "cancelada";

  if (CONFIRMAR.has(tipo)) {
    const subId = (event.subscription && event.subscription.id) || (event.payment && event.payment.subscription) || null;
    if (subId && !row.asaas_subscription_id) {
      await pool.query("update empresas set asaas_subscription_id = $1, billing_updated_at = now() where id = $2", [subId, empresaId]);
    }
    if (!terminal) {
      await pool.query("update empresas set billing_status = 'ativa', billing_updated_at = now() where id = $1", [empresaId]);
    }
    await marca("processado");
    return { processado: true, empresaId, ativa: !terminal };
  }

  if (tipo === "PAYMENT_OVERDUE") {
    const due = event.payment && event.payment.dueDate ? new Date(event.payment.dueDate).getTime() : NaN;
    const atrasoDias = isFinite(due) ? Math.floor((now - due) / DAY) : 0;
    if (!terminal && atrasoDias >= diasTolerancia) {
      await pool.query("update empresas set billing_status = 'inadimplente', billing_updated_at = now() where id = $1", [empresaId]);
      await marca("processado");
      return { processado: true, empresaId, inadimplente: true, atrasoDias };
    }
    await marca("processado");
    return { processado: true, empresaId, inadimplente: false, atrasoDias };
  }

  if (REVISA.has(tipo)) {
    await pool.query("update billing_eventos set requer_revisao = true where id = $1", [eventId]);
    await marca("processado");
    return { processado: true, empresaId, revisao: true };
  }

  // SUBSCRIPTION_CREATED/UPDATED e demais: grava subscription se local vazio; sem transição de acesso.
  const subId2 = (event.subscription && event.subscription.id) || (event.payment && event.payment.subscription) || null;
  if (subId2 && !row.asaas_subscription_id) {
    await pool.query("update empresas set asaas_subscription_id = $1, billing_updated_at = now() where id = $2", [subId2, empresaId]);
  }
  await marca("processado");
  return { processado: true, empresaId };
}
