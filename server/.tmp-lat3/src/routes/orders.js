import { requireEmpresa } from '../auth/middleware.js?v=lat3';
export async function ordersRoutes(app) {
  app.post("/tables/:tableId/orders", { preHandler: [requireEmpresa] }, async (req, reply) => {
    const order = await app.services.orders.open(req.params.tableId, req.user.empresaId);
    reply.status(201).send(order);
  });
  app.get("/orders/:id", { preHandler: [requireEmpresa] }, async (req) => app.services.orders.get(req.params.id, req.user.empresaId));
  app.get("/orders/:id/receipt", { preHandler: [requireEmpresa] }, async (req) => app.services.orders.receipt(req.params.id, req.user.empresaId));
  app.post("/orders/:id/items", { preHandler: [requireEmpresa],
    schema: {
      body: {
        type: "object",
        properties: { productId: { type: "string", minLength: 1 } },
        required: ["productId"],
        additionalProperties: false
      }
    }
  }, async (req) => app.services.orders.addItem(req.params.id, req.body.productId, req.user.empresaId));
  app.patch("/orders/:id/items/:productId", { preHandler: [requireEmpresa],
    schema: {
      body: {
        type: "object",
        properties: { quantity: { type: "integer", minimum: 0 } },
        required: ["quantity"],
        additionalProperties: false
      }
    }
  }, async (req) => app.services.orders.setItemQuantity(req.params.id, req.params.productId, req.body.quantity, req.user.empresaId));
  app.delete("/orders/:id/items/:productId", { preHandler: [requireEmpresa] }, async (req) =>
    app.services.orders.removeItem(req.params.id, req.params.productId, req.user.empresaId));
  app.patch("/orders/:id/order-items/:itemId", { preHandler: [requireEmpresa],
    schema: {
      body: {
        type: "object",
        properties: { quantity: { type: "integer", minimum: 0 } },
        required: ["quantity"],
        additionalProperties: false
      }
    }
  }, async (req) => app.services.orders.setItemQuantityById(req.params.id, req.params.itemId, req.body.quantity, req.user.empresaId));
  app.delete("/orders/:id/order-items/:itemId", { preHandler: [requireEmpresa] }, async (req) => app.services.orders.removeItemById(req.params.id, req.params.itemId, req.user.empresaId));
  app.post("/orders/:id/cancel", { preHandler: [requireEmpresa] }, async (req) => app.services.orders.cancel(req.params.id, req.user.empresaId));
  app.post("/orders/:id/close", { preHandler: [requireEmpresa],
    schema: {
      body: {
        type: "object",
        properties: { paymentMethod: { type: "string", minLength: 1 } },
        required: ["paymentMethod"],
        additionalProperties: false
      }
    }
  }, async (req) => app.services.orders.close(req.params.id, req.body.paymentMethod, req.user.empresaId));
}
