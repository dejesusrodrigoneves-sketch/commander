export async function ordersRoutes(app) {
  app.post("/tables/:tableId/orders", async (req, reply) => {
    const order = await app.services.orders.open(req.params.tableId);
    reply.status(201).send(order);
  });
  app.get("/orders/:id", async (req) => app.services.orders.get(req.params.id));
  app.get("/orders/:id/receipt", async (req) => app.services.orders.receipt(req.params.id));
  app.post("/orders/:id/items", {
    schema: {
      body: {
        type: "object",
        properties: { productId: { type: "string", minLength: 1 } },
        required: ["productId"],
        additionalProperties: false
      }
    }
  }, async (req) => app.services.orders.addItem(req.params.id, req.body.productId));
  app.patch("/orders/:id/items/:productId", {
    schema: {
      body: {
        type: "object",
        properties: { quantity: { type: "integer", minimum: 0 } },
        required: ["quantity"],
        additionalProperties: false
      }
    }
  }, async (req) => app.services.orders.setItemQuantity(req.params.id, req.params.productId, req.body.quantity));
  app.delete("/orders/:id/items/:productId", async (req) =>
    app.services.orders.removeItem(req.params.id, req.params.productId));
  app.patch("/orders/:id/order-items/:itemId", {
    schema: {
      body: {
        type: "object",
        properties: { quantity: { type: "integer", minimum: 0 } },
        required: ["quantity"],
        additionalProperties: false
      }
    }
  }, async (req) => app.services.orders.setItemQuantityById(req.params.id, req.params.itemId, req.body.quantity));
  app.delete("/orders/:id/order-items/:itemId", async (req) => app.services.orders.removeItemById(req.params.id, req.params.itemId));
  app.post("/orders/:id/cancel", async (req) => app.services.orders.cancel(req.params.id));
  app.post("/orders/:id/close", {
    schema: {
      body: {
        type: "object",
        properties: { paymentMethod: { type: "string", minLength: 1 } },
        required: ["paymentMethod"],
        additionalProperties: false
      }
    }
  }, async (req) => app.services.orders.close(req.params.id, req.body.paymentMethod));
}
