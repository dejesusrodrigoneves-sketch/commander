// Redis store para sessões server-side.
// Se Redis estiver indisponível, todas as operações lançam erro — nunca permitem bypass de sessão.
import Redis from 'ioredis';
import { hashSessionId, encryptTokens, decryptTokens } from './session.js?v=lat3';

let client = null;
let clientReady = false;

export const REDIS_URL_ERROR_CODE = 'redis_url_invalida';
const REDIS_SCHEMES = /^rediss?:\/\//;

// Valida e normaliza REDIS_URL: remove espaços/aspas acidentais (o painel da Railway
// injeta o valor CRU, sem remover aspas) e garante esquema + host. Sem isso o ioredis
// lança "Invalid URL" e derruba o boot ao registrar as rotas de autenticação.
export function normalizeRedisUrl(raw) {
  const cleaned = typeof raw === 'string' ? raw.trim().replace(/^["']+|["']+$/g, '').trim() : raw;
  const fail = (why) => {
    const err = new Error('REDIS_URL inválida (' + why + '). Use o formato rediss://default:<senha>@<host>:6379');
    err.code = REDIS_URL_ERROR_CODE;
    return err;
  };
  if (typeof cleaned !== 'string' || cleaned.length === 0) throw fail('variável ausente');
  if (!REDIS_SCHEMES.test(cleaned)) throw fail('deve começar com redis:// ou rediss://');
  let parsed = null;
  try {
    parsed = new URL(cleaned);
  } catch (err) {
    throw fail('não é uma URL válida');
  }
  if (!parsed.hostname) throw fail('host ausente');
  return cleaned;
}

export function createRedisClient(url, options = {}) {
  if (client) return client;
  // keep-alive no socket: evita que o proxy Railway derrube conexões ociosas.
  client = options.client || new Redis(normalizeRedisUrl(url), { keepAlive: 10000 });
  client.on('error', (err) => {
    clientReady = false;
    console.error('[redis] erro:', err.message);
  });
  client.on('connect', () => {
    // 'connect' sozinho não garante que o cliente está pronto para operações
  });
  client.on('ready', () => {
    clientReady = true;
  });
  client.on('end', () => {
    clientReady = false;
  });
  // REMOVIDO: client.connect().catch(...) — o construtor new Redis(url) já inicia conexão automática.
  // Chamar connect() segunda vez causava "Redis is already connecting/connected" + loop de ETIMEDOUT.
  return client;
}

export function isRedisReady() {
  if (!client) return false;
  // client.status === 'ready' indica que o cliente está pronto para operações (ioredis)
  if (typeof client.status === 'string') {
    return client.status === 'ready';
  }
  return clientReady;
}

// Fecha o cliente (shutdown gracioso em testes e no encerramento do processo).
export function resetRedisClient(options = {}) {
  const current = client;
  client = null;
  clientReady = false;
  if (current && options.close === true && typeof current.disconnect === 'function') {
    try {
      current.disconnect();
    } catch (err) {
      console.error('[redis] falha ao desconectar:', err.message);
    }
  }
  return current;
}

export function requireRedis() {
  if (!client || !isRedisReady()) {
    throw new Error('Redis indisponível: sessão não pode ser aberta');
  }
  return client;
}

export async function saveSession(sessionId, data, ttlSeconds) {
  const redis = requireRedis();
  const key = 'sess:' + hashSessionId(sessionId);
  const value = encryptTokens({
    access_token: data.supabaseAccessToken,
    refresh_token: data.supabaseRefreshToken,
    expires_in: Math.floor((data.expiresAt - Date.now()) / 1000),
    expires_at: data.expiresAt,
  });
  await redis.set(key, value, 'EX', ttlSeconds);
  await redis.hset('sess:meta:' + hashSessionId(sessionId), {
    userId: data.userId,
    email: data.email,
    nome: data.nome ?? '',
    empresaId: data.empresaId ?? '',
    role: data.role,
    mfaVerified: String(data.mfaVerified),
    createdAt: String(data.createdAt),
    expiresAt: String(data.expiresAt),
  });
  await redis.expire('sess:meta:' + hashSessionId(sessionId), ttlSeconds);
}

export async function getSession(sessionId) {
  const redis = requireRedis();
  const key = 'sess:' + hashSessionId(sessionId);
  const metaKey = 'sess:meta:' + hashSessionId(sessionId);
  let raw, meta;
  // Latencia (plano pix-pagamento-api Task 1): 1 round-trip via pipeline quando o
  // cliente suporta; fallback sequencial preserva mocks antigos.
  if (typeof redis.pipeline === 'function') {
    const results = await redis.pipeline().get(key).hgetall(metaKey).exec();
    const [e1, r1] = results[0] || [];
    const [e2, r2] = results[1] || [];
    if (e1) throw e1;
    if (e2) throw e2;
    raw = r1; meta = r2;
  } else {
    raw = await redis.get(key);
    meta = await redis.hgetall(metaKey);
  }
  if (!raw) return null;
  if (!meta || !meta.expiresAt) return null;
  const now = Date.now();
  if (now >= Number(meta.expiresAt)) {
    await redis.del(key);
    await redis.del('sess:meta:' + hashSessionId(sessionId));
    return null;
  }
  const tokens = decryptTokens(raw);
  return {
    userId: meta.userId,
    email: meta.email,
    nome: meta.nome || null,
    empresaId: meta.empresaId || null,
    role: meta.role,
    supabaseAccessToken: tokens.access_token,
    supabaseRefreshToken: tokens.refresh_token,
    createdAt: Number(meta.createdAt),
    expiresAt: Number(meta.expiresAt),
    mfaVerified: meta.mfaVerified === 'true',
  };
}

export async function deleteSession(sessionId) {
  const redis = requireRedis();
  const hash = hashSessionId(sessionId);
  await redis.del('sess:' + hash);
  await redis.del('sess:meta:' + hash);
}

export async function touchSession(sessionId, ttlSeconds) {
  const redis = requireRedis();
  const hash = hashSessionId(sessionId);
  const key = 'sess:' + hash;
  const metaKey = 'sess:meta:' + hash;
  const exists = await redis.exists(key);
  if (exists === 0) return;
  // getSession valida TAMBÉM meta.expiresAt — renovar só o TTL deixaria a sessão
  // morta na primeira hora. Os dois relógios avançam JUNTOS.
  const expiresAt = String(Date.now() + ttlSeconds * 1000);
  if (typeof redis.pipeline === 'function') {
    const results = await redis.pipeline().expire(key, ttlSeconds).expire(metaKey, ttlSeconds).hset(metaKey, 'expiresAt', expiresAt).exec();
    for (const [e] of results) if (e) throw e;
  } else {
    await redis.expire(key, ttlSeconds);
    await redis.expire(metaKey, ttlSeconds);
    await redis.hset(metaKey, 'expiresAt', expiresAt);
  }
}

// Revoga todas as sessões de um usuário (varredura sess:meta:* — volume pequeno).
// Retorna o número de sessões revogadas. Erros propagam (caller audita).
export async function revokeSessionsForUser(userId) {
  const redis = requireRedis();
  let cursor = '0';
  let revogadas = 0;
  do {
    const res = await redis.scan(cursor, 'MATCH', 'sess:meta:*', 'COUNT', 100);
    cursor = String(res[0]);
    const keys = res[1] || [];
    for (const metaKey of keys) {
      const meta = await redis.hgetall(metaKey);
      if (meta && meta.userId === userId) {
        const sessKey = metaKey.replace('sess:meta:', 'sess:');
        await redis.del(metaKey, sessKey);
        revogadas++;
      }
    }
  } while (cursor !== '0');
  return revogadas;
}
