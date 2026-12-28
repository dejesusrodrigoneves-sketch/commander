// Rotas de empresas (onboarding e listagem por usuário logado).
import { requireAuth } from '../auth/middleware.js';
import { createAsaasClient } from '../billing/asaas.js';
import { LGPD_POLICY_VERSION, validarWhatsapp } from '../domain/lgpd.js';

export async function companiesRoutes(app) {
  // Rate limit explícito por IP para o onboarding público (spec §9.6, B1.4).
  // O plugin global NÃO permite override por rota quando global:true (rateLimitRan,
  // index.js:186 do @fastify/rate-limit), por isso o limitador é explícito aqui.
  const onboardHits = new Map(); // ip -> { count, resetAt }
  // Chamado na PRIMEIRA linha do handler (não como preHandler de rota: em alguns
  // ambientes o preHandler síncrono por rota pendurava o inject — ver rulings do plano).
  const overOnboardingLimit = (req, reply) => {
    const max = (app.config?.billing?.onboardingRateMax) || 10;
    const now = Date.now();
    const key = req.ip || "unknown";
    const hit = onboardHits.get(key);
    if (!hit || now >= hit.resetAt) { onboardHits.set(key, { count: 1, resetAt: now + 60000 }); return false; }
    hit.count += 1;
    if (hit.count > max) {
      reply.code(429).send({ error: { code: "rate_limit_exceeded", message: "Muitas tentativas de cadastro. Aguarde um minuto." } });
      return true;
    }
    return false;
  };

  // Admin client do Supabase injetável (testes não devem tocar rede/UUID fake).
  // Em produção o default é o createClient real (comportamento inalterado).
  const getAdminClient = async () => {
    if (app.adminClient) return app.adminClient;
    const { createClient } = await import('@supabase/supabase-js');
    return createClient(app.config.supabaseUrl, app.config.supabaseServiceRoleKey, {
      auth: { persistSession: false, autoRefreshToken: false }
    });
  };

  // POST /api/companies — onboarding público (cria empresa + usuário admin + vínculo).
  // Não exige sessão prévia; rate-limit global + limitador explícito abaixo protegem.
  app.post('/companies', {
    schema: {
      body: {
        type: 'object',
        properties: {
          name: { type: 'string', minLength: 1, maxLength: 120 },
          email: { type: 'string', format: 'email' },
          password: { type: 'string', minLength: 6 },
          nome: { type: 'string', minLength: 1, maxLength: 120 },
          cpfCnpj: { type: 'string', minLength: 11, maxLength: 18 },
          whatsapp: { type: 'string', minLength: 1, maxLength: 25 },
          consentPrivacy: { type: 'boolean' },
          consentMarketing: { type: 'boolean' }
        },
        required: ['name', 'email', 'password', 'cpfCnpj', 'whatsapp', 'consentPrivacy'],
        additionalProperties: false
      }
    }
  }, async (req, reply) => {
    if (overOnboardingLimit(req, reply)) return;
    const { name, email, password, nome, cpfCnpj, whatsapp, consentPrivacy, consentMarketing } = req.body;
    const cpfDigits = String(cpfCnpj || "").replace(/\D/g, "");
    if (cpfDigits.length !== 11 && cpfDigits.length !== 14) {
      return reply.code(400).send({ error: { code: "cpf_cnpj_obrigatorio", message: "CPF/CNPJ obrigatorio (11 ou 14 digitos)" } });
    }
    // LGPD (spec §8): consentimento à Política de Privacidade é obrigatório; WhatsApp obrigatório e validado.
    // Fail-fast antes de criar usuário no Supabase.
    if (consentPrivacy !== true) {
      return reply.code(400).send({ error: { code: "consentimento_necessario", message: "É necessário aceitar a Política de Privacidade para criar a conta." } });
    }
    const wa = validarWhatsapp(whatsapp);
    if (!wa.ok) {
      return reply.code(400).send({ error: { code: "whatsapp_invalido", message: "WhatsApp inválido. Use o formato +55 DDD número." } });
    }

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
      const adminClient = await getAdminClient();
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

      // Trial 14 dias desde o cadastro (spec §9.6): billing_status=trial + trial_ends_at.
      const trialDays = (app.config?.billing?.trialDays) || 14;
      const trialEndsAt = new Date(Date.now() + trialDays * 86400000).toISOString();
      const empRes = await client.query(
        'INSERT INTO empresas (nome, billing_status, trial_ends_at, cobranca_valor, cpf_cnpj, whatsapp, whatsapp_marketing_optin) VALUES ($1, \'trial\', $2, $3, $4, $5, $6) RETURNING id, nome, ativo, created_at, trial_ends_at',
        [name, trialEndsAt, app.config?.billing?.valorMensal ?? null, cpfDigits, wa.e164, Boolean(consentMarketing)]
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

      // LGPD (spec §7/§8): registra o consentimento (prova de opt-in, art. 8º) na MESMA transação.
      const consentIp = req.ip || null;
      const consentUa = (req.headers && req.headers['user-agent']) ? req.headers['user-agent'] : null;
      await client.query(
        'INSERT INTO lgpd_consents (empresa_id, usuario_id, scope, policy_version, ip, user_agent) VALUES ($1, $2, $3, $4, $5, $6)',
        [empresa.id, userId, 'privacy_policy', LGPD_POLICY_VERSION, consentIp, consentUa]
      );
      if (consentMarketing) {
        await client.query(
          'INSERT INTO lgpd_consents (empresa_id, usuario_id, scope, policy_version, ip, user_agent) VALUES ($1, $2, $3, $4, $5, $6)',
          [empresa.id, userId, 'whatsapp_marketing', LGPD_POLICY_VERSION, consentIp, consentUa]
        );
      }

      await client.query('COMMIT');

      // Best-effort (spec §9.6): cria cliente Asaas com externalReference; falha NÃO derruba o cadastro.
      if (app.config?.billing?.apiKey) {
        try {
          const asaas = app.asaasClient || createAsaasClient({ baseUrl: app.config.billing.baseUrl, apiKey: app.config.billing.apiKey });
          const cus = await asaas.criarCliente({ name: nome || name, email, cpfCnpj: cpfDigits, externalReference: empresa.id });
          await client.query('update empresas set asaas_customer_id = $1 where id = $2', [cus.id, empresa.id]);
        } catch (asaasErr) {
          console.error('[companies] best-effort asaas customer falhou:', asaasErr.message);
        }
      }

      reply.status(201).send({
        empresa: { id: empresa.id, nome: empresa.nome, ativo: empresa.ativo, createdAt: empresa.created_at, trialEndsAt: empresa.trial_ends_at },
        user: { id: userId, email, nome: nome || name, role: 'admin', empresaId: empresa.id }
      });
    } catch (err) {
      await client.query('ROLLBACK');
      // H-B0.16: CPF único por empresa (índice parcial ux_empresas_cpf_cnpj) => 409.
      if (err && err.code === '23505' && /ux_empresas_cpf_cnpj/.test(err.constraint || '')) {
        try {
          const adminClient = await getAdminClient();
          await adminClient.auth.admin.deleteUser(userId);
        } catch (cleanupErr) { console.error('[companies] limpeza Auth órfã falhou:', cleanupErr.message); }
        return reply.code(409).send({ error: { code: 'cpf_ja_cadastrado', message: 'CPF/CNPJ ja cadastrado em outra empresa' } });
      }
      console.error('[companies] erro ao criar empresa/usuário:', err);
      // Tentar limpar usuário Auth se falhou a transação (best effort com admin client)
      try {
        const adminClient = await getAdminClient();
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
