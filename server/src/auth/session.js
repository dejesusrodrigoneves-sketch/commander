// Session utilities — entropia, hash e criptografia para sessões server-side.
// Nunca expõe tokens do Supabase ao navegador; apenas um identificador opaco de sessão em cookie.
import crypto from 'node:crypto';

// --- Entropia: identificador de sessão com 256 bits ---
export function createSessionId() {
  return crypto.randomBytes(32).toString('hex'); // 64 chars hex = 256 bits
}

// --- Hash da chave do Redis (não armazena o ID bruto) ---
export function hashSessionId(sessionId) {
  return crypto.createHash('sha256').update(sessionId).digest('hex');
}

// --- Criptografia AES-256-GCM para tokens do Supabase no Redis ---
// A chave é resolvida de forma PREGUIÇOSA (lazy) e nunca no escopo do módulo:
// um ENCRYPTION_KEY ausente ou malformado não pode derrubar o processo no boot
// (era a causa do loop de deploy na Railway). O erro só aparece no momento do uso,
// e as rotas de autenticação traduzem isso em HTTP 503 com diagnóstico.
export const ENCRYPTION_KEY_ERROR_CODE = 'encryption_key_invalida';

const HEX64 = /^[0-9a-fA-F]{64}$/;
const ASPAS = /^["']+|["']+$/g;

let cachedKey = null;
let cachedRaw = null;

// Remove espaços e aspas acidentais (o painel da Railway injeta o valor CRU, sem
// remover aspas; o dotenv local remove) e valida 64 caracteres hexadecimais.
export function normalizeEncryptionKey(raw) {
  const cleaned = typeof raw === 'string' ? raw.trim().replace(ASPAS, '').trim() : raw;
  if (typeof cleaned !== 'string' || !HEX64.test(cleaned)) {
    let detail = 'variável ausente ou não textual';
    if (typeof raw === 'string') {
      detail = 'recebido ' + raw.length + ' caractere(s), ' + cleaned.length + ' após remover espaços e aspas';
    }
    const err = new Error('ENCRYPTION_KEY deve conter exatamente 64 caracteres hexadecimais (' + detail + ')');
    err.code = ENCRYPTION_KEY_ERROR_CODE;
    throw err;
  }
  return cleaned;
}

export function getEncKey() {
  const raw = process.env.ENCRYPTION_KEY;
  if (cachedKey !== null && raw === cachedRaw) return cachedKey;
  const cleaned = normalizeEncryptionKey(raw);
  cachedKey = Buffer.from(cleaned, 'hex');
  cachedRaw = raw;
  return cachedKey;
}

export function encryptTokens(tokens) {
  const key = getEncKey();
  const iv = crypto.randomBytes(12); // GCM recommended IV size
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const plaintext = JSON.stringify(tokens);
  const encrypted = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const authTag = cipher.getAuthTag();
  return Buffer.concat([iv, authTag, encrypted]).toString('base64');
}

export function decryptTokens(ciphertextB64) {
  const key = getEncKey();
  const data = Buffer.from(ciphertextB64, 'base64');
  if (data.length < 12 + 16 + 1) {
    throw new Error('Ciphertext too short');
  }
  const iv = data.subarray(0, 12);
  const authTag = data.subarray(12, 28);
  const encrypted = data.subarray(28);
  const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
  decipher.setAuthTag(authTag);
  const decrypted = Buffer.concat([decipher.update(encrypted), decipher.final()]);
  return JSON.parse(decrypted.toString('utf8'));
}

// --- AES-256-GCM com AAD rotulado (spec v2 D2): segredo TOTP não colide com tokens de sessão ---
export function encryptWithAad(plaintext, aad) {
  const key = getEncKey();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  cipher.setAAD(Buffer.from(aad, 'utf8'));
  const encrypted = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const authTag = cipher.getAuthTag();
  return Buffer.concat([iv, authTag, encrypted]).toString('base64');
}

export function decryptWithAad(ciphertextB64, aad) {
  const key = getEncKey();
  const data = Buffer.from(ciphertextB64, 'base64');
  if (data.length < 12 + 16 + 1) {
    throw new Error('Ciphertext too short');
  }
  const iv = data.subarray(0, 12);
  const authTag = data.subarray(12, 28);
  const encrypted = data.subarray(28);
  const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
  decipher.setAAD(Buffer.from(aad, 'utf8'));
  decipher.setAuthTag(authTag);
  return Buffer.concat([decipher.update(encrypted), decipher.final()]).toString('utf8');
}

// --- Dados da sessão armazenados no Redis ---
export function makeSessionData(
  userId,
  email,
  nome,
  empresaId,
  role,
  access_token,
  refresh_token,
  expires_in,
  mfaVerified = false
) {
  const now = Date.now();
  return {
    userId,
    email,
    nome,
    empresaId,
    role,
    supabaseAccessToken: access_token,
    supabaseRefreshToken: refresh_token,
    createdAt: now,
    expiresAt: now + expires_in * 1000,
    mfaVerified,
  };
}

export function isSessionExpired(session) {
  return Date.now() >= session.expiresAt;
}
