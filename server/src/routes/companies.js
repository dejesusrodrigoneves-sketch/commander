// Rotas de empresas (onboarding e listagem por usuário logado).
import { requireAuth } from '../auth/middleware.js';

export async function companiesRoutes(app) {
  // POST /api/companies — onboarding público (cria empresa + usuário admin + vínculo).
  // Não exige sessão prévia; rate-limit global já protege.
  app.post('/companies', {
    schema: {
      body: {
        type: 'object',
        properties: {
          name: { type: 'string', minLength: 1, maxLength: 120 },
          email: { type: 'string', format: 'email' },
          password: { type: 'string', minLength: 6 },
          nome: { type: 'string', minLength: 1, maxLength: 120 }
        },
        required: ['name', 'email', 'password'],
        additionalProperties: false
      }
    }
  }, async (req, reply) => {
    const { name, email, password, nome } = req.body;

    // Se autenticação estiver degradada, responde 503 com diagnóstico (padrão do app).
    if (!app.auth || !app.auth.supabase || !app.auth.redis) {
      return reply.code(503).send({
        error: app.auth?.code || 'auth_misconfigured',
        detail: app.auth?.error || 'Autenticacao indisponivel',
        service: 'auth'
      });
    }

    const supabase = app.auth.supabase;
    const pool = app.pool;

    // 1) Criar usuário no Supabase Auth
    const { data: signUpData, error: signUpError } = await supabase.auth.signUp({
      email,
      password,
      options: { data: { name: nome || name } }
    });

    if (signUpError || !signUpData.user) {
      return reply.code(400).send({
        error: { code: 'signup_error', message: signUpError?.message || 'Não foi possível criar o usuário' }
      });
    }

    const userId = signUpData.user.id;

    // 2) Criar empresa + perfil + vínculo em transação no Postgres (pool = owner, bypassa RLS)
    const client = await pool.connect();
    try {
      await client.query('BEGIN');

      const empRes = await client.query(
        'INSERT INTO empresas (nome) VALUES ($1) RETURNING id, nome, ativo, created_at',
        [name]
      );
      const empresa = empRes.rows[0];

      await client.query(
        'INSERT INTO usuarios (id, email, nome, role, empresa_id, mfa_enabled) VALUES ($1, $2, $3, $4, $5, $6)',
        [userId, email, nome || name, 'admin', empresa.id, false]
      );

      await client.query(
        'INSERT INTO usuarios_empresas (usuario_id, empresa_id, role_na_empresa) VALUES ($1, $2, $3)',
        [userId, empresa.id, 'admin']
      );

      await client.query('COMMIT');

      reply.status(201).send({
        empresa: { id: empresa.id, nome: empresa.nome, ativo: empresa.ativo, createdAt: empresa.created_at },
        user: { id: userId, email, nome: nome || name, role: 'admin', empresaId: empresa.id }
      });
    } catch (err) {
      await client.query('ROLLBACK');
      console.error('[companies] erro ao criar empresa/usuário:', err);
      // Tentar limpar usuário Auth se falhou a transação (best effort)
      try { await supabase.auth.admin.deleteUser(userId); } catch {}
      reply.code(500).send({ error: { code: 'company_creation_failed', message: 'Erro ao criar empresa' } });
    } finally {
      client.release();
    }
  });

  // GET /api/companies — lista empresas vinculadas ao usuário autenticado.
  app.get('/companies', { preHandler: [requireAuth] }, async (req, reply) => {
    const userId = req.user.userId;
    const pool = app.pool;

    const res = await pool.query(
      `SELECT e.id, e.nome, e.ativo, e.created_at
         FROM empresas e
         JOIN usuarios_empresas ue ON ue.empresa_id = e.id
        WHERE ue.usuario_id = $1
        ORDER BY e.created_at DESC`,
      [userId]
    );

    reply.send(res.rows.map(r => ({
      id: r.id,
      nome: r.nome,
      ativo: r.ativo,
      createdAt: r.created_at
    })));
  });
}
