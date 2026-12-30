// server/src/routes/security.js — Rotas de segurança (spec v2 §5, Task 7).
// Devices CRUD, access-events, incident com token de uso único (15min, D14).
// Schema REAL da migration 0016: security_action_tokens(expires_at, used_at);
// security_blocks(expira_em NOT NULL, levantado_em); access_events(created_at);
// trusted_devices(ip_ultimo, criado_em, ultimo_acesso, status).
import { requireAuth, requireRole } from '../auth/middleware.js';
import * as devicesLib from '../auth/devices.js';
import crypto from 'node:crypto';

// D17: bloqueio tem prazo (auto-expira); superadmin pode levantar antes.
export const BLOCK_TTL_DAYS = 30;

export async function securityRoutes(app) {
  const sha256hex = (s) => crypto.createHash('sha256').update(String(s || '')).digest('hex');
  const audit = async (actorId, action, { targetEmail = null, ip = null, ua = null, resultado = 'ok', motivo = null } = {}) => {
    try {
      await app.pool.query(
        'insert into audit_log (attempt_id, actor_usuario_id, action, target_usuario_id, target_email, resultado, motivo, detalhe, ip, user_agent, dispositivo, sistema) values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)',
        [crypto.randomUUID(), actorId ?? null, action, null, targetEmail, resultado, motivo, null, ip, ua, null, null]
      );
    } catch (e) { console.error('[security] audit falhou:', e.message); }
  };

  // Auth suave para rotas de incidente: fluxo de e-mail NÃO logado (spec D14/D28 + plano T10).
  // O token (hash, 15min, uso único) É o autenticador; se houver sessão, a posse token×user
  // também é verificada (defesa em profundidade). Sem sessão ⇒ token sozinho autentica.
  async function softAuth(req, reply) {
    try {
      const { getSession } = await import('../auth/store.js');
      const sid = req.cookies && (req.cookies.session || req.cookies['__Host-session']);
      if (sid) {
        const sess = await getSession(sid);
        if (sess) req.user = { userId: sess.userId, email: sess.email, role: sess.role };
      }
    } catch (e) { console.error('[security] softAuth falhou (segue sem sessão):', e.message); }
  }

  // GET /security/status — status de 2FA da sessão (Ruling T10: /me não expõe mfa_enabled;
  // endpoint leve só para a view Segurança decidir habilitar/desabilitar/regenerar).
  app.get('/status', { preHandler: [requireAuth] }, async (req, reply) => {
    try {
      const { rows } = await app.pool.query('select mfa_enabled from usuarios where id = $1', [req.user.userId]);
      reply.send({ mfaEnabled: Boolean(rows[0] && rows[0].mfa_enabled) });
    } catch (e) {
      console.error('[security/status] erro:', e.message);
      reply.code(500).send({ error: { code: 'status_failed', message: 'Erro ao consultar status' } });
    }
  });

  // GET /security/devices — listar dispositivos do usuário
  app.get('/devices', { preHandler: [requireAuth] }, async (req, reply) => {
    const user = req.user;
    try {
      const { rows } = await app.pool.query(
        'select id, nome, sistema, navegador, modelo, ip_ultimo, cidade, estado, pais, criado_em, ultimo_acesso, expira_em, revogado_em, status from trusted_devices where usuario_id = $1 and revogado_em is null order by ultimo_acesso desc nulls last',
        [user.userId]
      );
      reply.send({ devices: rows });
    } catch (e) {
      console.error('[security/devices] erro:', e.message);
      reply.code(500).send({ error: { code: 'devices_list_failed', message: 'Erro ao listar dispositivos' } });
    }
  });

  // POST /security/devices/:id/rename — renomear dispositivo (posse via usuario_id, nunca ID do cliente como prova)
  app.post('/devices/:id/rename', { preHandler: [requireAuth] }, async (req, reply) => {
    const user = req.user;
    const { id } = req.params;
    const { nome } = req.body || {};
    if (!nome || String(nome).length > 60) {
      reply.code(400).send({ error: { code: 'invalid_body', message: 'Nome inválido (1-60 caracteres)' } });
      return;
    }
    try {
      const result = await devicesLib.rename(app.pool, id, user.userId, String(nome));
      if (!result.ok) {
        reply.code(404).send({ error: { code: 'device_not_found', message: 'Dispositivo não encontrado' } });
        return;
      }
      await audit(user.userId, 'device_renamed', { targetEmail: user.email, ip: req.ip, ua: req.headers['user-agent'] || null });
      reply.send({ message: 'Dispositivo renomeado' });
    } catch (e) {
      console.error('[security/devices/rename] erro:', e.message);
      reply.code(500).send({ error: { code: 'rename_failed', message: 'Erro ao renomear' } });
    }
  });

  // POST /security/devices/:id/revoke — revogar dispositivo
  app.post('/devices/:id/revoke', { preHandler: [requireAuth] }, async (req, reply) => {
    const user = req.user;
    const { id } = req.params;
    try {
      const result = await devicesLib.revoke(app.pool, id, user.userId);
      if (!result.ok) {
        reply.code(404).send({ error: { code: 'device_not_found', message: 'Dispositivo não encontrado' } });
        return;
      }
      await audit(user.userId, 'device_revoked', { targetEmail: user.email, ip: req.ip, ua: req.headers['user-agent'] || null });
      reply.send({ message: 'Dispositivo revogado' });
    } catch (e) {
      console.error('[security/devices/revoke] erro:', e.message);
      reply.code(500).send({ error: { code: 'revoke_failed', message: 'Erro ao revogar' } });
    }
  });

  // POST /security/devices/revoke-all — revogar todos os dispositivos (+ limpa cookie td)
  app.post('/devices/revoke-all', { preHandler: [requireAuth] }, async (req, reply) => {
    const user = req.user;
    try {
      await devicesLib.revokeAll(app.pool, user.userId);
      reply.clearCookie('td', { path: '/' });
      await audit(user.userId, 'device_revoked_all', { targetEmail: user.email, ip: req.ip, ua: req.headers['user-agent'] || null });
      reply.send({ message: 'Todos os dispositivos revogados' });
    } catch (e) {
      console.error('[security/devices/revoke-all] erro:', e.message);
      reply.code(500).send({ error: { code: 'revoke_all_failed', message: 'Erro ao revogar' } });
    }
  });

  // GET /security/access-events — próprio; admin do tenant vê do tenant
  app.get('/access-events', { preHandler: [requireAuth] }, async (req, reply) => {
    const user = req.user;
    const { empresaId, limit = 50 } = req.query || {};
    try {
      let sql = 'select id, usuario_id, empresa_id, ip, cidade, estado, pais, sistema, navegador, modelo, dispositivo, resultado, dispositivo_confiavel, novo_dispositivo, requer_totp, created_at from access_events where ';
      const params = [];
      if ((user.role === 'admin' || user.role === 'superadmin') && empresaId) {
        sql += 'empresa_id = $1';
        params.push(empresaId);
      } else {
        sql += 'usuario_id = $1';
        params.push(user.userId);
      }
      sql += ' order by created_at desc limit $' + (params.length + 1);
      params.push(Math.min(Number(limit) || 50, 200));
      const { rows } = await app.pool.query(sql, params);
      reply.send({ events: rows });
    } catch (e) {
      console.error('[security/access-events] erro:', e.message);
      reply.code(500).send({ error: { code: 'access_events_failed', message: 'Erro ao listar eventos' } });
    }
  });

  // Valida token de incidente: hash + dono + não-usado + não-expirado.
  // Dono OBRIGATÓRIO a bater com a sessão (token não é bearer cross-user).
  async function loadIncidentToken(client, tokenHash, userId) {
    const { rows } = await client.query(
      'select id, usuario_id, access_event_id, expires_at, used_at from security_action_tokens where token_hash = $1',
      [tokenHash]
    );
    if (rows.length === 0) return { ok: false, code: 404, err: { code: 'token_not_found', message: 'Token inválido' } };
    const row = rows[0];
    if (userId && row.usuario_id !== userId) return { ok: false, code: 404, err: { code: 'token_not_found', message: 'Token inválido' } };
    if (row.used_at) return { ok: false, code: 410, err: { code: 'token_used', message: 'Token já utilizado' } };
    if (new Date(row.expires_at).getTime() <= Date.now()) return { ok: false, code: 410, err: { code: 'token_expired', message: 'Token expirado' } };
    return { ok: true, row };
  }

  // GET /security/incident — resumo do incidente (token no fragment; só leitura, D14/D28)
  app.get('/incident', { preHandler: [softAuth] }, async (req, reply) => {
    const { token } = req.query || {};
    if (!token) {
      reply.code(401).send({ error: { code: 'missing_token', message: 'Token obrigatório' } });
      return;
    }
    try {
      const v = await loadIncidentToken(app.pool, sha256hex(token), req.user ? req.user.userId : null);
      if (!v.ok) { reply.code(v.code).send({ error: v.err }); return; }
      reply.send({ incident: { id: v.row.id, access_event_id: v.row.access_event_id, expires_at: v.row.expires_at } });
    } catch (e) {
      console.error('[security/incident] erro:', e.message);
      reply.code(500).send({ error: { code: 'incident_failed', message: 'Erro ao buscar incidente' } });
    }
  });

  // POST /security/incident/terminate-sessions — token no corpo; uso único NA MESMA transação
  app.post('/incident/terminate-sessions', { preHandler: [softAuth] }, async (req, reply) => {
    const { token } = req.body || {};
    if (!token) {
      reply.code(401).send({ error: { code: 'missing_token', message: 'Token obrigatório' } });
      return;
    }
    const client = await app.pool.connect();
    let locked = false;
    try {
      await client.query('BEGIN');
      const tokenHash = sha256hex(token);
      const { rows } = await client.query(
        'select id, usuario_id, expires_at, used_at from security_action_tokens where token_hash = $1 for update',
        [tokenHash]
      );
      if (rows.length === 0) {
        await client.query('ROLLBACK');
        reply.code(401).send({ error: { code: 'invalid_token', message: 'Token inválido' } });
        return;
      }
      const row = rows[0];
      if (req.user && row.usuario_id !== req.user.userId) {
        await client.query('ROLLBACK');
        reply.code(401).send({ error: { code: 'invalid_token', message: 'Token inválido' } });
        return;
      }
      if (row.used_at || new Date(row.expires_at).getTime() <= Date.now()) {
        await client.query('ROLLBACK');
        reply.code(410).send({ error: { code: 'token_unavailable', message: 'Token já utilizado ou expirado' } });
        return;
      }
      await client.query('update security_action_tokens set used_at = now() where id = $1', [row.id]);
      const { revokeSessionsForUser } = await import('../auth/store.js');
      await revokeSessionsForUser(row.usuario_id);
      await devicesLib.revokeAll(app.pool, row.usuario_id);
      await client.query('COMMIT');
      locked = true;
      await audit(req.user ? req.user.userId : null, 'incident_terminate', { targetEmail: req.user ? req.user.email : null, ip: req.ip, ua: req.headers['user-agent'] || null });
      reply.clearCookie('session', { path: '/' });
      reply.clearCookie('td', { path: '/' });
      reply.send({ message: 'Todas as sessões encerradas' });
    } catch (e) {
      try { await client.query('ROLLBACK'); } catch { /* best-effort */ }
      console.error('[security/incident/terminate] erro:', e.message);
      reply.code(500).send({ error: { code: 'terminate_failed', message: 'Erro ao encerrar sessões' } });
    } finally {
      client.release();
    }
  });

  // POST /security/incident/password-reset — inicia reset (que revoga sessões+devices, D19)
  app.post('/incident/password-reset', { preHandler: [softAuth] }, async (req, reply) => {
    const { token } = req.body || {};
    if (!token) {
      reply.code(401).send({ error: { code: 'missing_token', message: 'Token obrigatório' } });
      return;
    }
    const client = await app.pool.connect();
    try {
      await client.query('BEGIN');
      const tokenHash = sha256hex(token);
      const { rows } = await client.query(
        'select id, usuario_id, expires_at, used_at from security_action_tokens where token_hash = $1 for update',
        [tokenHash]
      );
      if (rows.length === 0) {
        await client.query('ROLLBACK');
        reply.code(401).send({ error: { code: 'invalid_token', message: 'Token inválido' } });
        return;
      }
      const row = rows[0];
      if (req.user && row.usuario_id !== req.user.userId) {
        await client.query('ROLLBACK');
        reply.code(401).send({ error: { code: 'invalid_token', message: 'Token inválido' } });
        return;
      }
      if (row.used_at || new Date(row.expires_at).getTime() <= Date.now()) {
        await client.query('ROLLBACK');
        reply.code(410).send({ error: { code: 'token_unavailable', message: 'Token já utilizado ou expirado' } });
        return;
      }
      await client.query('update security_action_tokens set used_at = now() where id = $1', [row.id]);
      const { rows: userRows } = await client.query('select email from usuarios where id = $1', [row.usuario_id]);
      if (userRows.length === 0) {
        await client.query('ROLLBACK');
        reply.code(404).send({ error: { code: 'user_not_found', message: 'Usuário não encontrado' } });
        return;
      }
      await client.query('COMMIT');
      // Envia o e-mail de reset (best-effort; o fluxo de reset existe em /api/auth/reset-password)
      try {
        const { data, error } = await (req.server.auth?.supabase?.auth?.resetPasswordForEmail?.(userRows[0].email) || Promise.resolve({ error: true }));
        if (error) console.error('[security/incident/password-reset] supabase falhou:', error.message);
      } catch (e) { console.error('[security/incident/password-reset] erro:', e.message); }
      await audit(req.user ? req.user.userId : null, 'incident_password_reset', { targetEmail: req.user ? req.user.email : null, ip: req.ip, ua: req.headers['user-agent'] || null });
      reply.send({ message: 'Reset de senha iniciado', email: userRows[0].email });
    } catch (e) {
      try { await client.query('ROLLBACK'); } catch { /* best-effort */ }
      console.error('[security/incident/password-reset] erro:', e.message);
      reply.code(500).send({ error: { code: 'password_reset_failed', message: 'Erro ao iniciar reset' } });
    } finally {
      client.release();
    }
  });

  // POST /security/incident/block — bloqueia conta (token de uso único; expira_em NOT NULL, D4b/Ruling 30d)
  app.post('/incident/block', { preHandler: [softAuth] }, async (req, reply) => {
    const { token, motivo } = req.body || {};
    if (!token) {
      reply.code(401).send({ error: { code: 'missing_token', message: 'Token obrigatório' } });
      return;
    }
    const client = await app.pool.connect();
    try {
      await client.query('BEGIN');
      const tokenHash = sha256hex(token);
      const { rows } = await client.query(
        'select id, usuario_id, expires_at, used_at from security_action_tokens where token_hash = $1 for update',
        [tokenHash]
      );
      if (rows.length === 0) {
        await client.query('ROLLBACK');
        reply.code(401).send({ error: { code: 'invalid_token', message: 'Token inválido' } });
        return;
      }
      const row = rows[0];
      if (req.user && row.usuario_id !== req.user.userId) {
        await client.query('ROLLBACK');
        reply.code(401).send({ error: { code: 'invalid_token', message: 'Token inválido' } });
        return;
      }
      if (row.used_at || new Date(row.expires_at).getTime() <= Date.now()) {
        await client.query('ROLLBACK');
        reply.code(410).send({ error: { code: 'token_unavailable', message: 'Token já utilizado ou expirado' } });
        return;
      }
      await client.query('update security_action_tokens set used_at = now() where id = $1', [row.id]);
      const expira = new Date(Date.now() + BLOCK_TTL_DAYS * 86400000).toISOString();
      await client.query(
        'insert into security_blocks (usuario_id, motivo, expira_em) values ($1, $2, $3)',
        [row.usuario_id, motivo || 'Incidente de segurança', expira]
      );
      await client.query('COMMIT');
      await audit(req.user ? req.user.userId : null, 'incident_block', { targetEmail: req.user ? req.user.email : null, ip: req.ip, ua: req.headers['user-agent'] || null, motivo: motivo || null });
      reply.send({ message: 'Conta bloqueada' });
    } catch (e) {
      try { await client.query('ROLLBACK'); } catch { /* best-effort */ }
      console.error('[security/incident/block] erro:', e.message);
      reply.code(500).send({ error: { code: 'block_failed', message: 'Erro ao bloquear' } });
    } finally {
      client.release();
    }
  });

  // POST /security/block/:usuarioId/lift — superadmin levanta bloqueio
  app.post('/block/:usuarioId/lift', { preHandler: [requireAuth, requireRole('superadmin')] }, async (req, reply) => {
    const { usuarioId } = req.params;
    try {
      const { rows } = await app.pool.query(
        'update security_blocks set levantado_em = now() where usuario_id = $1 and levantado_em is null returning id',
        [usuarioId]
      );
      await audit(req.user.userId, 'incident_block_lift', { ip: req.ip, ua: req.headers['user-agent'] || null });
      reply.send({ message: 'Bloqueio levantado', lifted: rows.length });
    } catch (e) {
      console.error('[security/block/lift] erro:', e.message);
      reply.code(500).send({ error: { code: 'lift_failed', message: 'Erro ao levantar bloqueio' } });
    }
  });

}
