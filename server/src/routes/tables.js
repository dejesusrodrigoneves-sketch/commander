export async function tablesRoutes(app) {
  app.get("/tables", async () => app.services.tables.list());
  app.post("/tables", {
    schema: {
      body: {
        type: "object",
        properties: { number: { type: "integer", minimum: 1 }, label: { type: "string", maxLength: 100 } },
        required: ["number"],
        additionalProperties: false
      }
    }
  }, async (req, reply) => {
    const table = await app.services.tables.create(req.body);
    reply.status(201).send(table);
  });
  app.delete("/tables/:id", async (req) => app.services.tables.remove({ id: req.params.id }));
}
