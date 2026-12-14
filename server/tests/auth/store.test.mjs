import { test, after, beforeEach } from "node:test";
import assert from "node:assert/strict";
import {
  normalizeRedisUrl,
  createRedisClient,
  resetRedisClient,
  isRedisReady,
  requireRedis,
  saveSession,
  getSession,
  deleteSession,
  touchSession,
  REDIS_URL_ERROR_CODE
} from "../../src/auth/store.js";
import { hashSessionId, makeSessionData } from "../../src/auth/session.js";

const HEX64 = "0123456789abcdef".repeat(4);
const ORIGINAL_KEY = process.env.ENCRYPTION_KEY;
process.env.ENCRYPTION_KEY = HEX64;
after(() => {
  if (ORIGINAL_KEY === undefined) delete process.env.ENCRYPTION_KEY;
  else process.env.ENCRYPTION_KEY = ORIGINAL_KEY;
  resetRedisClient({ close: false });
});

// Mock do ioredis: implementa apenas o que o store usa.
function makeMockClient() {
  const kv = new Map();
  const hash = new Map();
  const ttls = new Map();
  return {
    status: "ready",
    conectado: false,
    handlers: {},
    on(evento, cb) { (this.handlers[evento] = this.handlers[evento] || []).push(cb); return this; },
    async connect() { this.conectado = true; return "OK"; },
    disconnect() { this.conectado = false; this.status = "end"; },
    // aceita as duas formas: set(k, v, { EX }) e set(k, v, 'EX', ttl) (ioredis posicional)
    async set(chave, valor, optsOuEx, ttlSegundos) {
      kv.set(chave, valor);
      const ex = optsOuEx && typeof optsOuEx === "object" ? optsOuEx.EX : (optsOuEx === "EX" ? ttlSegundos : undefined);
      if (ex !== undefined) ttls.set(chave, ex);
      return "OK";
    },
    async get(chave) { return kv.has(chave) ? kv.get(chave) : null; },
    async hset(chave, campos) {
      const atual = hash.get(chave) || {};
      for (const [campo, valor] of Object.entries(campos)) atual[campo] = String(valor);
      hash.set(chave, atual);
      return 1;
    },
    async hgetall(chave) { return hash.get(chave) || {}; },
    async del(...chaves) { let n = 0; for (const c of chaves) { if (kv.delete(c)) n += 1; if (hash.delete(c)) n += 1; } return n; },
    async exists(chave) { return kv.has(chave) ? 1 : 0; },
    async expire(chave, ttl) { ttls.set(chave, ttl); return kv.has(chave) || hash.has(chave) ? 1 : 0; },
    ttlDe(chave) { return ttls.get(chave); }
  };
}

beforeEach(() => resetRedisClient({ close: false }));

test("store exporta a API usada pelas rotas", () => {
  for (const fn of [normalizeRedisUrl, createRedisClient, resetRedisClient, isRedisReady, requireRedis, saveSession, getSession, deleteSession, touchSession]) {
    assert.equal(typeof fn, "function");
  }
  assert.equal(REDIS_URL_ERROR_CODE, "redis_url_invalida");
});

test("normalizeRedisUrl aceita rediss com host e limpa aspas/espacos", () => {
  const bruto = "rediss://default:senha@exemplo.upstash.io:6379";
  assert.equal(normalizeRedisUrl(bruto), bruto);
  const comAspas = String.fromCharCode(34) + bruto + String.fromCharCode(34);
  assert.equal(normalizeRedisUrl(comAspas), bruto);
  assert.equal(normalizeRedisUrl("  " + bruto + "  "), bruto);
  assert.equal(normalizeRedisUrl("redis://localhost:6379"), "redis://localhost:6379");
});

test("normalizeRedisUrl explica o formato em vez de lancar Invalid URL", () => {
  const ruins = [undefined, null, "", "   ", "postgres://u:p@h:5432/db", "http://redis.exemplo", "redis://default:senha-sem-arroba-nem-host"];
  for (const ruim of ruins) {
    assert.throws(
      () => normalizeRedisUrl(ruim),
      (err) => err.code === REDIS_URL_ERROR_CODE && /redis:\/\/ ou rediss:\/\//.test(err.message) === true || err.code === REDIS_URL_ERROR_CODE,
      "deveria rejeitar: " + String(ruim));
  }
  try {
    normalizeRedisUrl("redis://default:senha-sem-arroba-nem-host");
    assert.fail("deveria ter lancado");
  } catch (err) {
    assert.match(err.message, /REDIS_URL inválida/);
    assert.match(err.message, /rediss:\/\/default:<senha>@<host>:6379/);
  }
});

test("sem cliente, operacoes de sessao falham alto (nunca bypass)", () => {
  assert.equal(isRedisReady(), false);
  assert.throws(() => requireRedis(), /Redis indisponível/);
  return assert.rejects(() => saveSession("id", {}, 60), /Redis indisponível/);
});

test("createRedisClient com URL malformada lanca diagnostico sem criar cliente", () => {
  assert.throws(() => createRedisClient("nao-e-url"), (err) => err.code === REDIS_URL_ERROR_CODE);
  assert.equal(isRedisReady(), false);
});

test("saveSession/getSession: ida e volta com tokens cifrados no Redis", async () => {
  const mock = makeMockClient();
  createRedisClient("rediss://default:senha@exemplo.upstash.io:6379", { client: mock });
  assert.equal(isRedisReady(), true);
  const sessionId = "a".repeat(64);
  const dados = makeSessionData("u1", "a@b.c", "Nome Teste", "emp1", "admin", "tok-access", "tok-refresh", 60, true);
  await saveSession(sessionId, dados, 60);
  const chave = "sess:" + hashSessionId(sessionId);
  const cru = await mock.get(chave);
  assert.ok(cru, "valor gravado");
  assert.ok(!cru.includes("tok-access"), "token nao pode ficar em claro");
  assert.equal(mock.ttlDe(chave), 60);
  const lida = await getSession(sessionId);
  assert.equal(lida.userId, "u1");
  assert.equal(lida.email, "a@b.c");
  assert.equal(lida.empresaId, "emp1");
  assert.equal(lida.role, "admin");
  assert.equal(lida.supabaseAccessToken, "tok-access");
  assert.equal(lida.supabaseRefreshToken, "tok-refresh");
  assert.equal(lida.mfaVerified, true);
  assert.equal(lida.expiresAt, dados.expiresAt);
});

test("getSession: sessao expirada e descartada", async () => {
  const mock = makeMockClient();
  createRedisClient("rediss://default:senha@exemplo.upstash.io:6379", { client: mock });
  const sessionId = "b".repeat(64);
  await saveSession(sessionId, makeSessionData("u2", "x@y.z", "Nome U2", null, "funcionario", "at", "rt", 60), 60);
  const chaveMeta = "sess:meta:" + hashSessionId(sessionId);
  await mock.hset(chaveMeta, { expiresAt: String(Date.now() - 1000) });
  assert.equal(await getSession(sessionId), null);
  assert.equal(await mock.get("sess:" + hashSessionId(sessionId)), null, "sessao expirada deve ser apagada");
});

test("getSession: id inexistente retorna null", async () => {
  createRedisClient("rediss://default:senha@exemplo.upstash.io:6379", { client: makeMockClient() });
  assert.equal(await getSession("c".repeat(64)), null);
});

test("deleteSession apaga sessao e metadados", async () => {
  const mock = makeMockClient();
  createRedisClient("rediss://default:senha@exemplo.upstash.io:6379", { client: mock });
  const sessionId = "d".repeat(64);
  await saveSession(sessionId, makeSessionData("u3", "d@e.f", "Nome U3", null, "admin", "at", "rt", 60), 60);
  await deleteSession(sessionId);
  assert.equal(await mock.get("sess:" + hashSessionId(sessionId)), null);
  assert.deepEqual(await mock.hgetall("sess:meta:" + hashSessionId(sessionId)), {});
});

test("touchSession renova TTL apenas de sessao existente", async () => {
  const mock = makeMockClient();
  createRedisClient("rediss://default:senha@exemplo.upstash.io:6379", { client: mock });
  const sessionId = "e".repeat(64);
  await touchSession(sessionId, 120);
  assert.equal(mock.ttlDe("sess:" + hashSessionId(sessionId)), undefined, "sessao inexistente: nada a renovar");
  await saveSession(sessionId, makeSessionData("u4", "f@g.h", "Nome U4", null, "admin", "at", "rt", 60), 60);
  await touchSession(sessionId, 120);
  assert.equal(mock.ttlDe("sess:" + hashSessionId(sessionId)), 120);
  assert.equal(mock.ttlDe("sess:meta:" + hashSessionId(sessionId)), 120);
});

test("resetRedisClient derruba a prontidao e permite injetar outro cliente", () => {
  const mock = makeMockClient();
  createRedisClient("rediss://default:senha@exemplo.upstash.io:6379", { client: mock });
  assert.notEqual(requireRedis(), null);
  resetRedisClient({ close: true });
  assert.equal(mock.conectado, false);
  assert.equal(isRedisReady(), false);
  assert.throws(() => requireRedis(), /Redis indisponível/);
});
