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
      // Tratar rate limit do Supabase (429 email rate limit exceeded)
      if (signUpError?.status === 429 || signUpError?.message?.includes('rate limit')) {
        return reply.code(429).send({
          error: { code: 'rate_limit_exceeded', message: 'Muitas tentativas de cadastro. Aguarde alguns minutos e tente novamente.' }
        });
      }
      return reply.code(400).send({
        error: { code: 'signup_error', message: signUpError?.message || 'Não foi possível criar o usuário' }
      });
    }

    const userId = signUpData.user.id;

    // Usa Admin API com Service Role. Se o email já existia no Auth, atualiza a senha.
    try {
      const { createClient } = await import('@supabase/supabase-js');
      const adminClient = createClient(app.config.supabaseUrl, app.config.supabaseServiceRoleKey, {
        auth: { persistSession: false, autoRefreshToken: false }
      });
      // Detecta se o email já existia no Auth (Supabase retorna identities: [] sem erro)
      const jaExistia = Array.isArray(signUpData.user.identities) && signUpData.user.identities.length === 0;
      if (jaExistia) {
        // Email já possui conta: NÃO sincronizar senha (impede tomada de conta).
        // O usuário deve entrar normalmente ou recuperar a senha.
        return reply.code(409).send({
          error: { code: 'email_ja_cadastrado', message: 'Este email já possui uma conta. Faça login ou recupere sua senha.' }
        });
      }
      const { error: confirmError } = await adminClient.auth.admin.updateUserById(userId, {
        email_confirm: true
      });
      if (confirmError) {
        return reply.code(400).send({
          error: { code: 'signup_conflict', message: 'Não foi possível confirmar o email cadastrado. Tente novamente.' }
        });
      }
    } catch (adminErr) {
      console.error('[companies] Falha ao confirmar email via admin:', adminErr.message);
    }


    // Verificação de consistência: não alteramos id da tabela usuarios
    // (usuarios.id é FK de usuarios_empresas, não pode ser atualizado).
    // O login usa fallback por email, então o id interno é suficiente.
    // 2) Criar empresa + perfil + vínculo em transação no Postgres (pool = owner, bypassa RLS)
    const client = await pool.connect();
    try {
      await client.query('BEGIN');

      const empRes = await client.query(
        'INSERT INTO empresas (nome) VALUES ($1) RETURNING id, nome, ativo, created_at',
        [name]
      );
      const empresa = empRes.rows[0];

      // Idempotência: se email já existe em usuarios (retry após falha anterior), faz UPDATE
      await client.query(
        `INSERT INTO usuarios (id, email, nome, role, empresa_id, mfa_enabled)
           VALUES ($1, $2, $3, $4, $5, $6)
           ON CONFLICT (email) DO UPDATE SET
             nome = EXCLUDED.nome,
             role = EXCLUDED.role,
             empresa_id = EXCLUDED.empresa_id,
             updated_at = NOW()`,
        [userId, email, nome || name, 'admin', empresa.id, false]
      );

      // Idempotência no vínculo usuario_empresa
      await client.query(
        `INSERT INTO usuarios_empresas (usuario_id, empresa_id, role_na_empresa)
           VALUES ($1, $2, $3)
           ON CONFLICT (usuario_id, empresa_id) DO UPDATE SET
             role_na_empresa = EXCLUDED.role_na_empresa`,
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
      // Tentar limpar usuário Auth se falhou a transação (best effort com admin client)
      try {
        const { createClient } = await import('@supabase/supabase-js');
        const adminClient = createClient(app.config.supabaseUrl, app.config.supabaseServiceRoleKey, {
          auth: { persistSession: false, autoRefreshToken: false }
        });
        await adminClient.auth.admin.deleteUser(userId);
      } catch (cleanupErr) {
        console.error('[companies] FALHA ao limpar usuário Auth órfao:', cleanupErr.message);
      }
      reply.code(500).send({ error: { code: 'company_creation_failed', message: 'Erro ao criar empresa' } });
    } finally {
      client.release();
    }
  });

  // GET /api/companies — lista empresas vinculadas ao usuário autenticado.
  app.get('/companies', { preHandler: [requireAuth] }, async (req, reply) => {
    const userId = req.user.userId;
    const empresaId = req.user.empresaId;
    const pool = app.pool;

    // Se o usuário tem empresaId na sessão, usa ele; senão busca via usuarios_empresas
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
