// server/src/notify/resend.js — cliente Resend único (spec v2 §7/D10).
// Lazy: key só no backend; fetch injetável para testes. NUNCA lança — retorna {id?} ou {error}.

const RESEND_API = "https://api.resend.com/emails";
const DEV_FROM = "Commander <onboarding@resend.dev>"; // dev sem domínio verificado

export function createResendClient({ apiKey = null, fromEmail = null, fetchImpl = globalThis.fetch, timeoutMs = 10000 } = {}) {
  const configured = Boolean(apiKey);
  const from = fromEmail || DEV_FROM;
  return {
    configured,
    from,
    async sendSecurityAccessEmail({ to, subject, html, text, idempotencyKey }) {
      if (!configured) return { error: "not_configured" };
      if (!to) return { error: "missing_to" };
      // Idempotency-Key (doc Resend): evita e-mail duplicado em retry de rede.
      // Única por request, expira 24h, máx 256 chars. Só vai quando informada.
      const headers = { authorization: "Bearer " + apiKey, "content-type": "application/json" };
      if (idempotencyKey) headers["Idempotency-Key"] = String(idempotencyKey);
      let ctrl = null;
      let timer = null;
      try {
        ctrl = new AbortController();
        timer = setTimeout(() => ctrl.abort(), timeoutMs);
        const res = await fetchImpl(RESEND_API, {
          method: "POST",
          signal: ctrl.signal,
          headers,
          body: JSON.stringify({ from, to: [to], subject, html, text }),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) return { error: (data && (data.message || data.name)) || "resend_http_" + res.status };
        return { id: data && data.id };
      } catch (e) {
        return { error: e && e.message ? e.message : "resend_unknown" };
      } finally {
        if (timer) clearTimeout(timer);
      }
    },
  };
}
