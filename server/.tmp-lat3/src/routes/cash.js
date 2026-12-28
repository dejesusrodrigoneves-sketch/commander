import { requireEmpresa } from '../auth/middleware.js?v=lat3';
export async function cashRoutes(app) {
  app.get("/cash/current", { preHandler: [requireEmpresa] }, async (req) => app.services.cash.getCurrent({ empresaId: req.user.empresaId }));
  app.post("/cash/open", { preHandler: [requireEmpresa],
    schema: {
      body: {
        type: "object",
        properties: { openingAmount: { type: "number", minimum: 0 } },
        required: ["openingAmount"],
        additionalProperties: false
      }
    }
  }, async (req, reply) => {
    const reg = await app.services.cash.open({ ...req.body, empresaId: req.user.empresaId });
    reply.status(201).send(reg);
  });
  app.post("/cash/movements", { preHandler: [requireEmpresa],
    schema: {
      body: {
        type: "object",
        properties: {
          type: { type: "string", enum: ["withdrawal", "addition"] },
          amount: { type: "number", exclusiveMinimum: 0 },
          description: { type: "string", minLength: 1, maxLength: 200 }
        },
        required: ["type", "amount", "description"],
        additionalProperties: false
      }
    }
  }, async (req, reply) => {
    const movement = await app.services.cash.addMovement({ ...req.body, empresaId: req.user.empresaId });
    reply.status(201).send(movement);
  });
  app.post("/cash/close", { preHandler: [requireEmpresa],
    schema: {
      body: {
        type: "object",
        properties: {
          informedCash: { type: "number", minimum: 0 },
          notes: { type: "string", maxLength: 500 }
        },
        required: ["informedCash"]
      }
    }
  }, async (req) => app.services.cash.close({ ...req.body, empresaId: req.user.empresaId }));
  app.get("/cash/history", { preHandler: [requireEmpresa] }, async (req) => app.services.cash.history({ ...req.query, empresaId: req.user.empresaId }));
  app.get('/cash/:id/report', { preHandler: [requireEmpresa] }, async (req, reply) => app.services.cash.report({ id: req.params.id, empresaId: req.user.empresaId }));
}
