export async function cashRoutes(app) {
  app.get("/cash/current", async () => app.services.cash.getCurrent());
  app.post("/cash/open", {
    schema: {
      body: {
        type: "object",
        properties: { openingAmount: { type: "number", minimum: 0 } },
        required: ["openingAmount"],
        additionalProperties: false
      }
    }
  }, async (req, reply) => {
    const reg = await app.services.cash.open(req.body);
    reply.status(201).send(reg);
  });
  app.post("/cash/movements", {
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
    const movement = await app.services.cash.addMovement(req.body);
    reply.status(201).send(movement);
  });
  app.post("/cash/close", {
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
  }, async (req) => app.services.cash.close(req.body));
  app.get("/cash/history", async (req) => app.services.cash.history(req.query));
  app.get("/cash/:id/report", async (req) => app.services.cash.report(req.params.id));
}
