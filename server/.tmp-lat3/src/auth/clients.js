// Fábrica dos clientes de autenticação (Supabase Auth + Redis).
// A configuração é resolvida em tempo de execução e devolve um diagnóstico claro
// em vez de derrubar o processo no boot. Quem chama (createApp) trata a falha e
// mantém a API no ar; as rotas de autenticação respondem HTTP 503 com diagnóstico.
import { createClient } from '@supabase/supabase-js';
import { createRedisClient, normalizeRedisUrl } from './store.js?v=lat3';
import { getEncKey, normalizeEncryptionKey } from './session.js?v=lat3';

export const AUTH_MISCONFIGURED = 'auth_misconfigured';

export class AuthConfigError extends Error {
  constructor(message, code) {
    super(message);
    this.name = 'AuthConfigError';
    this.code = code || AUTH_MISCONFIGURED;
  }
}

// Lista TODOS os problemas de configuração de autenticação, sem lançar.
export function inspectAuthConfig(config = {}) {
  const problems = [];
  if (!config.supabaseUrl) problems.push('SUPABASE_URL ausente');
  if (!config.supabaseAnonKey) problems.push('SUPABASE_ANON_KEY ausente (necessária para o login do BFF)');
  if (!config.redisUrl) {
    problems.push('REDIS_URL ausente (sessões server-side exigem Redis)');
  } else {
    // Mesma validação usada na criação do cliente: se a URL é inválida o problema
    // aparece aqui (503 com diagnóstico) em vez de estourar no boot (Invalid URL).
    try {
      normalizeRedisUrl(config.redisUrl);
    } catch (err) {
      problems.push(err.message);
    }
  }
  try {
    normalizeEncryptionKey(config.encryptionKey);
  } catch (err) {
    problems.push(err.message);
  }
  return problems;
}

export function createAuthClients(config = {}) {
  const problems = inspectAuthConfig(config);
  if (problems.length) {
    throw new AuthConfigError('Autenticação indisponível: ' + problems.join('; '), AUTH_MISCONFIGURED);
  }
  // Valida/resolve a chave uma única vez (lança com mensagem acionável se inválida).
  getEncKey();
  const supabase = createClient(config.supabaseUrl, config.supabaseAnonKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const redis = createRedisClient(config.redisUrl);
  return { supabase, redis };
}
