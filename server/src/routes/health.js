export async function healthRoutes(app) {
  async function snapshot() {
    let db = "unknown";
    if (app.pool) {
      try { await app.pool.query("select 1"); db = "ok"; } catch { db = "down"; }
    }
    const migrations = app.migrations || null;
    const auth = app.auth || null;
    const authOk = Boolean(auth && auth.supabase && auth.redis);
    const migrationError = migrations && migrations.error ? migrations.error : null;
    const problems = [];
    if (db === "down") problems.push("banco indisponivel");
    if (migrationError) problems.push("migracoes falharam: " + (migrationError.code || "") + " " + migrationError.message);
    if (!authOk) problems.push(auth && auth.error ? auth.error : "autenticacao nao configurada");
    return {
      db,
      migrations: migrations ? { applied: migrations.applied || [], error: migrationError } : null,
      auth: {
        configured: authOk,
        error: authOk ? null : auth && auth.error ? auth.error : "autenticacao nao configurada",
        code: authOk ? null : auth && auth.code ? auth.code : "auth_misconfigured"
      },
      problems
    };
  }

  // Serve como healthcheck do Railway: SEMPRE 200 (mesmo degradado), para o painel
  // conseguir ler o diagnostico em vez de so ver o deploy falhar em loop.
  app.get("/health", async () => {
    const s = await snapshot();
    return {
      status: s.problems.length === 0 ? "ok" : "degraded",
      db: s.db,
      auth: s.auth,
      migrations: s.migrations,
      problems: s.problems,
      time: new Date().toISOString()
    };
  });

  // Verificacao estrita: 503 quando qualquer dependencia esta degradada.
  app.get("/health/strict", async (request, reply) => {
    const s = await snapshot();
    const body = {
      status: s.problems.length === 0 ? "ok" : "degraded",
      db: s.db,
      auth: s.auth,
      migrations: s.migrations,
      problems: s.problems,
      time: new Date().toISOString()
    };
    if (s.problems.length) return reply.code(503).send(body);
    return body;
  });
}
