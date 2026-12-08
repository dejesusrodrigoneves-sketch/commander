
import test from "node:test";
import assert from "node:assert/strict";

// Mock do Redis
const mockClient = {
  data: new Map(),
  meta: new Map(),
  isReady: true,
  connected: true,
  on() {},
  set: async (key, value, opts) => {
    mockClient.data.set(key, value);
    if (opts && opts.EX) mockClient.ttls.set(key, opts.EX);
    return "OK";
  },
  get: async (key) => mockClient.data.get(key) || null,
  hset: async (key, ...fields) => {
    const obj = {};
    for (let i = 0; i < fields.length; i += 2) {
      obj[fields[i]] = fields[i + 1];
    }
    mockClient.meta.set(key, obj);
    return Object.keys(obj).length;
  },
  hgetall: async (key) => mockClient.meta.get(key) || {},
  del: async (...keys) => {
    let count = 0;
    for (const key of keys) {
      if (mockClient.data.delete(key)) count++;
      if (mockClient.meta.delete(key)) count++;
    }
    return count;
  },
  exists: async (key) => mockClient.data.has(key) ? 1 : 0,
  expire: async (key, ttl) => {
    mockClient.ttls.set(key, ttl);
    return 1;
  },
  ttls: new Map(),
  disconnect: async () => {},
};

function resetMock() {
  mockClient.data.clear();
  mockClient.meta.clear();
  mockClient.ttls.clear();
  mockClient.isReady = true;
}

function requireWithRedisMock(modulePath) {
  if (modulePath === "redis") {
    return { createClient: () => mockClient };
  }
  return originalRequire(modulePath);
}

// Injetar mock antes de carregar session.js e store.js
const originalRequire = require;
const patchedRequire = (modulePath) => {
  if (modulePath === "redis") return { createClient: () => mockClient };
  return originalRequire(modulePath);
};

test("store.js: importação funciona sem SessionData", () => {
  // Verificar que o arquivo pode ser carregado sem erro
  delete require.cache[require.resolve("../server/src/auth/store.js")];
  const store = require("../server/src/auth/store.js");
  assert.ok(store);
  assert.ok(typeof store.saveSession === "function");
  assert.ok(typeof store.getSession === "function");
  assert.ok(typeof store.deleteSession === "function");
  assert.ok(typeof store.touchSession === "function");
  assert.ok(typeof store.createRedisClient === "function");
  assert.ok(typeof store.isRedisReady === "function");
});

test("store.js: saveSession e getSession funcionam", async () => {
  resetMock();
  delete require.cache[require.resolve("../server/src/auth/session.js")];
  delete require.cache[require.resolve("../server/src/auth/store.js")];

  // Process.env precisa ter ENCRYPTION_KEY
  process.env.ENCRYPTION_KEY = "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef";

  const { createRedisClient, saveSession, getSession } = require("../server/src/auth/store.js");

  // Injetar cliente mock
  const client = createRedisClient("redis://localhost:6379");
  // Forçar clientReady true já que o mock não conecta realmente
  client.isReady = true;

  const data = {
    userId: "user-123",
    email: "test@example.com",
    empresaId: "empresa-1",
    role: "admin",
    supabaseAccessToken: "supabase-access-token",
    supabaseRefreshToken: "supabase-refresh-token",
    createdAt: Date.now(),
    expiresAt: Date.now() + 3600000,
    mfaVerified: true,
  };

  await saveSession("session-abc", data, 3600);
  const retrieved = await getSession("session-abc");

  assert.strictEqual(retrieved.userId, "user-123");
  assert.strictEqual(retrieved.email, "test@example.com");
  assert.strictEqual(retrieved.empresaId, "empresa-1");
  assert.strictEqual(retrieved.role, "admin");
  assert.strictEqual(retrieved.supabaseAccessToken, "supabase-access-token");
  assert.strictEqual(retrieved.supabaseRefreshToken, "supabase-refresh-token");
  assert.strictEqual(retrieved.mfaVerified, true);
});

test("store.js: sessão expirada não é recuperada", async () => {
  resetMock();
  delete require.cache[require.resolve("../server/src/auth/session.js")];
  delete require.cache[require.resolve("../server/src/auth/store.js")];

  process.env.ENCRYPTION_KEY = "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef";

  const { createRedisClient, saveSession, getSession } = require("../server/src/auth/store.js");
  const client = createRedisClient("redis://localhost:6379");
  client.isReady = true;

  const data = {
    userId: "user-123",
    email: "test@example.com",
    empresaId: null,
    role: "funcionario",
    supabaseAccessToken: "token",
    supabaseRefreshToken: "refresh",
    createdAt: Date.now() - 7200000, // 2 horas atrás
    expiresAt: Date.now() - 3600000, // expirou há 1 hora
    mfaVerified: false,
  };

  await saveSession("session-expired", data, 1);
  const retrieved = await getSession("session-expired");

  assert.strictEqual(retrieved, null);
});

test("store.js: deleteSession remove dados da sessão", async () => {
  resetMock();
  delete require.cache[require.resolve("../server/src/auth/session.js")];
  delete require.cache[require.resolve("../server/src/auth/store.js")];

  process.env.ENCRYPTION_KEY = "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef";

  const { createRedisClient, saveSession, deleteSession, getSession } = require("../server/src/auth/store.js");
  const client = createRedisClient("redis://localhost:6379");
  client.isReady = true;

  const data = {
    userId: "user-123",
    email: "test@example.com",
    empresaId: null,
    role: "funcionario",
    supabaseAccessToken: "token",
    supabaseRefreshToken: "refresh",
    createdAt: Date.now(),
    expiresAt: Date.now() + 3600000,
    mfaVerified: false,
  };

  await saveSession("session-to-delete", data, 3600);
  let retrieved = await getSession("session-to-delete");
  assert.strictEqual(retrieved.userId, "user-123");

  await deleteSession("session-to-delete");
  retrieved = await getSession("session-to-delete");
  assert.strictEqual(retrieved, null);
});

test("store.js: touchSession não renova sessão inexistente", async () => {
  resetMock();
  delete require.cache[require.resolve("../server/src/auth/session.js")];
  delete require.cache[require.resolve("../server/src/auth/store.js")];

  process.env.ENCRYPTION_KEY = "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef";

  const { createRedisClient, touchSession } = require("../server/src/auth/store.js");
  const client = createRedisClient("redis://localhost:6379");
  client.isReady = true;

  // Não deve lançar erro mesmo se sessão não existir
  await touchSession("nonexistent", 3600);
});

test("store.js: requireRedis lança erro quando cliente não está pronto", () => {
  delete require.cache[require.resolve("../server/src/auth/store.js")];

  const { requireRedis } = require("../server/src/auth/store.js");

  // Sem cliente inicializado
  assert.throws(() => requireRedis(), /Redis indisponível/);
});

test("store.js: isRedisReady retorna false quando cliente não existe", () => {
  delete require.cache[require.resolve("../server/src/auth/store.js")];

  const { isRedisReady } = require("../server/src/auth/store.js");
  assert.strictEqual(isRedisReady(), false);
});
