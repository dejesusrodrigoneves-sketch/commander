import { test, after } from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import {
  createSessionId,
  hashSessionId,
  normalizeEncryptionKey,
  getEncKey,
  encryptTokens,
  decryptTokens,
  makeSessionData,
  isSessionExpired,
  ENCRYPTION_KEY_ERROR_CODE
} from "../../src/auth/session.js";

const HEX64 = "0123456789abcdef".repeat(4);
const OUTRA = "fedcba9876543210".repeat(4);
const ORIGINAL = process.env.ENCRYPTION_KEY;
const setKey = (v) => {
  if (v === undefined) delete process.env.ENCRYPTION_KEY;
  else process.env.ENCRYPTION_KEY = v;
};
after(() => setKey(ORIGINAL));

test("importar o modulo sem ENCRYPTION_KEY NAO lanca (chave lazy, causa do loop na Railway)", async () => {
  setKey(undefined);
  const fresh = await import("../../src/auth/session.js?sem-chave=1"); // copia limpa do modulo
  assert.equal(typeof fresh.encryptTokens, "function");
  assert.throws(
    () => fresh.encryptTokens({ access_token: "x" }),
    (err) => err.code === ENCRYPTION_KEY_ERROR_CODE && /ENCRYPTION_KEY/.test(err.message)
  );
});

test("createSessionId: 64 hex, 256 bits, sem colisao", () => {
  const seen = new Set();
  for (let i = 0; i < 200; i += 1) {
    const id = createSessionId();
    assert.match(id, /^[0-9a-f]{64}$/);
    seen.add(id);
  }
  assert.equal(seen.size, 200);
});

test("hashSessionId: sha256 deterministico e sem relacao com o id bruto", () => {
  const id = createSessionId();
  const h = hashSessionId(id);
  assert.equal(h, hashSessionId(id));
  assert.match(h, /^[0-9a-f]{64}$/);
  assert.ok(!h.includes(id));
  assert.notEqual(h, hashSessionId(createSessionId()));
});

test("normalizeEncryptionKey remove aspas/espacos do painel da Railway (caso 66 chars)", () => {
  assert.equal(normalizeEncryptionKey(HEX64), HEX64);
  const brutoPainel = String.fromCharCode(34) + HEX64 + String.fromCharCode(34);
  assert.equal(brutoPainel.length, 66);
  assert.equal(normalizeEncryptionKey(brutoPainel), HEX64);
  assert.equal(normalizeEncryptionKey("  " + HEX64 + "  "), HEX64);
  assert.equal(normalizeEncryptionKey(HEX64.toUpperCase()), HEX64.toUpperCase());
});

test("normalizeEncryptionKey rejeita chaves invalidas com codigo proprio", () => {
  for (const ruim of [undefined, null, "", "short", "z".repeat(64), HEX64 + "ab", 12345]) {
    assert.throws(
      () => normalizeEncryptionKey(ruim),
      (err) => err.code === ENCRYPTION_KEY_ERROR_CODE && /exatamente 64/.test(err.message),
      "deveria rejeitar: " + String(ruim));
  }
});

test("getEncKey tolera troca de chave em runtime (cache invalidado)", () => {
  setKey(HEX64);
  assert.equal(getEncKey().toString("hex"), HEX64);
  setKey(OUTRA);
  assert.equal(getEncKey().toString("hex"), OUTRA);
  assert.equal(getEncKey().length, 32);
  setKey(HEX64);
});

test("encryptTokens/decryptTokens: ida e volta com AES-256-GCM", () => {
  setKey(HEX64);
  const tokens = { access_token: "tok-access-123", refresh_token: "tok-refresh-456", expires_in: 3600 };
  const b64 = encryptTokens(tokens);
  assert.deepEqual(decryptTokens(b64), tokens);
  assert.equal(decryptTokens(encryptTokens(tokens)).refresh_token, "tok-refresh-456");
  assert.ok(!b64.includes("tok-access-123"), "token nao pode aparecer em claro");
  assert.notEqual(encryptTokens(tokens), b64, "IV aleatorio: cada cifra e diferente");
});

test("decryptTokens rejeita texto adulterado e curto", () => {
  setKey(HEX64);
  const dados = Buffer.from(encryptTokens({ access_token: "tok", refresh_token: "ref" }), "base64");
  const adulterado = Buffer.from(dados);
  adulterado[adulterado.length - 1] = adulterado[adulterado.length - 1] ^ 0xff;
  assert.throws(() => decryptTokens(adulterado.toString("base64")));
  assert.throws(() => decryptTokens("curto-em-base64"), /Ciphertext too short/);
});

test("decryptTokens com outra chave falha (a chave e realmente usada)", () => {
  setKey(HEX64);
  const b64 = encryptTokens({ access_token: "a", refresh_token: "b" });
  setKey(OUTRA);
  assert.throws(() => decryptTokens(b64));
  setKey(HEX64);
});

test("makeSessionData e isSessionExpired", () => {
  const dados = makeSessionData("u1", "a@b.c", "Nome Teste", "emp1", "admin", "at", "rt", 60);
  assert.equal(dados.userId, "u1");
  assert.equal(dados.email, "a@b.c");
  assert.equal(dados.nome, "Nome Teste");
  assert.equal(dados.empresaId, "emp1");
  assert.equal(dados.role, "admin");
  assert.equal(dados.supabaseAccessToken, "at");
  assert.equal(dados.supabaseRefreshToken, "rt");
  assert.equal(dados.mfaVerified, false);
  assert.equal(dados.expiresAt - dados.createdAt, 60000);
  assert.equal(isSessionExpired(dados), false);
  assert.equal(isSessionExpired({ expiresAt: Date.now() - 1 }), true);
});
