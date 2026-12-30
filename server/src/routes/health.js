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
    // Backlog do outbox de notificações (spec v2 D10b): itens pending/failed que não
    // podem ser enviados (sem RESEND_API_KEY ou attempts esgotados). Informacional —
    // NUNCA degrada o health (login nunca bloqueia por notificação). Tabela ausente
    // (migração não aplicada) ⇒ backlog null, sem problem.
    let backlog = null;
    if (app.pool) {
      try {
        const resendConfigured = Boolean(app.config && app.config.resendApiKey);
        const r = await app.pool.query(
          "select count(*)::int as n from notification_outbox where status in ('pending','failed') and (attempts >= 5" + (resendConfigured ? "" : " or true") + ")",
          []
        );
        backlog = r.rows[0] ? r.rows[0].n : 0;
      } catch { backlog = null; }
    }
    return {
      db,
      notify: { backlog },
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
      notify: s.notify,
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
      notify: s.notify,
      problems: s.problems,
      time: new Date().toISOString()
    };
    if (s.problems.length) return reply.code(503).send(body);
    return body;
  });
}
