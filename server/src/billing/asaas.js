// Cliente Asaas (spec v2 §9.2). BFF-only: nunca exposto ao front.
// - externalReference em customer/checkout (confirmado na doc oficial);
//   assinatura NÃO expõe o campo no schema de criação (verificado) — mapeamento
//   de eventos de assinatura usa customer/subscription.
// - cancelamento/isenção usam DELETE (H-F3/N-03); PUT REMOVED não é usado.
// - 429 => retry com backoff (request rejeitado antes de processar, seguro);
//   timeout/5xx em POST => SEM retry cego (POST não idempotente).
// - GETs passam por throttle (limite da API: 50 concorrentes / 25k por 12h — N-06).

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export function createAsaasClient({
  baseUrl,
  apiKey,
  fetchImpl,
  timeoutMs = 10000,
  maxRetries = 3,
  getConcurrency = 50
} = {}) {
  const doFetch = fetchImpl || ((...args) => fetch(...args));

  // Throttle simples de concorrentes para GETs (fila + semaphore).
  let active = 0;
  const queue = [];
  const runNext = () => {
    while (active < getConcurrency && queue.length > 0) {
      const item = queue.shift();
      active++;
      item.fn().finally(() => { active--; runNext(); });
    }
  };
  const throttled = (fn) => new Promise((resolve, reject) => {
    queue.push({ fn: () => fn().then(resolve, reject) });
    runNext();
  });

  async function request(method, path, { body, isGet = false } = {}) {
    const exec = async () => {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), timeoutMs);
      let res;
      try {
        res = await doFetch(baseUrl + path, {
          method,
          headers: { access_token: apiKey, "Content-Type": "application/json" },
          body: body !== undefined ? JSON.stringify(body) : undefined,
          signal: controller.signal
        });
      } catch (err) {
        clearTimeout(timer);
        const e = new Error("timeout");
        e.code = "timeout";
        e.status = 0;
        throw e;
      }
      clearTimeout(timer);
      if (res.status === 429) {
        const e = new Error("rate_limited");
        e.code = "rate_limited";
        e.status = 429;
        throw e;
      }
      let data = null;
      try { data = await res.json(); } catch { /* sem corpo */ }
      if (!res.ok) {
        const first = data && Array.isArray(data.errors) ? data.errors[0] : null;
        const e = new Error((first && first.description) || (data && data.description) || ("HTTP " + res.status));
        e.status = res.status;
        e.code = (first && first.code) || "request_failed";
        e.data = data;
        throw e;
      }
      return data;
    };
    return isGet ? throttled(exec) : exec();
  }

  async function withRetry(fn) {
    let attempt = 0;
    for (;;) {
      try {
        return await fn();
      } catch (err) {
        if (err.code === "rate_limited" && attempt < maxRetries) {
          attempt++;
          await sleep(200 * Math.pow(2, attempt - 1));
          continue;
        }
        throw err;
      }
    }
  }

  const opt = (obj, key, val) => { if (val !== undefined && val !== null) obj[key] = val; return obj; };

  return {
    criarCliente: ({ name, email, cpfCnpj, externalReference }) =>
      withRetry(() => request("POST", "/v3/customers", { body: opt(opt({ name, email }, "cpfCnpj", cpfCnpj), "externalReference", externalReference) })),

    // PIX: o Asaas rejeita fine/interest em subscription PIX (parse_error em produção
    // 2026-12-20). Multa/juros de Pix são configurados no painel Asaas (conta/billingType).
    criarAssinaturaPix: ({ customer, value, nextDueDate, externalReference }) =>
      withRetry(() => request("POST", "/v3/subscriptions", {
        body: opt({ customer, billingType: "PIX", cycle: "MONTHLY", value, nextDueDate }, "externalReference", externalReference)
      })),

    criarCheckoutRecorrente: ({ customerId, value, successUrl, interest, fine, externalReference, description }) =>
      withRetry(() => request("POST", "/v3/checkouts", {
        body: opt(opt(opt({
          name: "Assinatura Commander",
          customer: customerId,
          billingTypes: ["CREDIT_CARD"],
          chargeTypes: ["RECURRENT"],
          value,
          items: [{ name: "Mensalidade Commander", description: description || "Assinatura Commander", quantity: 1, value }],
          subscription: { cycle: "MONTHLY" },
          callback: successUrl ? { successUrl, autoRedirect: true } : undefined
        }, "externalReference", externalReference), "interest", interest), "fine", fine)
      })),

    suspenderAssinatura: (id) => request("PUT", `/v3/subscriptions/${id}`, { body: { status: "INACTIVE" } }),
    cancelarAssinatura: (id) => request("DELETE", `/v3/subscriptions/${id}`),
    deletarCobranca: (id) => request("DELETE", `/v3/payments/${id}`),
    listarCobrancas: (subscriptionId) => request("GET", `/v3/payments?subscription=${encodeURIComponent(subscriptionId)}`, { isGet: true }),
    listarCobrancasPorCustomer: (customerId) => request("GET", `/v3/payments?customer=${encodeURIComponent(customerId)}`, { isGet: true }),
    buscarPorExternalReference: (ref) => request("GET", `/v3/subscriptions?externalReference=${encodeURIComponent(ref)}`, { isGet: true }),
    buscarAssinatura: (id) => request("GET", `/v3/subscriptions/${id}`, { isGet: true }),
    // spec pix-overlay §4.1: cobrança avulsa PIX + endpoint dedicado de QR (❓ n=1 produção).
    buscarCobranca: (id) => request("GET", `/v3/payments/${encodeURIComponent(id)}`, { isGet: true }),
    pixQrCode: (id) => request("GET", `/v3/payments/${encodeURIComponent(id)}/pixQrCode`, { isGet: true }),
    // Cobrança PIX avulsa (spec pix-avulsa §3.1): sem fine/interest (Asaas rejeita em PIX).
    criarCobrancaPixAvulsa: ({ customer, value, dueDate, externalReference, description }) =>
      withRetry(() => request("POST", "/v3/payments", {
        body: opt({ customer, billingType: "PIX", value, dueDate, description }, "externalReference", externalReference)
      })),
  };
}
