import { z } from "zod";
import { normalizeEncryptionKey } from "./auth/session.js";
import { normalizeRedisUrl } from "./auth/store.js";

// Variaveis OBRIGATORIAS: sem elas a API nao tem funcao (banco/armazenamento) e o
// boot falha com uma mensagem unica e acionavel.
// Variaveis de autenticacao sao OPCIONAIS de proposito: quando faltam ou estao
// malformadas a API sobe normalmente e apenas as rotas /api/auth respondem 503 com
// diagnostico (nunca derruba o processo — era a causa do loop de deploy na Railway).
const envSchema = z.object({
  DATABASE_URL: z.string().min(1),
  SUPABASE_URL: z.string().url(),
  SUPABASE_ANON_KEY: z.string().min(1).optional(),
  SUPABASE_SERVICE_ROLE_KEY: z.string().min(1),
  SUPABASE_STORAGE_BUCKET: z.string().min(1).default("product-images"),
  ALLOWED_ORIGINS: z.string().default("*"),
  PORT: z.coerce.number().int().positive().default(3000),
  ENCRYPTION_KEY: z.string().optional(),
  SESSION_SECRET: z.string().optional(),
  REDIS_URL: z.string().optional(),
  FRONTEND_URL: z.string().optional(),
  NODE_ENV: z.string().optional(),
  SESSION_TTL_SECONDS: z.coerce.number().int().positive().default(7200),
  SESSION_MAX_AGE_SECONDS: z.coerce.number().int().positive().default(86400),
  // Billing (spec v2 §9.1): opcionais de proposito — ausencia degrada, nao derruba o boot.
  ASAAS_API_KEY: z.string().optional(),
  ASAAS_BASE_URL: z.string().optional(),
  ASAAS_WEBHOOK_TOKEN: z.string().optional(),
  TRIAL_DAYS: z.coerce.number().int().positive().default(14),
  BILLING_VALOR_MENSAL: z.coerce.number().nonnegative().optional(),
  BILLING_DIAS_TOLERANCIA: z.coerce.number().int().nonnegative().default(3),
  BILLING_JUROS_MENSAL: z.coerce.number().nonnegative().default(1),
  BILLING_MULTA_ATRASO: z.coerce.number().nonnegative().default(2),
  BILLING_JUROS_TETO_DIAS: z.coerce.number().int().nonnegative().default(29),
  BILLING_CANCELAMENTO_DIAS: z.coerce.number().int().nonnegative().default(30),
  BILLING_GATE_ENABLED: z.string().default("true").transform((s) => s.trim().toLowerCase() !== "false"),
  ONBOARDING_RATE_MAX: z.coerce.number().int().positive().default(10),
  // 2FA/segurança (spec v2 §11) — PRECISAM estar no schema: zod REMOVE chaves
  // não declaradas de parsed.data (bug latente: TOTP_ENABLED/TRUST_PROXY nunca
  // eram lidos do env; testes só passavam sobrescrevendo cfg manualmente).
  TOTP_ENABLED: z.string().optional(),
  TOTP_MANDATORY_ROLES: z.string().optional(),
  TOTP_ISSUER_NAME: z.string().optional(),
  SECURITY_RETENTION_DAYS: z.coerce.number().int().positive().default(365),
  // Infra (spec v2 §11)
  TRUST_PROXY: z.string().optional(),
  GEOIP_PROVIDER: z.string().optional(),
  APP_DEFAULT_TIMEZONE: z.string().optional(),
  // Resend (spec v2 §7/D10): opcionais — sem key, outbox acumula backlog (D10b), login nunca bloqueia.
  RESEND_API_KEY: z.string().optional(),
  RESEND_FROM_EMAIL: z.string().optional(),
  RESEND_WEBHOOK_SECRET: z.string().optional()
});

// Chaves de autenticacao que podem faltar sem impedir o boot.
const AUTH_KEYS = ["SUPABASE_ANON_KEY", "REDIS_URL", "ENCRYPTION_KEY"];

// O painel da Railway injeta o valor CRU: aspas e espacos acidentais NAO sao
// removidos (o dotenv local remove). Normalizamos aqui para que "chave" e chave
// tenham o mesmo significado nos dois ambientes.
export function sanitizeEnvValue(value) {
  if (typeof value !== "string") return value;
  return value.trim().replace(/^["']+|["']+$/g, "").trim();
}

export function sanitizeEnv(env = {}) {
  const out = {};
  for (const [key, value] of Object.entries(env)) {
    out[key] = sanitizeEnvValue(value);
  }
  return out;
}

// Diagnostico NAO fatal da configuracao de autenticacao.
export function inspectAuthConfig(config = {}) {
  const problems = [];
  for (const key of AUTH_KEYS) {
    const value = config[key === "SUPABASE_ANON_KEY" ? "supabaseAnonKey" : key === "REDIS_URL" ? "redisUrl" : "encryptionKey"];
    if (!value) problems.push(key + " ausente");
  }
  if (config.encryptionKey) {
    try {
      normalizeEncryptionKey(config.encryptionKey);
    } catch (err) {
      problems.push(err.message);
    }
  }
  if (config.redisUrl) {
    try {
      // Mesma validacao usada pelo ioredis na criacao do cliente (fonte unica).
      normalizeRedisUrl(config.redisUrl);
    } catch (err) {
      problems.push(err.message);
    }
  }
  return problems;
}

export function loadConfig(env = process.env) {
  const parsed = envSchema.safeParse(sanitizeEnv(env));
  if (!parsed.success) {
    throw new Error(
      "Configuracao invalida: " +
        parsed.error.issues.map((i) => i.path.join(".") + ": " + i.message).join("; ")
    );
  }
  const cfg = parsed.data;
  const allowedOrigins = cfg.ALLOWED_ORIGINS.split(",").map((s) => s.trim()).filter(Boolean);

  const config = {
    databaseUrl: cfg.DATABASE_URL,
    supabaseUrl: cfg.SUPABASE_URL,
    supabaseAnonKey: cfg.SUPABASE_ANON_KEY ?? null,
    supabaseServiceRoleKey: cfg.SUPABASE_SERVICE_ROLE_KEY,
    storageBucket: cfg.SUPABASE_STORAGE_BUCKET,
    allowedOrigins,
    port: cfg.PORT,
    encryptionKey: cfg.ENCRYPTION_KEY ?? null,
    sessionSecret: cfg.SESSION_SECRET ?? null,
    redisUrl: cfg.REDIS_URL ?? null,
    frontendUrl: cfg.FRONTEND_URL ?? null,
    nodeEnv: cfg.NODE_ENV ?? null,
    sessionTtlSeconds: cfg.SESSION_TTL_SECONDS,
    sessionMaxAgeSeconds: cfg.SESSION_MAX_AGE_SECONDS,
    totpEnabled: cfg.TOTP_ENABLED === "true",
    totpMandatoryRoles: String(cfg.TOTP_MANDATORY_ROLES || "superadmin").split(",").map((s) => s.trim()).filter(Boolean),
    totpIssuerName: cfg.TOTP_ISSUER_NAME || "Commander",
    securityRetentionDays: Number(cfg.SECURITY_RETENTION_DAYS || 365),
    // spec v2 §11: TRUST_PROXY aceita boolean ou número de hops (Fastify).
    trustProxy: cfg.TRUST_PROXY === "true" ? true : cfg.TRUST_PROXY === "false" || cfg.TRUST_PROXY === undefined || cfg.TRUST_PROXY === "" ? false : Number(cfg.TRUST_PROXY),
    geoipProvider: cfg.GEOIP_PROVIDER || "ip-api",
    appDefaultTimezone: cfg.APP_DEFAULT_TIMEZONE || "America/Sao_Paulo",
    resendApiKey: cfg.RESEND_API_KEY ?? null,
    resendFromEmail: cfg.RESEND_FROM_EMAIL ?? null,
    resendWebhookSecret: cfg.RESEND_WEBHOOK_SECRET ?? null,
    billing: {
      apiKey: cfg.ASAAS_API_KEY ?? null,
      baseUrl: cfg.ASAAS_BASE_URL ?? "https://api-sandbox.asaas.com",
      webhookToken: cfg.ASAAS_WEBHOOK_TOKEN ?? null,
      trialDays: cfg.TRIAL_DAYS,
      valorMensal: cfg.BILLING_VALOR_MENSAL ?? null,
      diasTolerancia: cfg.BILLING_DIAS_TOLERANCIA,
      jurosMensal: cfg.BILLING_JUROS_MENSAL,
      multaAtraso: cfg.BILLING_MULTA_ATRASO,
      jurosTetoDias: cfg.BILLING_JUROS_TETO_DIAS,
      cancelamentoDias: cfg.BILLING_CANCELAMENTO_DIAS,
      gateEnabled: cfg.BILLING_GATE_ENABLED,
      onboardingRateMax: cfg.ONBOARDING_RATE_MAX,
      // Guard de boot (B1.6/N-05): produção apontando para sandbox = erro visível, não fatal.
      sandboxEmProducao: cfg.NODE_ENV === "production" && (cfg.ASAAS_BASE_URL ?? "").includes("sandbox")
    }
  };

  const problems = inspectAuthConfig(config);
  config.authProblems = problems;
  config.authConfigured = problems.length === 0;
  return config;
}
