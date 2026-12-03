export async function healthRoutes(app) {
  // Rota raiz - info da API
  app.get("/", async () => ({
    name: "Commander API",
    version: "1.0.0",
    status: "ok",
    time: new Date().toISOString(),
    docs: "/api/health",
    endpoints: {
      health: "/api/health",
      tables: "/api/tables",
      orders: "/api/orders",
      cash: "/api/cash",
      catalog: "/api/catalog",
      imports: "/api/imports",
      stats: "/api/stats"
    }
  }));

  // Health check detalhado
  app.get("/health", async () => ({
    status: "ok",
    time: new Date().toISOString()
  }));
}
