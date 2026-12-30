import Fastify from "fastify";
import helmet from "@fastify/helmet";
import cors from "@fastify/cors";
import rateLimit from "@fastify/rate-limit";
import multipart from "@fastify/multipart";
import cookie from "@fastify/cookie";
import { healthRoutes } from "./routes/health.js";
import { tablesRoutes } from "./routes/tables.js";
import { ordersRoutes } from "./routes/orders.js";
import { cashRoutes } from "./routes/cash.js";
import { catalogRoutes } from "./routes/catalog.js";
import { importsRoutes } from "./routes/imports.js";
import { statsRoutes } from "./routes/stats.js";
import { authRoutes } from "./routes/auth.js";
import { companiesRoutes } from "./routes/companies.js";
import { superadminRoutes } from "./routes/superadmin.js";
import { createBillingGate } from "./billing/gate.js";
import { billingRoutes } from "./routes/billing.js";
import { securityRoutes } from "./routes/security.js";
import { resendWebhookRoutes } from "./routes/webhooks-resend.js";
import { privacidadeRoutes } from "./routes/privacidade.js";
import { createAuthClients } from "./auth/clients.js";
import { resetRedisClient } from "./auth/store.js";

export async function createApp(deps = {}) {
  const app = Fastify({ logger: false, trustProxy: deps.config?.trustProxy ?? false });
  app.decorate("config", deps.config);
  app.decorate("pool", deps.pool);
  app.decorate("storage", deps.storage);
  app.decorate("services", deps.services);
  app.decorate("repos", deps.repos ?? null);
  app.decorate("asaasClient", deps.asaasClient || null);
  app.decorate("adminClient", deps.adminClient || null);
  app.decorate("migrations", deps.migrations ?? null);

  // Autenticacao resolvida em tempo de execucao e NUNCA no escopo do modulo:
  // configuracao ausente/invalida nao derruba o processo — apenas degrada as rotas
  // /api/auth para 503 com diagnostico (causa do loop de deploy na Railway).
  // deps.auth permite injetar clientes prontos (testes e cenários offline)
  let auth = null;
  try {
    auth = deps.auth || createAuthClients(deps.config || {});
    console.log("[app] autenticação configurada (Supabase Auth + Redis)");
  } catch (error) {
    auth = {
      supabase: null,
      redis: null,
      error: error.message,
      code: error.code || "auth_misconfigured"
    };
    console.error("[app] autenticação DEGRADADA (/api/auth responderá 503):", error.message);
  }
  app.decorate("auth", auth);

  app.addHook("onClose", async () => {
    if (auth && auth.redis) resetRedisClient({ close: true });
  });

  await app.register(helmet);
  await app.register(cookie, {
    secret: process.env.SESSION_SECRET || 'dev-secret-change-me',
    hook: 'onRequest',
    parseOptions: {}
  });
  const origins = deps.config?.allowedOrigins ?? true;
  await app.register(cors, { origin: Array.isArray(origins) && origins.includes("*") ? true : origins ?? true, credentials: true, exposedHeaders: ["x-server-timing-total", "x-server-timing-auth"] });
  // Webhook excluido do global (H-B0.15): tem rate limit dedicado em routes/billing.js.
  await app.register(rateLimit, { max: 100, timeWindow: "1 minute", allowList: (request) => String(request.url).startsWith("/api/webhooks/") });
  await app.register(multipart, { limits: { fileSize: 10 * 1024 * 1024, files: 1 } });

  // Gate de cobrança (spec v2 §9.4): hook global; no-op sem config.billing/pool.
  if (deps.config?.billing && deps.pool) {
    app.addHook("preHandler", createBillingGate({ config: deps.config, pool: deps.pool }));
  }

  app.setNotFoundHandler((request, reply) => {
    reply.status(404).send({ error: { code: "not_found", message: "Rota nao encontrada" } });
  });

  // Diagnóstico de latência (spec pix-overlay §latência): total por request via header.
  app.addHook("onRequest", async (req) => { req.__timingT0 = process.hrtime.bigint(); });
  app.addHook("onSend", async (req, reply, payload) => {
    if (req.__timingT0) {
      const ms = Number((process.hrtime.bigint() - req.__timingT0) / 1000000n);
      reply.header("x-server-timing-total", ms);
    }
    return payload;
  });

  app.setErrorHandler((error, request, reply) => {
    const isValidation = error.name === "ZodError" || Array.isArray(error.validation);
    const status = isValidation ? 400 : error.statusCode && error.statusCode >= 400 ? error.statusCode : 500;
    if (status >= 500) {
      console.error("[api] erro interno:", {
        message: error.message,
        code: error.code,
        detail: error.detail,
        hint: error.hint,
        constraint: error.constraint,
        table: error.table,
        column: error.column,
        where: error.where,
        schema: error.schema,
        severity: error.severity,
        file: error.file,
        line: error.line,
        routine: error.routine,
        stack: error.stack
      });
    }
    reply.status(status).send({
      error: {
        code: isValidation ? "invalid_body" : status >= 500 ? "internal_error" : error.code || "bad_request",
        message: isValidation ? "Corpo da requisicao invalido" : status >= 500 ? "Erro interno do servidor" : error.message
      }
    });
  });

  // Rota raiz SEM prefixo — info da API (valida que o servico certo esta no dominio)
  app.get("/", async () => ({
    name: "Commander API",
    version: "1.0.0",
    status: "ok",
    time: new Date().toISOString(),
    docs: "/api/health",
    endpoints: {
      health: "/api/health",
      healthStrict: "/api/health/strict",
      tables: "/api/tables",
      orders: "/api/orders",
      cash: "/api/cash",
      catalog: "/api/catalog",
      imports: "/api/imports",
      stats: "/api/stats",
      auth: "/api/auth",
      companies: "/api/companies"
    }
  }));

  // Verificacao de propriedade de dominio para o Strix (token publico, nao sensivel).
  // Sobreposivel via STRIX_VERIFY_API caso o asset seja re-registrado.
  app.get("/.well-known/strix-verify.txt", async (_request, reply) => {
    reply.header("content-type", "text/plain; charset=utf-8");
    return process.env.STRIX_VERIFY_API || "strix-verify-c2fced500d1071df9aa00eaae109b919";
  });

  await app.register(healthRoutes, { prefix: "/api" });
  await app.register(tablesRoutes, { prefix: "/api" });
  await app.register(ordersRoutes, { prefix: "/api" });
  await app.register(cashRoutes, { prefix: "/api" });
  await app.register(catalogRoutes, { prefix: "/api" });
  await app.register(importsRoutes, { prefix: "/api" });
  await app.register(statsRoutes, { prefix: "/api" });
  await app.register(companiesRoutes, { prefix: "/api" });
  await app.register(superadminRoutes, { prefix: "/api" });
  await app.register(billingRoutes, { prefix: "/api" });
  // O prefixo inclui /auth: o frontend (src/js/auth.js) chama /api/auth/login,
  // /api/auth/me etc. Registrar em /api expunha as rotas como /api/login (404 no login).
  await app.register(authRoutes, { prefix: "/api/auth" });
  await app.register(securityRoutes, { prefix: "/api/security" });
  await app.register(resendWebhookRoutes, { prefix: "/api/webhooks" });
  // Página pública de privacidade (LGPD) — sem prefixo /api (rota /privacidade).
  await app.register(privacidadeRoutes);
  return app;
}
