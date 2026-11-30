import Fastify from "fastify";
import helmet from "@fastify/helmet";
import cors from "@fastify/cors";
import rateLimit from "@fastify/rate-limit";
import { healthRoutes } from "./routes/health.js";

export async function createApp(deps = {}) {
  const app = Fastify({ logger: false });
  app.decorate("config", deps.config);
  app.decorate("pool", deps.pool);
  app.decorate("storage", deps.storage);

  await app.register(helmet);
  await app.register(cors, { origin: deps.config?.allowedOrigins ?? true });
  await app.register(rateLimit, { max: 100, timeWindow: "1 minute" });

  app.setNotFoundHandler((request, reply) => {
    reply.status(404).send({ error: { code: "not_found", message: "Rota nao encontrada" } });
  });

  app.setErrorHandler((error, request, reply) => {
    const status = error.statusCode && error.statusCode >= 400 ? error.statusCode : 500;
    if (status >= 500) console.error("[api] erro interno:", error.message);
    reply.status(status).send({
      error: {
        code: status >= 500 ? "internal_error" : error.code || "bad_request",
        message: status >= 500 ? "Erro interno do servidor" : error.message
      }
    });
  });

  await app.register(healthRoutes, { prefix: "/api" });
  return app;
}
