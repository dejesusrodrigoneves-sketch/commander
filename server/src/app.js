import Fastify from "fastify";
import helmet from "@fastify/helmet";
import cors from "@fastify/cors";
import rateLimit from "@fastify/rate-limit";
import multipart from "@fastify/multipart";
import { healthRoutes } from "./routes/health.js";
import { tablesRoutes } from "./routes/tables.js";
import { ordersRoutes } from "./routes/orders.js";
import { cashRoutes } from "./routes/cash.js";
import { catalogRoutes } from "./routes/catalog.js";
import { importsRoutes } from "./routes/imports.js";
import { statsRoutes } from "./routes/stats.js";
import { authRoutes } from "./routes/auth.js";

export async function createApp(deps = {}) {
  console.log("[app] iniciando aplicação...");
  console.log("[app] allowedOrigins:", deps.config?.allowedOrigins);
  const app = Fastify({ logger: false });
  app.decorate("config", deps.config);
  app.decorate("pool", deps.pool);
  app.decorate("storage", deps.storage);
  app.decorate("services", deps.services);

  await app.register(helmet);
  const origins = deps.config?.allowedOrigins ?? true;
  await app.register(cors, { origin: Array.isArray(origins) && origins.includes("*") ? true : origins ?? true, credentials: true });
  console.log("[app] CORS configurado com credentials: true, origens:", origins);
  await app.register(rateLimit, { max: 100, timeWindow: "1 minute" });
  await app.register(multipart, { limits: { fileSize: 10 * 1024 * 1024, files: 1 } });

  app.setNotFoundHandler((request, reply) => {
    console.log("[app] 404 rota não encontrada:", request.method, request.url, "origem:", request.headers.origin);
    reply.status(404).send({ error: { code: "not_found", message: "Rota nao encontrada" } });
  });

  app.setErrorHandler((error, request, reply) => {
    const isValidation = error.name === "ZodError" || Array.isArray(error.validation);
    const status = isValidation ? 400 : error.statusCode && error.statusCode >= 400 ? error.statusCode : 500;
    if (status >= 500) console.error("[api] erro interno:", error.message);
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
      tables: "/api/tables",
      orders: "/api/orders",
      cash: "/api/cash",
      catalog: "/api/catalog",
      imports: "/api/imports",
      stats: "/api/stats"
    }
  }));

  await app.register(healthRoutes, { prefix: "/api" });
  await app.register(tablesRoutes, { prefix: "/api" });
  await app.register(ordersRoutes, { prefix: "/api" });
  await app.register(cashRoutes, { prefix: "/api" });
  await app.register(catalogRoutes, { prefix: "/api" });
  await app.register(importsRoutes, { prefix: "/api" });
  await app.register(statsRoutes, { prefix: "/api" });
  await app.register(authRoutes, { prefix: "/api" });
  console.log("[app] rotas de autenticação registradas em /api/auth");
  return app;
}
