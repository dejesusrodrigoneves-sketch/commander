// Redis store para sessões server-side.
// Se Redis estiver indisponível, todas as operações lançam erro — nunca permitem bypass de sessão.
import Redis from 'ioredis';
import { hashSessionId, encryptTokens, decryptTokens } from './session.js';

let client = null;
let clientReady = false;

export function createRedisClient(url) {
  if (client) return client;
  client = new Redis(url);
  client.on('error', (err) => {
    clientReady = false;
    console.error('[redis] erro:', err.message);
  });
  client.on('connect', () => {
    // 'connect' sozinho não garante que o cliente está pronto para operações
    console.log('[redis] conectado');
  });
  client.on('ready', () => {
    clientReady = true;
    console.log('[redis] pronto para operações');
  });
  client.on('end', () => {
    clientReady = false;
    console.log('[redis] conexão encerrada');
  });
  client.connect().catch((err) => {
    clientReady = false;
    console.error('[redis] falha ao conectar:', err.message);
  });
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

function requireRedis() {
  if (!client || !isRedisReady()) {
    throw new Error('Redis indisponível: sessão não pode ser aberta');
  }
  return client;
}

export async function saveSession(sessionId, data, ttlSeconds) {
  const redis = requireRedis();
  const key = `sess:${hashSessionId(sessionId)}`;
  const value = encryptTokens({
    access_token: data.supabaseAccessToken,
    refresh_token: data.supabaseRefreshToken,
    expires_in: Math.floor((data.expiresAt - Date.now()) / 1000),
    expires_at: data.expiresAt,
  });
  await redis.set(key, value, { EX: ttlSeconds });
  await redis.hset(`sess:meta:${hashSessionId(sessionId)}`, {
    userId: data.userId,
    email: data.email,
    empresaId: data.empresaId ?? '',
    role: data.role,
    mfaVerified: String(data.mfaVerified),
    createdAt: String(data.createdAt),
    expiresAt: String(data.expiresAt),
  });
  await redis.expire(`sess:meta:${hashSessionId(sessionId)}`, ttlSeconds);
}

export async function getSession(sessionId) {
  const redis = requireRedis();
  const key = `sess:${hashSessionId(sessionId)}`;
  const raw = await redis.get(key);
  if (!raw) return null;
  const meta = await redis.hgetall(`sess:meta:${hashSessionId(sessionId)}`);
  if (!meta || !meta.expiresAt) return null;
  const now = Date.now();
  if (now >= Number(meta.expiresAt)) {
    await redis.del(key);
    await redis.del(`sess:meta:${hashSessionId(sessionId)}`);
    return null;
  }
  const tokens = decryptTokens(raw);
  return {
    userId: meta.userId,
    email: meta.email,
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
  await redis.del(`sess:${hash}`);
  await redis.del(`sess:meta:${hash}`);
}

export async function touchSession(sessionId, ttlSeconds) {
  const redis = requireRedis();
  const hash = hashSessionId(sessionId);
  const exists = await redis.exists(`sess:${hash}`);
  if (exists === 0) return;
  await redis.expire(`sess:${hash}`, ttlSeconds);
  await redis.expire(`sess:meta:${hash}`, ttlSeconds);
}
