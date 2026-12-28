import { requireEmpresa } from '../auth/middleware.js?v=lat3';
export async function catalogRoutes(app) {
  const str = (extra = {}) => ({
    type: "object",
    additionalProperties: false,
    ...extra
  });

  app.get("/categories", { preHandler: [requireEmpresa] }, async (req) => app.services.catalog.listCategories({ empresaId: req.user.empresaId }));
  app.post('/categories', { preHandler: [requireEmpresa],
    schema: { body: str({ properties: { name: { type: "string", minLength: 1, maxLength: 60 }, position: { type: "integer" } }, required: ["name"] }) }
  }, async (req, reply) => {
    const cat = await app.services.catalog.createCategory({ ...req.body, empresaId: req.user.empresaId });
    reply.status(201).send(cat);
  });
  app.patch('/categories/:id', { preHandler: [requireEmpresa],
    schema: { body: str({ properties: { name: { type: "string", minLength: 1, maxLength: 60 }, active: { type: "boolean" }, position: { type: "integer" } } }) }
  }, async (req) => app.services.catalog.updateCategory({ id: req.params.id, ...req.body, empresaId: req.user.empresaId }));
  app.delete("/categories/:id", { preHandler: [requireEmpresa] }, async (req) => app.services.catalog.removeCategory({ id: req.params.id, empresaId: req.user.empresaId }));

  app.get("/products", { preHandler: [requireEmpresa] }, async (req) => app.services.catalog.listProducts({ activeOnly: req.query.active, empresaId: req.user.empresaId }));
  app.get("/products/:id", { preHandler: [requireEmpresa] }, async (req) => app.services.catalog.getProduct({ id: req.params.id, empresaId: req.user.empresaId }));
  app.post("/products", { preHandler: [requireEmpresa],
    schema: {
      body: str({
        properties: {
          categoryId: { type: "string", minLength: 1 },
          name: { type: "string", minLength: 1, maxLength: 100 },
          description: { type: "string", maxLength: 500 },
          price: { type: "number", exclusiveMinimum: 0 },
          active: { type: "boolean" }
        },
        required: ["categoryId", "name", "price"]
      })
    }
  }, async (req, reply) => {
    const product = await app.services.catalog.createProduct({ ...req.body, empresaId: req.user.empresaId });
    reply.status(201).send(product);
  });
  app.patch("/products/:id", { preHandler: [requireEmpresa],
    schema: {
      body: str({
        properties: {
          categoryId: { type: "string", minLength: 1 },
          name: { type: "string", minLength: 1, maxLength: 100 },
          description: { type: ["string", "null"], maxLength: 500 },
          price: { type: "number", exclusiveMinimum: 0 },
          active: { type: "boolean" }
        }
      })
    }
  }, async (req) => app.services.catalog.updateProduct({ id: req.params.id, ...req.body, empresaId: req.user.empresaId }));
  app.delete("/products/:id", { preHandler: [requireEmpresa] }, async (req) => app.services.catalog.removeProduct({ id: req.params.id, empresaId: req.user.empresaId }));

  app.post("/products/:id/image", { preHandler: [requireEmpresa] }, async (req, reply) => {
    if (!req.isMultipart()) {
      return reply.status(400).send({ error: { code: "image_required", message: "Envie um arquivo de imagem no campo 'file' (multipart/form-data)" } });
    }
    const data = await req.file();
    if (!data) {
      return reply.status(400).send({ error: { code: "image_required", message: "Envie um arquivo de imagem no campo 'file'" } });
    }
    const buffer = await data.toBuffer();
    const result = await app.services.catalog.setProductImage({
      productId: req.params.id,
      empresaId: req.user.empresaId,
      buffer,
      mimeType: data.mimetype
    });
    return result;
  });
  app.delete("/products/:id/image", { preHandler: [requireEmpresa] }, async (req) => app.services.catalog.removeProductImage({ id: req.params.id, empresaId: req.user.empresaId }));
}
