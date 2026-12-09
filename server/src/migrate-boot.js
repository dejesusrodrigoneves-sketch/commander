import { runMigrations } from "../scripts/migrate.js";

// Boot nao pode morrer por causa das migracoes: se o banco estiver inalcancavel
// (ex.: ENETUNREACH por falta de rota IPv6) loga e segue.
// Mas o erro NUNCA pode ser engolido em silencio: ele e devolvido para que
// /api/health e /api/health/strict mostrem que o schema pode estar incompleto
// (foi o que mascarou o 42601 de CREATE POLICY IF NOT EXISTS).
export async function migrateAtBoot(pool) {
  try {
    const applied = await runMigrations(pool);
    if (applied.length) {
      console.log("[migrate] aplicadas: " + applied.join(", "));
    } else {
      console.log("[migrate] nenhuma migracao pendente");
    }
    return { applied, error: null };
  } catch (error) {
    const detail = { code: error.code || null, message: error.message };
    console.error(
      "[migrate] FALHOU no boot — schema pode estar incompleto:",
      error.code || "",
      error.message
    );
    return { applied: null, error: detail };
  }
}
