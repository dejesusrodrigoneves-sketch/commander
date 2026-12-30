// server/src/routes/webhooks-resend.js — POST /api/webhooks/resend (plano 2026-12-29, Task 2).
// Parser ESCOPADO ao plugin captura o corpo BRUTO (buffer) p/ verificação Svix (a signature
// quebra se re-serializar o JSON). Fail-closed: sem RESEND_WEBHOOK_SECRET → 503 (nunca aceitar
// webhook não verificado). Erro de processamento → 500 (Resend reentrega, at-least-once).
import { verifyResendWebhook, handleResendEvent } from "../notify/webhook.js";

export async function resendWebhookRoutes(app) {
  app.addContentTypeParser("application/json", { parseAs: "buffer" }, (req, body, done) => {
    req.rawBody = body;
    try { done(null, body && body.length ? JSON.parse(body.toString("utf8")) : {}); } catch (e) { done(e); }
  });

  app.post("/resend", async (req, reply) => {
    const secret = app.config?.resendWebhookSecret || null;
    if (!secret) return reply.code(503).send({ error: { code: "webhook_not_configured", message: "RESEND_WEBHOOK_SECRET ausente" } });
    const v = verifyResendWebhook({ secret, rawBody: req.rawBody || "", headers: req.headers });
    if (!v.ok) return reply.code(401).send({ error: { code: "webhook_signature_invalid", message: "Assinatura inválida" } });
    try {
      const r = await handleResendEvent(app.pool, req.body || {});
      return { received: true, ...r };
    } catch (err) {
      console.error("[webhook/resend] erro:", err.message);
      return reply.code(500).send({ error: { code: "webhook_process_error", message: "Falha ao processar evento" } });
    }
  });
}
