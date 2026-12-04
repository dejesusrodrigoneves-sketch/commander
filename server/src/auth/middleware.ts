// Middleware de autenticação e autorização (BFF).
import { FastifyRequest, FastifyReply } from "fastify";
import { getSession } from "./store.js";

export interface AuthUser {
  userId: string;
  email: string;
  empresaId: string | null;
  role: "admin" | "funcionario";
  mfaVerified: boolean;
}

function getSessionIdFromCookie(req: FastifyRequest): string | null {
  const cookies = req.cookies as Record<string, string> | undefined;
  if (!cookies) return null;
  return cookies.session || cookies["__Host-session"] || null;
}

export async function requireAuth(req: FastifyRequest, reply: FastifyReply): Promise<AuthUser | null> {
  const sessionId = getSessionIdFromCookie(req);
  if (!sessionId) {
    reply.code(401).send({ error: { code: "unauthenticated", message: "Sessão não encontrada" } });
    return null;
  }
  let session: any;
  try {
    session = await getSession(sessionId);
  } catch (err) {
    reply.code(503).send({ error: { code: "session_store_unavailable", message: "Sessão temporariamente indisponível" } });
    return null;
  }
  if (!session) {
    reply.code(401).send({ error: { code: "session_expired", message: "Sessão expirada ou inválida" } });
    return null;
  }
  const user: AuthUser = {
    userId: session.userId,
    email: session.email,
    empresaId: session.empresaId,
    role: session.role,
    mfaVerified: session.mfaVerified,
  };
  (req as any).user = user;
  return user;
}

export function requireRole(...roles: string[]) {
  return async (req: FastifyRequest, reply: FastifyReply) => {
    const user = await requireAuth(req, reply);
    if (!user) return false;
    if (!roles.includes(user.role)) {
      reply.code(403).send({ error: { code: "forbidden", message: "Papel insuficiente" } });
      return false;
    }
    return true;
  };
}

export function requireMFA() {
  return async (req: FastifyRequest, reply: FastifyReply) => {
    const user = await requireAuth(req, reply);
    if (!user) return false;
    if (!user.mfaVerified) {
      reply.code(403).send({ error: { code: "mfa_required", message: "Autenticação de dois fatores necessária" } });
      return false;
    }
    return true;
  };
}

export function requireEmpresa() {
  return async (req: FastifyRequest, reply: FastifyReply) => {
    const user = await requireAuth(req, reply);
    if (!user) return false;
    if (!user.empresaId && user.role !== "admin") {
      reply.code(403).send({ error: { code: "empresa_nao_vinculada", message: "Usuário não vinculado a nenhuma empresa" } });
      return false;
    }
    return true;
  };
}

export function isAdmin(user: AuthUser | null): boolean {
  return user?.role === "admin";
}
