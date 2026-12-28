import { requireEmpresa } from '../auth/middleware.js?v=lat3';
export async function statsRoutes(app) {
  app.get('/stats/today', { preHandler: [requireEmpresa] }, async (req) => app.services.stats.today({ empresaId: req.user.empresaId }));
}
