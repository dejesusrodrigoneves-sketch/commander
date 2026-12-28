import { requireEmpresa } from '../auth/middleware.js?v=lat3';
export async function tablesRoutes(app) {
  app.get("/tables", { preHandler: [requireEmpresa] }, async (req) => app.services.tables.list({ empresaId: req.user.empresaId }));
  app.post("/tables", { preHandler: [requireEmpresa],
    schema: {
      body: {
        type: "object",
        properties: { number: { type: "integer", minimum: 1 }, label: { type: "string", maxLength: 100 } },
        required: ["number"],
        additionalProperties: false
      }
    }
  }, async (req, reply) => {
    const table = await app.services.tables.create({ ...req.body, empresaId: req.user.empresaId });
    reply.status(201).send(table);
  });
  app.delete("/tables/:id", { preHandler: [requireEmpresa] }, async (req) => app.services.tables.remove({ id: req.params.id, empresaId: req.user.empresaId }));
}
