export async function healthRoutes(app) {
  // Servido como /api/health (prefix aplicado em app.js)
  app.get("/health", async () => ({
    status: "ok",
    time: new Date().toISOString()
  }));
}
