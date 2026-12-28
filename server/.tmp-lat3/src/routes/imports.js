import { requireEmpresa } from '../auth/middleware.js?v=lat3';
const bodySchema = {
  type: "object",
  required: ["formatVersion", "data"],
  properties: {
    formatVersion: { type: "integer" },
    source: { type: "string" },
    exportedAt: { type: "string" },
    data: { type: "object" }
  }
};

export async function importsRoutes(app) {
  app.post("/imports/legacy/preview", { preHandler: [requireEmpresa],
    config: { bodyLimit: 8 * 1024 * 1024 },
    schema: { body: bodySchema }
  }, async (req) => app.services.importLegacy.preview(req.body));
  app.post("/imports/legacy/confirm", { preHandler: [requireEmpresa],
    config: { bodyLimit: 8 * 1024 * 1024 },
    schema: { body: bodySchema }
  }, async (req) => app.services.importLegacy.confirm(req.body));
}
