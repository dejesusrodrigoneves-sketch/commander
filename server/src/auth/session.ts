// Session utilities — entropia, hash e criptografia para sessões server-side.
// Nunca expõe tokens do Supabase ao navegador; apenas um identificador opaco de sessão em cookie.
import crypto from "node:crypto";

// --- Entropia: identificador de sessão com 256 bits ---
export function createSessionId(): string {
  return crypto.randomBytes(32).toString("hex"); // 64 chars hex = 256 bits
}

// --- Hash da chave do Redis (não armazena o ID bruto) ---
export function hashSessionId(sessionId: string): string {
  return crypto.createHash("sha256").update(sessionId).digest("hex");
}

// --- Criptografia AES-256-GCM para tokens do Supabase no Redis ---
const ENC_KEY_HEX = process.env.ENCRYPTION_KEY;
if (!ENC_KEY_HEX || ENC_KEY_HEX.length !== 64) {
  throw new Error("ENCRYPTION_KEY deve ser uma string hex de 64 caracteres (32 bytes) para AES-256-GCM");
}
const ENC_KEY = Buffer.from(ENC_KEY_HEX, "hex");

interface TokenPayload {
  access_token: string;
  refresh_token: string;
  expires_in: number;
  expires_at: number; // timestamp ms
}

export function encryptTokens(tokens: TokenPayload): string {
  const iv = crypto.randomBytes(12); // GCM recommended IV size
  const cipher = crypto.createCipheriv("aes-256-gcm", ENC_KEY, iv);
  const plaintext = JSON.stringify(tokens);
  const encrypted = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()]);
  const authTag = cipher.getAuthTag();
  return Buffer.concat([iv, authTag, encrypted]).toString("base64");
}

export function decryptTokens(ciphertextB64: string): TokenPayload {
  const data = Buffer.from(ciphertextB64, "base64");
  if (data.length < 12 + 16 + 1) {
    throw new Error("Ciphertext too short");
  }
  const iv = data.subarray(0, 12);
  const authTag = data.subarray(12, 28);
  const encrypted = data.subarray(28);
  const decipher = crypto.createDecipheriv("aes-256-gcm", ENC_KEY, iv);
  decipher.setAuthTag(authTag);
  const decrypted = Buffer.concat([decipher.update(encrypted), decipher.final()]);
  return JSON.parse(decrypted.toString("utf8"));
}

// --- Dados da sessão armazenados no Redis ---
export interface SessionData {
  userId: string;
  email: string;
  empresaId: string | null; // null para admin-mestre sem empresa específica
  role: "admin" | "funcionario";
  supabaseAccessToken: string;
  supabaseRefreshToken: string;
  createdAt: number;
  expiresAt: number;
  mfaVerified: boolean;
}

export function makeSessionData(
  userId: string,
  email: string,
  empresaId: string | null,
  role: "admin" | "funcionario",
  access_token: string,
  refresh_token: string,
  expires_in: number,
  mfaVerified: boolean = false
): SessionData {
  const now = Date.now();
  return {
    userId,
    email,
    empresaId,
    role,
    supabaseAccessToken: access_token,
    supabaseRefreshToken: refresh_token,
    createdAt: now,
    expiresAt: now + expires_in * 1000,
    mfaVerified,
  };
}

export function isSessionExpired(session: SessionData): boolean {
  return Date.now() >= session.expiresAt;
}
