// Rotas de autenticação (BFF).
import { createSessionId, makeSessionData } from '../auth/session.js?v=lat3';
import { saveSession, getSession, deleteSession } from '../auth/store.js?v=lat3';
import { requireAuth, requireMFA, requireRole, isAdmin } from '../auth/middleware.js?v=lat3';

export async function authRoutes(app) {
  // Clientes resolvidos no boot por createAuthClients (app.js). Se a configuracao de
  // autenticacao estiver incompleta a API sobe normalmente e estas rotas respondem
  // 503 com diagnostico — nunca derrubam o processo (era o loop de deploy na Railway).
  const auth = app.auth || {
    supabase: null,
    redis: null,
    error: 'autenticacao nao inicializada',
    code: 'auth_misconfigured'
  };
  const supabase = auth.supabase;
  const redis = auth.redis;

  app.addHook('preHandler', async (request, reply) => {
    if (auth.supabase && auth.redis) return;
    return reply.code(503).send({
      error: auth.code || 'auth_misconfigured',
      detail: auth.error || 'Autenticacao indisponivel',
      service: 'auth'
    });
  });

  app.post('/login', async (req, reply) => {
    const { email, password } = req.body;
    if (!email || !password) {
      reply.code(400).send({ error: { code: 'invalid_body', message: 'Email e senha são obrigatórios' } });
      return;
    }
    try {
      const { data, error } = await supabase.auth.signInWithPassword({ email, password });
      if (error || !data.user || !data.session) {
        // Tratar erro específico de email não confirmado
        const msg = error?.message || '';
        if (msg.includes('Email not confirmed') || msg.includes('email_not_confirmed')) {
          reply.code(401).send({ error: { code: 'email_not_confirmed', message: 'Email não confirmado. Verifique sua caixa de entrada ou solicite novo link de confirmação.' } });
          return;
        }
        // Decisão P1 (usuário): diferenciar conta inexistente de senha inválida
        const { rows: existingProfile } = await app.pool.query('SELECT id FROM usuarios WHERE email = $1', [email]);
        if (existingProfile.length === 0) {
          reply.code(401).send({ error: { code: 'conta_nao_cadastrada', message: 'Conta não cadastrada' } });
          return;
        }
        reply.code(401).send({ error: { code: 'invalid_credentials', message: 'Email ou senha inválidos' } });
        return;
      }
      const { user, session } = data;
      // Perfil lido via pool (owner, bypassa RLS). O client ANON nao enxerga a
      // tabela usuarios sem sessao anexada (auth.uid() = NULL -> RLS bloqueia),
      // o que causava 401 profile_not_found mesmo com o registro existente.
      let profile = null;
      const byId = await app.pool.query(
        'SELECT id, email, nome, role, empresa_id, mfa_enabled, status FROM usuarios WHERE id = $1',
        [user.id]
      );
      profile = byId.rows[0] || null;
      if (!profile) {
        // Fallback: buscar por email (identidade pode ter mudado no Auth apos recriacao)
        const byEmail = await app.pool.query(
          'SELECT id, email, nome, role, empresa_id, mfa_enabled, status FROM usuarios WHERE email = $1',
          [user.email]
        );
        profile = byEmail.rows[0] || null;
        if (profile) {
          console.warn('[auth/login] Perfil encontrado por email mas id difere do Auth: auth.id=%s, usuarios.id=%s', user.id, profile.id);
        }
      }
      if (!profile) {
        console.error('[auth/login] Perfil não encontrado: auth.user.id=%s, auth.user.email=%s', user.id, user.email);
        reply.code(401).send({ error: { code: 'conta_nao_cadastrada', message: 'Conta não cadastrada' } });
        return;
      }
      // Adendo B: pendência é comunicada APENAS com credenciais válidas (adendo A:
      // rejeitado é indistinguível de conta inexistente).
      if (profile.status === 'pendente') {
        reply.code(403).send({ error: { code: 'conta_pendente', message: 'Sua conta está pendente de aprovação. Aguarde ou entre em contato com o administrador do site.' } });
        return;
      }
      if (profile.status === 'rejeitado') {
        reply.code(401).send({ error: { code: 'conta_nao_cadastrada', message: 'Conta não cadastrada' } });
        return;
      }
      const sessionId = createSessionId();
      const sessData = {
        userId: profile.id,
        email: profile.email,
        nome: profile.nome || profile.email.split('@')[0],
        empresaId: profile.empresa_id || null,
        role: profile.role || 'funcionario',
        mfaVerified: !profile.mfa_enabled,
      };
      // Política de sessão (spec 2026-12-18): janela deslizante 2h + teto 24h.
      // O TTL NÃO depende do expires_in do Supabase (os tokens não são usados pelo BFF).
      const ttl = app.config.sessionTtlSeconds;
      const full = makeSessionData(
        sessData.userId,
        sessData.email,
        sessData.nome,
        sessData.empresaId,
        sessData.role,
        session.access_token,
        session.refresh_token,
        ttl,
        sessData.mfaVerified,
      );
      await saveSession(sessionId, full, ttl);
      // Cookie cross-site: o front (workers.dev) e a API (railway.app) sao sites
      // diferentes, entao o navegador so envia o cookie com SameSite 'none' (+ Secure).
      // O prefixo __Host- e host-bound e nunca funcionaria cross-site; nome: 'session'.
      reply.setCookie('session', sessionId, {
        httpOnly: true,
        secure: true,
        sameSite: 'none',
        path: '/',
        maxAge: app.config.sessionMaxAgeSeconds,
      });
      reply.send({
        user: { id: profile.id, email: profile.email, nome: profile.nome, role: profile.role, empresaId: profile.empresa_id },
        mfaRequired: !!profile.mfa_enabled,
      });
    } catch (err) {
      console.error('[auth/login] erro:', err);
      reply.code(500).send({ error: { code: 'login_error', message: 'Erro ao fazer login' } });
    }
  });

  app.post('/logout', async (req, reply) => {
    // O cookie de login chama-se 'session' (cross-site, SameSite=None). Os nomes
    // legados __Host_session (underscore) e __Host-session (hifen) sao aceitos aqui
    // apenas para limpar sessoes antigas.
    const sessionId = req.cookies?.session || req.cookies?.['__Host-session'] || req.cookies?.['__Host_session'];
    if (sessionId) {
      try { await deleteSession(sessionId); } catch {}
    }
    reply.clearCookie('session', { path: '/' });
    reply.clearCookie('__Host-session', { path: '/' });
    reply.clearCookie('__Host_session', { path: '/' });
    reply.send({ ok: true });
  });

  app.get('/me', { preHandler: [requireAuth] }, async (req, reply) => {
    const user = req.user;
    reply.send({ user });
  });

  app.post('/mfa/verify', { preHandler: [requireAuth] }, async (req, reply) => {
    const { code } = req.body;
    if (!code) {
      reply.code(400).send({ error: { code: 'invalid_body', message: 'Código é obrigatório' } });
      return;
    }
    const user = req.user;
    try {
      const { error } = await supabase.auth.verifyOTP({
        token_hash: code,
        type: 'sms',
      });
      if (error) {
        reply.code(401).send({ error: { code: 'invalid_mfa', message: 'Código inválido' } });
        return;
      }
      // O cookie de login chama-se 'session' (cross-site, SameSite=None). Os nomes
    // legados __Host_session (underscore) e __Host-session (hifen) sao aceitos aqui
    // apenas para limpar sessoes antigas.
    const sessionId = req.cookies?.session || req.cookies?.['__Host-session'] || req.cookies?.['__Host_session'];
      if (sessionId) {
        const sess = await getSession(sessionId);
        if (sess) {
          sess.mfaVerified = true;
          // Verificação MFA é atividade: sessão renova para +SESSION_TTL (os 2 relógios)
          const mfaTtl = app.config.sessionTtlSeconds;
          sess.expiresAt = Date.now() + mfaTtl * 1000;
          await saveSession(sessionId, sess, mfaTtl);
        }
      }
      reply.send({ mfaVerified: true });
    } catch (err) {
      reply.code(500).send({ error: { code: 'mfa_error', message: 'Erro ao verificar MFA' } });
    }
  });

  app.post('/mfa/enable', { preHandler: [requireAuth, requireMFA] }, async (req, reply) => {
    const user = req.user;
    if (user.role !== 'admin') {
      reply.code(403).send({ error: { code: 'forbidden', message: 'Apenas administradores podem habilitar MFA' } });
      return;
    }
    reply.send({ message: 'MFA habilitado (provedor Supabase Auth)' });
  });

  app.post('/mfa/disable', { preHandler: [requireAuth, requireMFA] }, async (req, reply) => {
    const user = req.user;
    if (user.role !== 'admin') {
      reply.code(403).send({ error: { code: 'forbidden', message: 'Apenas administradores podem desabilitar MFA' } });
      return;
    }
    reply.send({ message: 'MFA desabilitado' });
  });

  // GET /api/auth/identities - listar identidades vinculadas
  app.get('/identities', { preHandler: [requireAuth] }, async (req, reply) => {
    const { data, error } = await supabase.auth.getUser();
    if (error) {
      reply.code(401).send({ error: { code: 'invalid_session', message: 'Sessão inválida' } });
      return;
    }
    const identities = data.user.identities || [];
    reply.send({
      identities: identities.map(i => ({
        provider: i.provider,
        provider_id: i.provider_id,
        identity_id: i.identity_id,
        email: i.email,
        created_at: i.created_at,
      })),
    });
  });

  // POST /api/auth/register - cadastrar novo usuário
  app.post('/register', async (req, reply) => {
    const { email, password, name } = req.body;
    if (!email || !password) {
      reply.code(400).send({ error: { code: 'invalid_body', message: 'Email e senha são obrigatórios' } });
      return;
    }
    try {
      const { data, error } = await supabase.auth.signUp({
        email,
        password,
        options: {
          data: { name: name || '' },
        },
      });
      if (error) {
        reply.code(400).send({ error: { code: 'signup_error', message: error.message } });
        return;
      }
      if (!data.user) {
        reply.code(500).send({ error: { code: 'signup_error', message: 'Não foi possível criar o usuário' } });
        return;
      }
      // Criar perfil na tabela usuarios
      // Criar perfil na tabela usuarios via pool (client ANON e bloqueado por RLS)
      try {
        await app.pool.query(
          'INSERT INTO usuarios (id, email, nome, role, empresa_id, mfa_enabled, status) VALUES ($1, $2, $3, $4, $5, $6, $7) ON CONFLICT (email) DO NOTHING',
          [data.user.id, data.user.email, name || data.user.email.split('@')[0], 'funcionario', null, false, 'pendente']
        );
      } catch (profileError) {
        console.error('[auth/register] erro ao criar perfil:', profileError);
      }
      reply.send({
        user: { id: data.user.id, email: data.user.email, nome: name || data.user.email.split('@')[0] },
        message: 'Conta criada. Aguardando aprovação do administrador.',
      });
    } catch (err) {
      console.error('[auth/register] erro:', err);
      reply.code(500).send({ error: { code: 'signup_error', message: 'Erro ao cadastrar usuário' } });
    }
  });

  // POST /api/auth/reset-password - enviar email de reset de senha
  app.post('/reset-password', async (req, reply) => {
    const { email } = req.body;
    if (!email) {
      reply.code(400).send({ error: { code: 'invalid_body', message: 'Email é obrigatório' } });
      return;
    }
    try {
      const { error } = await supabase.auth.resetPasswordForEmail(email, {
        redirectTo: `${app.config?.frontendUrl || process.env.FRONTEND_URL || 'https://commander.dejesusrodrigoneves.workers.dev'}/reset-password`,
      });
      if (error) {
        reply.code(400).send({ error: { code: 'reset_error', message: error.message } });
        return;
      }
      reply.send({ message: 'Se o email estiver cadastrado, você receberá instruções para redefinir sua senha.' });
    } catch (err) {
      console.error('[auth/reset-password] erro:', err);
      reply.code(500).send({ error: { code: 'reset_error', message: 'Erro ao processar reset de senha' } });
    }
  });

}
