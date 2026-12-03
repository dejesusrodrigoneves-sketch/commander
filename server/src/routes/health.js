export async function healthRoutes(app) {
  // Servido como /api/health (prefix aplicado em app.js)
  app.get("/health", async () => {
    let db = "unknown";
    if (app.pool) {
      try { await app.pool.query("select 1"); db = "ok"; } catch { db = "down"; }
    }
    return {
      status: db === "down" ? "degraded" : "ok",
      db,
      time: new Date().toISOString()
    };
  });
}
