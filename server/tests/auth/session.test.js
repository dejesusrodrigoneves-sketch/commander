
import test from "node:test";
import assert from "node:assert/strict";

// Mock de process.env para testar ENCRYPTION_KEY
const originalEnv = process.env.ENCRYPTION_KEY;

function resetEnv() {
  if (originalEnv === undefined) {
    delete process.env.ENCRYPTION_KEY;
  } else {
    process.env.ENCRYPTION_KEY = originalEnv;
  }
}

function loadSessionModule() {
  // Limpar cache do módulo para testar com diferentes ENCRYPTION_KEY
  delete require.cache[require.resolve("../server/src/auth/session.js")];
  return require("../server/src/auth/session.js");
}

test("session.js: encripta e decripta corretamente", () => {
  process.env.ENCRYPTION_KEY = "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef";
  delete require.cache[require.resolve("../server/src/auth/session.js")];
  const { encryptTokens, decryptTokens } = require("../server/src/auth/session.js");

  const original = { access_token: "token-123", refresh_token: "refresh-456", expires_in: 3600, expires_at: Date.now() + 3600000 };
  const encrypted = encryptTokens(original);
  const decrypted = decryptTokens(encrypted);

  assert.strictEqual(decrypted.access_token, original.access_token);
  assert.strictEqual(decrypted.refresh_token, original.refresh_token);
  assert.strictEqual(decrypted.expires_in, original.expires_in);
  assert.strictEqual(decrypted.expires_at, original.expires_at);
});

test("session.js: ciphertext não contém tokens em texto puro", () => {
  process.env.ENCRYPTION_KEY = "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef";
  delete require.cache[require.resolve("../server/src/auth/session.js")];
  const { encryptTokens } = require("../server/src/auth/session.js");

  const encrypted = encryptTokens({ access_token: "my-secret-token-xyz" });
  assert.notStrictEqual(encrypted, "my-secret-token-xyz");
  assert.notInclude(encrypted, "my-secret-token-xyz");
});

test("session.js: cada criptografia usa IV diferente", () => {
  process.env.ENCRYPTION_KEY = "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef";
  delete require.cache[require.resolve("../server/src/auth/session.js")];
  const { encryptTokens } = require("../server/src/auth/session.js");

  const encrypted1 = encryptTokens({ data: "test" });
  const encrypted2 = encryptTokens({ data: "test" });
  assert.notStrictEqual(encrypted1, encrypted2, "Cifra deve ser diferente a cada criptografia (IV aleatório)");
});

test("session.js: ciphertext adulterado falha na autenticação GCM", () => {
  process.env.ENCRYPTION_KEY = "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef";
  delete require.cache[require.resolve("../server/src/auth/session.js")];
  const { encryptTokens, decryptTokens } = require("../server/src/auth/session.js");

  const encrypted = encryptTokens({ data: "original" });
  const parts = encrypted.split(".");
  // Adulterar o ciphertext (parte após IV e authTag)
  const tampered = parts[0] + "." + parts[1] + "." + Buffer.from(encrypted.split(".")[2], "base64").map((b, i) => i === 0 ? b ^ 1 : b).toString("base64");

  assert.throws(() => decryptTokens(tampered), /authentication failed|Invalid/);
});

test("session.js: ciphertext inválido é rejeitado", () => {
  process.env.ENCRYPTION_KEY = "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef";
  delete require.cache[require.resolve("../server/src/auth/session.js")];
  const { decryptTokens } = require("../server/src/auth/session.js");

  assert.throws(() => decryptTokens("invalid-base64!!!"), Error);
});

test("session.js: ENCRYPTION_KEY ausente provoca erro", () => {
  delete process.env.ENCRYPTION_KEY;
  delete require.cache[require.resolve("../server/src/auth/session.js")];

  assert.throws(() => require("../server/src/auth/session.js"), /ENCRYPTION_KEY/);
});

test("session.js: ENCRYPTION_KEY com tamanho incorreto provoca erro", () => {
  process.env.ENCRYPTION_KEY = "short";
  delete require.cache[require.resolve("../server/src/auth/session.js")];

  assert.throws(() => require("../server/src/auth/session.js"), /ENCRYPTION_KEY/);
});

test("session.js: ENCRYPTION_KEY com caracteres não hexadecimais provoca erro", () => {
  process.env.ENCRYPTION_KEY = "zzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzzz";
  delete require.cache[require.resolve("../server/src/auth/session.js")];

  assert.throws(() => require("../server/src/auth/session.js"), /ENCRYPTION_KEY/);
});

test("session.js: ENCRYPTION_KEY válida de 64 caracteres hexadecimais é aceita", () => {
  process.env.ENCRYPTION_KEY = "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef";
  delete require.cache[require.resolve("../server/src/auth/session.js")];

  assert.doesNotThrow(() => require("../server/src/auth/session.js"));
});

// Restaurar ambiente original
resetEnv();
