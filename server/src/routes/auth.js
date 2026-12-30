// Rotas de autenticação (BFF).
import { createSessionId, makeSessionData, decryptWithAad, encryptWithAad } from '../auth/session.js';
import { saveSession, getSession, deleteSession, revokeSessionsForUser } from '../auth/store.js';
import { requireAuth, requireMFA, requireRole, isAdmin } from '../auth/middleware.js';
import crypto from 'node:crypto';
import { issue as issueDevice, verify as verifyDevice, revokeAll as revokeAllDevices } from '../auth/devices.js';
import * as totpLib from '../auth/totp.js';
import * as recoveryLib from '../auth/recovery.js';
import { deriveDispositivoInfo } from '../domain/useragent.js';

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
  const TOTP_AAD = 'totp-secret:v1';
  const sha256hex = (s) => crypto.createHash('sha256').update(String(s || '')).digest('hex');
  const publicUser = (p) => ({ id: p.id, email: p.email, nome: p.nome, role: p.role, empresaId: p.empresa_id });
  async function auditEvent(app_, { attemptId, actorId, action, targetEmail = null, resultado = 'ok', motivo = null, ip = null, ua = null }) {
    try {
      await app_.pool.query(
        'insert into audit_log (attempt_id, actor_usuario_id, action, target_usuario_id, target_email, resultado, motivo, detalhe, ip, user_agent, dispositivo, sistema) values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)',
        [attemptId, actorId ?? null, action, null, targetEmail, resultado, motivo, null, ip, ua, null, null]
      );
    } catch (e) { console.error('[auth] audit falhou:', e.message); }
  }
  async function recordAccess(app_, { usuarioId, empresaId = null, ip = null, ua = null, resultado, dispositivoConfiavel = false, novoDispositivo = false, requerTotp = false }) {
    const info = deriveDispositivoInfo(ua);
    try {
      const { rows } = await app_.pool.query(
        'insert into access_events (usuario_id, empresa_id, ip, cidade, estado, pais, sistema, navegador, modelo, user_agent, dispositivo, resultado, dispositivo_confiavel, novo_dispositivo, requer_totp) values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15) returning id',
        [usuarioId, empresaId, ip, null, null, null, info.sistema, info.navegador, info.modelo, ua ?? null, info.dispositivo, resultado, dispositivoConfiavel, novoDispositivo, requerTotp]
      );
      return rows[0] ? rows[0].id : null;
    } catch (e) { console.error('[auth] access_events falhou:', e.message); return null; }
  }

  // spec v2 §7/D10: alerta de novo acesso via outbox transacional. Best-effort: NUNCA bloqueia login.
  // Gatilhos (D18: só com flag ON): device novo/desconhecido ou expirado que re-autenticou.
  // Device confiável vigente NÃO reenvia (trusted=true pula). 2FA pendente não alerta ( outro caminho).
  async function enqueueAccessAlert(app_, { profile, ip, ua, accessEventId }) {
    try {
      // Token de incidente (15min, D14): hash no banco; plaintext só no e-mail (fragment, D28).
      const token = crypto.randomBytes(32).toString('base64url');
      const expires = new Date(Date.now() + 15 * 60 * 1000).toISOString();
      await app_.pool.query(
        'insert into security_action_tokens (usuario_id, access_event_id, token_hash, expires_at) values ($1,$2,$3,$4)',
        [profile.id, accessEventId, sha256hex(token), expires]
      );
      const frontend = app_.config.frontendUrl || null;
      const incidentUrl = frontend ? String(frontend).replace(/\/+$/, '') + '/#seguranca/incident?t=' + token : null;
      const info = deriveDispositivoInfo(ua);
      const { enqueue } = await import('../notify/outbox.js');
      await enqueue(app_.pool, {
        tipo: 'security_access',
        usuarioId: profile.id,
        empresaId: profile.empresa_id || null,
        accessEventId,
        idempotencyKey: 'access-alert:' + (accessEventId || crypto.randomUUID()),
        payload: {
          nome: profile.nome || profile.email.split('@')[0],
          email: profile.email,
          dataHoraIso: new Date().toISOString(),
          acesso: { dispositivo: info.dispositivo, sistema: info.sistema, navegador: info.navegador, modelo: info.modelo, ip: ip || null, cidade: null, estado: null, pais: null },
          contaSem2FA: !profile.mfa_enabled,
          incidentUrl,
        },
      });
    } catch (e) { console.error('[auth] alerta de acesso falhou (best-effort):', e.message); }
  }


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
        await auditEvent(app, { attemptId: crypto.randomUUID(), actorId: existingProfile.length ? existingProfile[0].id : null, action: 'login_failed', targetEmail: email, resultado: 'falha', motivo: existingProfile.length ? 'invalid_credentials' : 'conta_nao_cadastrada', ip: req.ip, ua: req.headers['user-agent'] });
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
      // Bloqueio de segurança (spec v2 §10/D4b): bloqueio ativo => 403 conta_bloqueada.
      // Fail-open + log: tabela pode não existir (migração não aplicada) ou DB pode
      // oscilar — bloquear login de todos por erro seria pior (filosofia do repo).
      try {
        const blk = await app.pool.query(
          'select 1 from security_blocks where usuario_id = $1 and levantado_em is null and expira_em > now() limit 1',
          [profile.id]
        );
        if (blk.rows.length > 0) {
          reply.code(403).send({ error: { code: 'conta_bloqueada', message: 'Conta bloqueada por segurança. Entre em contato com o suporte.' } });
          return;
        }
      } catch (e) { console.error('[auth/login] verificação de bloqueio falhou:', e.message); }
      // --- 2FA (spec v2 §5.0). Flag OFF => comportamento atual idêntico. ---
      const totpOn = app.config?.totpEnabled === true;
      const tdToken = req.cookies?.td || null;
      let trusted = false;
      if (totpOn && profile.mfa_enabled && tdToken) {
        const v = await verifyDevice(app.pool, tdToken, profile.id);
        trusted = v.ok;
      }
      if (totpOn && profile.mfa_enabled && !trusted) {
        // sem device confiável: NÃO emite sessão; emite mfa_pending (uso único, 5min — D20)
        const secRes = await app.pool.query(
          'select 1 from totp_secrets where usuario_id = $1 and revoked_at is null and activated_at is not null limit 1',
          [profile.id]
        ).catch(() => ({ rows: [] }));
        const pendingToken = crypto.randomBytes(32).toString('base64url');
        await app.auth.redis.set('mfa:pending:' + sha256hex(pendingToken), JSON.stringify({
          userId: profile.id, email: profile.email, nome: profile.nome || profile.email.split('@')[0],
          empresaId: profile.empresa_id || null, role: profile.role || 'funcionario', attempts: 0,
        }), 'EX', 300);
        reply.setCookie('mfa_pending', pendingToken, { httpOnly: true, secure: true, sameSite: 'none', path: '/api/auth', maxAge: 300 });
        await recordAccess(app, { usuarioId: profile.id, empresaId: profile.empresa_id || null, ip: req.ip, ua: req.headers['user-agent'], resultado: 'sucesso', requerTotp: true, novoDispositivo: true });
        await auditEvent(app, { attemptId: crypto.randomUUID(), actorId: profile.id, action: 'login_success', targetEmail: profile.email, ip: req.ip, ua: req.headers['user-agent'] });
        reply.send({ user: publicUser(profile), mfaRequired: true, mfaStage: secRes.rows.length > 0 ? 'totp' : 'totp_setup_required' });
        return;
      }
      const sessionId = createSessionId();
      const sessData = {
        userId: profile.id,
        email: profile.email,
        nome: profile.nome || profile.email.split('@')[0],
        empresaId: profile.empresa_id || null,
        role: profile.role || 'funcionario',
        mfaVerified: !profile.mfa_enabled || trusted,
      };
      const ttl = app.config.sessionTtlSeconds;
      const full = makeSessionData(
        sessData.userId, sessData.email, sessData.nome, sessData.empresaId, sessData.role,
        session.access_token, session.refresh_token, ttl, sessData.mfaVerified,
      );
      await saveSession(sessionId, full, ttl);
      reply.setCookie('session', sessionId, {
        httpOnly: true,
        secure: true,
        sameSite: 'none',
        path: '/',
        maxAge: app.config.sessionMaxAgeSeconds,
      });
      if (totpOn && profile.mfa_enabled && trusted) {
        await auditEvent(app, { attemptId: crypto.randomUUID(), actorId: profile.id, action: 'login_trusted_device', targetEmail: profile.email, ip: req.ip, ua: req.headers['user-agent'] });
      } else {
        await auditEvent(app, { attemptId: crypto.randomUUID(), actorId: profile.id, action: 'login_success', targetEmail: profile.email, ip: req.ip, ua: req.headers['user-agent'] });
      }
      const accessEventId = await recordAccess(app, { usuarioId: profile.id, empresaId: profile.empresa_id || null, ip: req.ip, ua: req.headers['user-agent'], resultado: 'sucesso', dispositivoConfiavel: trusted, novoDispositivo: !trusted });
      // Alerta só com flag ON (D18) e SOMENTE em device não-confiável (novo/desconhecido/expirado).
      if (app.config?.totpEnabled === true && !trusted) {
        await enqueueAccessAlert(app, { profile, ip: req.ip, ua: req.headers['user-agent'], accessEventId });
      }
      reply.send({
        user: { id: profile.id, email: profile.email, nome: profile.nome, role: profile.role, empresaId: profile.empresa_id },
        mfaRequired: false,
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
    reply.clearCookie('__Host_session', { path: '/' });    reply.clearCookie('td', { path: '/' });
    reply.clearCookie('mfa_pending', { path: '/api/auth' });

    reply.send({ ok: true });
  });

  app.get('/me', { preHandler: [requireAuth] }, async (req, reply) => {
    const user = req.user;
    reply.send({ user });
  });

  app.post('/mfa/verify', async (req, reply) => {
    const { code } = req.body || {};
    if (!code) { reply.code(400).send({ error: { code: 'invalid_body', message: 'Código é obrigatório' } }); return; }
    // Identidade: mfa_pending OU sessão (spec D27)
    let ident = null;
    const pendingToken = req.cookies?.mfa_pending || null;
    if (pendingToken) {
      const raw = await app.auth.redis.get('mfa:pending:' + sha256hex(pendingToken)).catch(() => null);
      if (raw) ident = JSON.parse(raw);
    }
    if (!ident) {
      const user = await requireAuth(req, reply);
      if (!user) return false;
      ident = { userId: user.userId, email: user.email, nome: user.nome, empresaId: user.empresaId, role: user.role };
    }
    // Rate limit dedicado (10 tentativas / 5min por usuário) — spec §5.1
    const attemptsKey = 'mfa:attempts:' + ident.userId;
    const cur = Number(await app.auth.redis.get(attemptsKey).catch(() => 0) || 0);
    if (cur >= 10) {
      await auditEvent(app, { attemptId: crypto.randomUUID(), actorId: ident.userId, action: 'totp_excessive', targetEmail: ident.email, ip: req.ip });
      reply.code(429).send({ error: { code: 'rate_limit_exceeded', message: 'Muitas tentativas. Aguarde alguns minutos.' } });
      return;
    }
    await app.auth.redis.set(attemptsKey, String(cur + 1), 'EX', 300).catch(() => {});
    const ip = req.ip; const ua = req.headers['user-agent'];
    const establish = async ({ trusted }) => {
      const sessionId = createSessionId();
      const full = makeSessionData(ident.userId, ident.email, ident.nome, ident.empresaId ?? null, ident.role ?? 'funcionario', null, null, app.config.sessionTtlSeconds, true);
      await saveSession(sessionId, full, app.config.sessionTtlSeconds);
      reply.setCookie('session', sessionId, { httpOnly: true, secure: true, sameSite: 'none', path: '/', maxAge: app.config.sessionMaxAgeSeconds });
      return sessionId;
    };
    const consumePending = async () => {
      if (pendingToken) {
        await app.auth.redis.del('mfa:pending:' + sha256hex(pendingToken)).catch(() => {});
        reply.clearCookie('mfa_pending', { path: '/api/auth' });
      }
    };
    if (/^\d{6}$/.test(String(code).trim())) {
      const secRes = await app.pool.query('select secret_enc from totp_secrets where usuario_id = $1 and revoked_at is null and activated_at is not null order by created_at desc limit 1', [ident.userId]);
      if (secRes.rows.length === 0) { reply.code(400).send({ error: { code: 'totp_not_setup', message: '2FA não configurado' } }); return; }
      let secret = null;
      try { secret = decryptWithAad(secRes.rows[0].secret_enc, TOTP_AAD); } catch { reply.code(500).send({ error: { code: 'totp_error', message: 'Segredo ilegível' } }); return; }
      const v = totpLib.verifyCode(secret, code);
      if (!v.ok) {
        await auditEvent(app, { attemptId: crypto.randomUUID(), actorId: ident.userId, action: 'totp_fail', targetEmail: ident.email, resultado: 'falha', ip, ua });
        await recordAccess(app, { usuarioId: ident.userId, empresaId: ident.empresaId ?? null, ip, ua, resultado: 'falha', requerTotp: true });
        reply.code(401).send({ error: { code: 'invalid_mfa', message: 'Código inválido' } });
        return;
      }
      const used = await totpLib.markUsed(secret, code, Date.now(), app.auth.redis);
      if (!used) { reply.code(401).send({ error: { code: 'invalid_mfa', message: 'Código já utilizado' } }); return; }
      await consumePending();
      await establish({ trusted: true });
      const dev = await issueDevice(app.pool, { usuarioId: ident.userId, empresaId: ident.empresaId ?? null, ua, ip, geo: null });
      reply.setCookie('td', dev.token, { httpOnly: true, secure: true, sameSite: 'none', path: '/', maxAge: 24 * 3600 });
      await auditEvent(app, { attemptId: crypto.randomUUID(), actorId: ident.userId, action: 'login_new_device', targetEmail: ident.email, ip, ua });
      await auditEvent(app, { attemptId: crypto.randomUUID(), actorId: ident.userId, action: 'device_registered', targetEmail: ident.email, ip, ua });
      await recordAccess(app, { usuarioId: ident.userId, empresaId: ident.empresaId ?? null, ip, ua, resultado: 'sucesso', dispositivoConfiavel: true, novoDispositivo: true, requerTotp: true });
      reply.send({ mfaVerified: true, deviceEstablished: true });
      return;
    }
    const rc = await recoveryLib.consume(app.pool, ident.userId, code);
    if (!rc.ok) {
      await auditEvent(app, { attemptId: crypto.randomUUID(), actorId: ident.userId, action: 'totp_fail', targetEmail: ident.email, resultado: 'falha', motivo: rc.reason, ip, ua });
      await recordAccess(app, { usuarioId: ident.userId, empresaId: ident.empresaId ?? null, ip, ua, resultado: 'falha', requerTotp: true });
      reply.code(401).send({ error: { code: 'invalid_mfa', message: 'Código inválido' } });
      return;
    }
    await consumePending();
    await establish({ trusted: false });
    await auditEvent(app, { attemptId: crypto.randomUUID(), actorId: ident.userId, action: 'recovery_used', targetEmail: ident.email, ip, ua });
    await recordAccess(app, { usuarioId: ident.userId, empresaId: ident.empresaId ?? null, ip, ua, resultado: 'sucesso', novoDispositivo: true, requerTotp: true });
    reply.send({ mfaVerified: true, deviceEstablished: false });
  });

  // POST /mfa/enable — gera segredo TOTP (não ativado até confirm) + QR + otpauth URL
  app.post('/mfa/enable', { preHandler: [requireAuth, requireMFA] }, async (req, reply) => {
    const user = req.user;
    try {
      // Revoga secret ativo anterior se existir
      await app.pool.query(
        'update totp_secrets set revoked_at = now() where usuario_id = $1 and revoked_at is null',
        [user.userId]
      );
      const { secret } = totpLib.generateSecret();
      const secretEnc = encryptWithAad(secret, TOTP_AAD);
      await app.pool.query(
        'insert into totp_secrets (usuario_id, secret_enc) values ($1, $2)',
        [user.userId, secretEnc]
      );
      const issuer = app.config.totpIssuerName || 'Commander';
      const otpauthUrl = totpLib.otpauthUrl({ secret, issuer, account: user.email });
      const qrDataUri = await totpLib.qrDataUri(otpauthUrl);
      await auditEvent(app, { attemptId: null, actorId: user.userId, action: 'totp_setup', targetEmail: user.email, ip: req.ip, ua: req.headers['user-agent'] || null });
      reply.send({ secret, otpauthUrl, qrDataUri });
    } catch (e) {
      console.error('[mfa/enable] erro:', e.message);
      reply.code(500).send({ error: { code: 'mfa_setup_failed', message: 'Erro ao habilitar MFA' } });
    }
  });

  // POST /mfa/confirm — verifica código TOTP contra segredo pendente, ativa MFA
  app.post('/mfa/confirm', { preHandler: [requireAuth] }, async (req, reply) => {
    const user = req.user;
    const { code } = req.body;
    if (!code) { reply.code(400).send({ error: { code: 'invalid_body', message: 'Código obrigatório' } }); return; }
    try {
      const { rows } = await app.pool.query(
        'select id, secret_enc from totp_secrets where usuario_id = $1 and activated_at is null and revoked_at is null order by created_at desc limit 1',
        [user.userId]
      );
      if (rows.length === 0) { reply.code(400).send({ error: { code: 'no_pending_secret', message: 'Nenhum setup pendente' } }); return; }
      const secret = decryptWithAad(rows[0].secret_enc, TOTP_AAD);
      const result = totpLib.verifyCode(secret, code);
      if (!result.ok) { reply.code(401).send({ error: { code: 'invalid_mfa', message: 'Código inválido' } }); return; }
      await app.pool.query('update totp_secrets set activated_at = now() where id = $1', [rows[0].id]);
      await app.pool.query('update usuarios set mfa_enabled = true where id = $1', [user.userId]);
      const { codes } = await recoveryLib.generate(app.pool, user.userId);
      await auditEvent(app, { attemptId: null, actorId: user.userId, action: 'totp_activated', targetEmail: user.email, ip: req.ip, ua: req.headers['user-agent'] || null });
      reply.send({ mfaEnabled: true, recoveryCodes: codes });
    } catch (e) {
      console.error('[mfa/confirm] erro:', e.message);
      reply.code(500).send({ error: { code: 'mfa_confirm_failed', message: 'Erro ao confirmar MFA' } });
    }
  });

  // POST /mfa/disable — desativa MFA (403 se role obrigatória)
  app.post('/mfa/disable', { preHandler: [requireAuth, requireMFA] }, async (req, reply) => {
    const user = req.user;
    const mandatoryRoles = app.config.totpMandatoryRoles || ['superadmin'];
    if (mandatoryRoles.includes(user.role)) {
      reply.code(403).send({ error: { code: 'mfa_disable_forbidden', message: 'MFA obrigatório para sua role' } });
      return;
    }
    try {
      await app.pool.query(
        'update totp_secrets set revoked_at = now() where usuario_id = $1 and revoked_at is null',
        [user.userId]
      );
      await app.pool.query('update usuarios set mfa_enabled = false where id = $1', [user.userId]);
      await auditEvent(app, { attemptId: null, actorId: user.userId, action: 'totp_deactivated', targetEmail: user.email, ip: req.ip, ua: req.headers['user-agent'] || null });
      reply.send({ message: 'MFA desabilitado' });
    } catch (e) {
      console.error('[mfa/disable] erro:', e.message);
      reply.code(500).send({ error: { code: 'mfa_disable_failed', message: 'Erro ao desabilitar MFA' } });
    }
  });

  // POST /mfa/regenerate — regenera recovery codes
  app.post('/mfa/regenerate', { preHandler: [requireAuth, requireMFA] }, async (req, reply) => {
    const user = req.user;
    try {
      const { codes } = await recoveryLib.regenerate(app.pool, user.userId);
      await auditEvent(app, { attemptId: null, actorId: user.userId, action: 'recovery_regenerated', targetEmail: user.email, ip: req.ip, ua: req.headers['user-agent'] || null });
      reply.send({ recoveryCodes: codes });
    } catch (e) {
      console.error('[mfa/regenerate] erro:', e.message);
      reply.code(500).send({ error: { code: 'regenerate_failed', message: 'Erro ao regenerar códigos' } });
    }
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
      // spec D19: pedir reset revoga sessões Redis + devices confiáveis do alvo
      try {
        const u = await app.pool.query('select id from usuarios where email = $1', [email]);
        if (u.rows.length) {
          await revokeSessionsForUser(u.rows[0].id);
          await revokeAllDevices(app.pool, u.rows[0].id);
          await auditEvent(app, { attemptId: crypto.randomUUID(), actorId: u.rows[0].id, action: 'password_reset_requested', targetEmail: email, ip: req.ip });
          await auditEvent(app, { attemptId: crypto.randomUUID(), actorId: u.rows[0].id, action: 'sessions_revoked_on_reset', targetEmail: email, ip: req.ip });
        }
      } catch (e) { console.error('[auth/reset-password] revogação falhou:', e.message); }
      reply.send({ message: 'Se o email estiver cadastrado, você receberá instruções para redefinir sua senha.' });
    } catch (err) {
      console.error('[auth/reset-password] erro:', err);
      reply.code(500).send({ error: { code: 'reset_error', message: 'Erro ao processar reset de senha' } });
    }
  });

}
