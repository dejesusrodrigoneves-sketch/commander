import { z } from "zod";

const envSchema = z.object({
  DATABASE_URL: z.string().min(1),
  SUPABASE_URL: z.string().url(),
  SUPABASE_SERVICE_ROLE_KEY: z.string().min(1),
  SUPABASE_STORAGE_BUCKET: z.string().min(1).default("product-images"),
  ALLOWED_ORIGINS: z.string().default("*"), // MVP sem auth: qualquer origem de frontend (workers.dev, pages.dev, custom)
  PORT: z.coerce.number().int().positive().default(3000)
});

export function loadConfig(env = process.env) {
  const parsed = envSchema.safeParse(env);
  if (!parsed.success) {
    const detail = parsed.error.issues.map(i => i.path.join(".") + ": " + i.message).join("; ");
    throw new Error("Configuracao invalida: " + detail);
  }
  const d = parsed.data;
  return {
    databaseUrl: d.DATABASE_URL,
    supabaseUrl: d.SUPABASE_URL,
    supabaseServiceRoleKey: d.SUPABASE_SERVICE_ROLE_KEY,
    storageBucket: d.SUPABASE_STORAGE_BUCKET,
    allowedOrigins: d.ALLOWED_ORIGINS.split(",").map(s => s.trim()).filter(Boolean),
    port: d.PORT
  };
}
