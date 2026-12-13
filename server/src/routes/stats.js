import { requireEmpresa } from '../auth/middleware.js';
export async function statsRoutes(app) {
  app.get('/stats/today', { preHandler: [requireEmpresa] }, async (req) => app.services.stats.today({ empresaId: req.user.empresaId }));
}
