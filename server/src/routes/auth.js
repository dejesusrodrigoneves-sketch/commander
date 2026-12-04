// Rotas de autenticação (BFF).
import { FastifyInstance, FastifyRequest, FastifyReply } from 'fastify';
import { createClient } from '@supabase/supabase-js';
import { createSessionId, makeSessionData } from '../auth/session.js';
import { createRedisClient, saveSession, getSession, deleteSession } from '../auth/store.js';
import { requireAuth, requireMFA, requireRole, isAdmin } from '../auth/middleware.js';

export async function authRoutes(app) {
  const supabase = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_ANON_KEY);
  const redis = createRedisClient(process.env.REDIS_URL);

  app.post('/login', async (req, reply) => {
    const { email, password } = req.body;
    if (!email || !password) {
      reply.code(400).send({ error: { code: 'invalid_body', message: 'Email e senha são obrigatórios' } });
      return;
    }
    try {
      const { data, error } = await supabase.auth.signInWithPassword({ email, password });
      if (error || !data.user || !data.session) {
        reply.code(401).send({ error: { code: 'invalid_credentials', message: 'Email ou senha inválidos' } });
        return;
      }
      const { user, session } = data;
      const { data: profile } = await supabase
        .from('usuarios')
        .select('id, email, nome, role, empresa_id, mfa_enabled')
        .eq('id', user.id)
        .single();
      if (!profile) {
        reply.code(401).send({ error: { code: 'profile_not_found', message: 'Perfil de usuário não encontrado' } });
        return;
      }
      const sessionId = createSessionId();
      const sessData = {
        userId: profile.id,
        email: profile.email,
        empresaId: profile.empresa_id || null,
        role: profile.role || 'funcionario',
        mfaVerified: !profile.mfa_enabled,
      };
      const full = makeSessionData(
        sessData.userId,
        sessData.email,
        sessData.empresaId,
        sessData.role,
        session.access_token,
        session.refresh_token,
        session.expires_in,
        sessData.mfaVerified,
      );
      await saveSession(sessionId, full, session.expires_in);
      reply.setCookie('__Host-session', sessionId, {
        httpOnly: true,
        secure: true,
        sameSite: 'lax',
        path: '/',
        maxAge: session.expires_in,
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
    const sessionId = req.cookies?.session || req.cookies?.__Host_session;
    if (sessionId) {
      try { await deleteSession(sessionId); } catch {}
    }
    reply.clearCookie('__Host-session', { path: '/' });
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
      const sessionId = req.cookies?.session || req.cookies?.__Host_session;
      if (sessionId) {
        const sess = await getSession(sessionId);
        if (sess) {
          sess.mfaVerified = true;
          await saveSession(sessionId, sess, Math.floor((sess.expiresAt - Date.now()) / 1000));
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
}
