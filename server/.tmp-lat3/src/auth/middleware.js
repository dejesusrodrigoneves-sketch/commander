// Middleware de autenticação e autorização (BFF).
import { getSession, touchSession, deleteSession } from './store.js?v=lat3';

function getSessionIdFromCookie(req) {
  const cookies = req.cookies;
  if (!cookies) return null;
  return cookies.session || cookies['__Host-session'] || null;
}

export async function requireAuth(req, reply) {
  const sessionId = getSessionIdFromCookie(req);
  if (!sessionId) {
    reply.code(401).send({ error: { code: 'unauthenticated', message: 'Sessão não encontrada' } });
    return null;
  }
  const tAuth = process.hrtime.bigint();
  let session;
  try {
    session = await getSession(sessionId);
  } catch (err) {
    reply.code(503).send({ error: { code: 'session_store_unavailable', message: 'Sessão temporariamente indisponível' } });
    return null;
  }
  if (!session) {
    reply.code(401).send({ error: { code: 'session_expired', message: 'Sessão expirada ou inválida' } });
    return null;
  }
  // Janela deslizante (spec 2026-12-18): cada request autenticado renova para +SESSION_TTL.
  // Teto absoluto: createdAt > SESSION_MAX_AGE força re-login (relógio do SERVIDOR).
  const ttl = (req.server?.config?.sessionTtlSeconds) || 7200;
  const maxAgeMs = ((req.server?.config?.sessionMaxAgeSeconds) || 86400) * 1000;
  if (Date.now() - Number(session.createdAt) >= maxAgeMs) {
    try { await deleteSession(sessionId); } catch (e) { console.error('[auth] limpeza da sessão vencida falhou:', e.message); }
    reply.code(401).send({ error: { code: 'session_expired', message: 'Sessão expirada ou inválida' } });
    return null;
  }
  // best-effort E fora do caminho crítico: a renovação da janela deslizante não
  // bloqueia a resposta (round-trips de Redis custam centenas de ms no proxy Railway).
  touchSession(sessionId, ttl).catch((err) => {
    console.error('[auth] renovação de sessão falhou (best-effort):', err.message);
  });
  const user = {
    userId: session.userId,
    email: session.email,
    nome: session.nome ?? null,
    empresaId: session.empresaId,
    role: session.role,
    mfaVerified: session.mfaVerified,
  };
  req.user = user;
  try {
    reply.header("x-server-timing-auth", Math.round(Number(process.hrtime.bigint() - tAuth) / 1e6));
  } catch { /* reply já enviado */ }
  return user;
}

export function requireRole(...roles) {
  return async (req, reply) => {
    const user = await requireAuth(req, reply);
    if (!user) return false;
    if (!roles.includes(user.role)) {
      reply.code(403).send({ error: { code: 'forbidden', message: 'Papel insuficiente' } });
      return false;
    }
    return true;
  };
}

// Handler DIRETO (mesmo estilo de requireAuth/requireEmpresa): as rotas o usam
// como preHandler: [requireAuth, requireMFA], sem chamada de fábrica.
// Antes era factory usada bare — enforcement de MFA era NO-OP (descoberta desta sessão).
export async function requireMFA(req, reply) {
  const user = await requireAuth(req, reply);
  if (!user) return false;
  if (!user.mfaVerified) {
    reply.code(403).send({ error: { code: 'mfa_required', message: 'Autenticação de dois fatores necessária' } });
    return false;
  }
  return true;
}

// Handler DIRETO (mesmo estilo de requireAuth): as rotas o usam como
// preHandler: [requireEmpresa], sem chamada de fábrica. Admin GLOBAL
// (role admin sem empresa vinculada) continua passando — decisão do usuário.
export async function requireEmpresa(req, reply) {
  const user = await requireAuth(req, reply);
  if (!user) return false;
  if (!user.empresaId && user.role !== 'admin' && user.role !== 'superadmin') {
    reply.code(403).send({ error: { code: 'empresa_nao_vinculada', message: 'Usuário não vinculado a nenhuma empresa' } });
    return false;
  }
  return true;
}


// Superadmin global (spec 2026-12-14): handler DIRETO, role exata 'superadmin'.
export async function requireSuperadmin(req, reply) {
  const user = await requireAuth(req, reply);
  if (!user) return false;
  if (user.role !== 'superadmin') {
    reply.code(403).send({ error: { code: 'forbidden', message: 'Papel insuficiente' } });
    return false;
  }
  return true;
}

export function isAdmin(user) {
  return user?.role === 'admin';
}
