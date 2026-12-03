export async function statsRoutes(app) {
  app.get("/stats/today", async () => app.services.stats.today());
}
