// Rotas do superadmin (spec sdd/2026-12-14-superadmin/spec.md v2).
// Aprovação/rejeição em transação única com guarda otimista + auditoria atômica.
// Empresas: visão global com contagens por SUBQUERY (sem fan-out de join).
import { requireAuth, requireSuperadmin } from '../auth/middleware.js?v=lat3';
import { createRepositories } from '../repositories/index.js?v=lat3';
import { createAsaasClient } from '../billing/asaas.js?v=lat3';
import { revokeSessionsForUser } from '../auth/store.js?v=lat3';
import { deriveDispositivoSistema } from '../domain/useragent.js?v=lat3';
import crypto from 'node:crypto';

export async function superadminRoutes(app) {
  // Injetável em testes (deps.repos); em produção usa os repos reais.
  const repos = app.repos || createRepositories();
  // Factory do Admin API lida POR REQUEST (testes definem app.adminClientFactory
  // depois de createApp — capturar aqui ignoraria a injeção).
  const defaultAdminFactory = (url, key) =>
    import('@supabase/supabase-js').then(m => m.createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } }));

  app.get('/superadmin/pendentes', { preHandler: [requireAuth, requireSuperadmin] }, async () => {
    const { rows } = await repos.superadmin.pendentes(app.pool);
    return { pendentes: rows };
  });

  app.post('/superadmin/pendentes/:id/aprovar', { preHandler: [requireAuth, requireSuperadmin] }, async (req, reply) => {
    const client = await app.pool.connect();
    try {
      await client.query('begin');
      const upd = await repos.superadmin.setStatusPendenteGuard(client, req.params.id, 'aprovado');
      if (!upd.rows[0]) { await client.query('rollback'); return reply.code(409).send({ error: { code: 'conta_ja_processada', message: 'Conta já processada' } }); }
      await repos.auditLog.registrar(client, { action: 'aprovar_conta', actorId: req.user.userId, targetId: upd.rows[0].id, targetEmail: upd.rows[0].email, resultado: 'sucesso', ip: req.ip, userAgent: req.headers['user-agent'] });
      await client.query('commit');
      return { ok: true, email: upd.rows[0].email };
    } catch (e) {
      await client.query('rollback');
      throw e;
    } finally { client.release(); }
  });

  app.post('/superadmin/pendentes/:id/rejeitar', { preHandler: [requireAuth, requireSuperadmin] }, async (req, reply) => {
    const client = await app.pool.connect();
    try {
      await client.query('begin');
      const upd = await repos.superadmin.setStatusPendenteGuard(client, req.params.id, 'rejeitado');
      if (!upd.rows[0]) { await client.query('rollback'); return reply.code(409).send({ error: { code: 'conta_ja_processada', message: 'Conta já processada' } }); }
      await repos.auditLog.registrar(client, { action: 'rejeitar_conta', actorId: req.user.userId, targetId: upd.rows[0].id, targetEmail: upd.rows[0].email, resultado: 'sucesso', ip: req.ip, userAgent: req.headers['user-agent'] });
      await client.query('commit');
      return { ok: true, email: upd.rows[0].email };
    } catch (e) {
      await client.query('rollback');
      throw e;
    } finally { client.release(); }
  });

  app.get('/superadmin/empresas', { preHandler: [requireAuth, requireSuperadmin] }, async () => {
    const { rows } = await repos.superadmin.empresas(app.pool);
    const comUsuarios = [];
    for (const e of rows) {
      const { rows: usuarios } = await repos.superadmin.usuariosDaEmpresa(app.pool, e.id);
      const { cpf_cnpj, asaas_subscription_id, ...rest } = e;
      comUsuarios.push({ ...rest, usuariosList: usuarios, cpfCnpjMascarado: maskCpfCnpj(cpf_cnpj) });
    }
    return { total: rows.length, empresas: comUsuarios };
  });

  // Billing (spec v2 §9.7). CPF/CNPJ nunca sai inteiro; IDs Asaas não voltam.
  const maskCpfCnpj = (raw) => {
    const d = String(raw || '').replace(/\D/g, '');
    if (d.length === 11) return d.slice(0, 3) + '.***.**-' + d.slice(9);
    if (d.length === 14) return d.slice(0, 2) + '.***.**/' + d.slice(12);
    return '***';
  };
  const asaasCliente = () => {
    if (app.asaasClient) return app.asaasClient;
    if (app.config?.billing?.apiKey) return createAsaasClient({ baseUrl: app.config.billing.baseUrl, apiKey: app.config.billing.apiKey });
    return null;
  };
  const sagaCancelarAssinatura = async (empresaId) => {
    try {
      const { rows } = await repos.superadmin.billingEmpresaPorId(app.pool, empresaId);
      const sub = rows[0] && rows[0].asaas_subscription_id;
      if (!sub) return;
      const c = asaasCliente();
      if (c) await c.cancelarAssinatura(sub);
    } catch (e) {
      // Saga best-effort: o job de reconciliação (task 9) refaz quando o Asaas falhar.
      console.error('[superadmin] saga cancelamento falhou (job reconcilia):', e.message);
    }
  };

  app.post('/superadmin/empresas/:id/isentar', { preHandler: [requireAuth, requireSuperadmin] }, async (req, reply) => {
    const client = await app.pool.connect();
    try {
      await client.query('begin');
      const upd = await repos.superadmin.isentarEmpresaGuard(client, req.params.id);
      if (!upd.rows[0]) { await client.query('rollback'); return { ok: true, idempotente: true }; }
      await repos.auditLog.registrar(client, { attemptId: crypto.randomUUID(), action: 'isentar_empresa', actorId: req.user.userId, resultado: 'sucesso', detalhe: { empresaId: req.params.id }, ip: req.ip, userAgent: req.headers['user-agent'] });
      await client.query('commit');
      await sagaCancelarAssinatura(req.params.id);
      return { ok: true };
    } catch (e) {
      await client.query('rollback');
      throw e;
    } finally { client.release(); }
  });

  app.post('/superadmin/empresas/:id/retomar-cobranca', { preHandler: [requireAuth, requireSuperadmin] }, async (req, reply) => {
    const client = await app.pool.connect();
    try {
      await client.query('begin');
      const upd = await repos.superadmin.retomarEmpresaGuard(client, req.params.id);
      if (!upd.rows[0]) {
        await client.query('rollback');
        const { rows } = await repos.superadmin.billingEmpresaPorId(app.pool, req.params.id);
        const st = rows[0] && rows[0].billing_status;
        if (st === 'aguardando_pagamento') return { ok: true, idempotente: true };
        return reply.code(409).send({ error: { code: 'estado_invalido', message: 'Só é possível retomar de isenta/cancelada' } });
      }
      await repos.auditLog.registrar(client, { attemptId: crypto.randomUUID(), action: 'retomar_cobranca_empresa', actorId: req.user.userId, resultado: 'sucesso', detalhe: { empresaId: req.params.id }, ip: req.ip, userAgent: req.headers['user-agent'] });
      await client.query('commit');
      return { ok: true };
    } catch (e) {
      await client.query('rollback');
      throw e;
    } finally { client.release(); }
  });

  app.post('/superadmin/empresas/:id/cancelar-cobranca', { preHandler: [requireAuth, requireSuperadmin] }, async (req, reply) => {
    const client = await app.pool.connect();
    try {
      const antes = await repos.superadmin.billingEmpresaPorId(app.pool, req.params.id);
      const emp = antes.rows[0];
      if (!emp) return reply.code(404).send({ error: { code: 'empresa_nao_encontrada', message: 'Empresa nao encontrada' } });
      if (emp.billing_status === 'cancelada') return { ok: true, idempotente: true };
      if (!emp.asaas_subscription_id) return reply.code(409).send({ error: { code: 'cobranca_inexistente', message: 'Empresa sem assinatura no Asaas' } });
      await client.query('begin');
      const upd = await repos.superadmin.cancelarEmpresaGuard(client, req.params.id);
      if (!upd.rows[0]) { await client.query('rollback'); return { ok: true, idempotente: true }; }
      await repos.auditLog.registrar(client, { attemptId: crypto.randomUUID(), action: 'cancelar_cobranca_empresa', actorId: req.user.userId, resultado: 'sucesso', detalhe: { empresaId: req.params.id }, ip: req.ip, userAgent: req.headers['user-agent'] });
      await client.query('commit');
      await sagaCancelarAssinatura(req.params.id);
      return { ok: true };
    } catch (e) {
      await client.query('rollback');
      throw e;
    } finally { client.release(); }
  });

  app.get('/superadmin/auditoria', { preHandler: [requireAuth, requireSuperadmin] }, async () => {
    const { rows } = await repos.superadmin.auditoria(app.pool);
    return { auditoria: rows };
  });

  app.post('/superadmin/usuarios/:id/senha', { preHandler: [requireAuth, requireSuperadmin] }, async (req, reply) => {
    const novaSenha = req.body?.novaSenha;
    if (!novaSenha || String(novaSenha).length < 6) {
      return reply.code(400).send({ error: { code: 'senha_invalida', message: 'Nova senha deve ter pelo menos 6 caracteres' } });
    }
    const attemptId = crypto.randomUUID();
    const { dispositivo, sistema } = deriveDispositivoSistema(req.headers['user-agent']);
    const auditBase = { attemptId, actorId: req.user.userId, action: 'reset_senha_tentativa', targetId: req.params.id, resultado: 'tentativa', ip: req.ip, userAgent: req.headers['user-agent'], dispositivo, sistema };
    // Fail closed: sem auditoria da tentativa, o provedor NÃO é chamado (D-C)
    try {
      await repos.auditLog.registrar(app.pool, auditBase);
    } catch (e) {
      console.error('[superadmin/reset] FALHA ao registrar tentativa:', attemptId, e.message);
      return reply.code(500).send({ error: { code: 'tentativa_nao_registrada', message: 'Não foi possível registrar a tentativa; operação abortada' } });
    }
    const alvo = (await repos.superadmin.alvoPorId(app.pool, req.params.id)).rows[0];
    if (!alvo) {
      await repos.auditLog.atualizarResultado(app.pool, attemptId, 'falha', 'usuario_inexistente');
      return reply.code(404).send({ error: { code: 'usuario_inexistente', message: 'Usuário não encontrado' } });
    }
    const adminClient = await (app.adminClientFactory || defaultAdminFactory)(app.config.supabaseUrl, app.config.supabaseServiceRoleKey);
    try {
      const { error } = await adminClient.auth.admin.updateUserById(alvo.id, { password: String(novaSenha) });
      if (error) {
        const msg = String(error.message || '');
        const motivo = /user.*not.*found|invalid.*uuid/i.test(msg) ? 'usuario_inexistente'
          : /password/i.test(msg) ? 'senha_rejeitada_pelo_provedor' : 'provedor_rejeitou';
        await repos.auditLog.atualizarResultado(app.pool, attemptId, 'falha', motivo);
        return reply.code(409).send({ error: { code: 'reset_falhou', message: 'Falha ao redefinir a senha', detalhe: { attemptId, resultado: 'falha', motivo } } });
      }
      await repos.auditLog.atualizarResultado(app.pool, attemptId, 'sucesso', null);
    } catch (e) {
      // timeout/resposta perdida: não se sabe se a senha mudou
      await repos.auditLog.atualizarResultado(app.pool, attemptId, 'resultado_incerto', 'provedor_timeout');
      console.error('[superadmin/reset] resultado incerto:', attemptId, e.message);
      return reply.code(502).send({ error: { code: 'reset_incerto', message: 'Não foi possível confirmar a alteração; verifique com o usuário', detalhe: { attemptId, resultado: 'resultado_incerto' } } });
    }
    // Revogação de sessões registrada SEPARADAMENTE (nunca bloqueia o resultado do reset)
    let revogadas = 0, revogacaoFalhou = false;
    try { revogadas = await revokeSessionsForUser(alvo.id); }
    catch (e) { revogacaoFalhou = true; console.error('[superadmin/reset] revogação falhou:', attemptId, e.message); }
    await repos.auditLog.registrar(app.pool, { attemptId, actorId: req.user.userId, action: 'revogar_sessoes', targetId: alvo.id, targetEmail: alvo.email, resultado: revogacaoFalhou ? 'falha' : 'sucesso', motivo: revogacaoFalhou ? 'revogacao_falhou' : null, detalhe: { revogadas }, ip: req.ip, userAgent: req.headers['user-agent'], dispositivo, sistema });
    return { attemptId, resultado: 'sucesso', motivo: null, revogadas };
  });

}
