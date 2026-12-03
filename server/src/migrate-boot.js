import { runMigrations } from "../scripts/migrate.js";

// Boot não pode morrer por causa das migrações: se o banco estiver inalcançável
// (ex.: ENETUNREACH por falta de rota IPv6), loga e segue — /api/health mostra db:"down".
export async function migrateAtBoot(pool) {
  try {
    const applied = await runMigrations(pool);
    if (applied.length) console.log("[migrate] aplicadas: " + applied.join(", "));
    return applied;
  } catch (error) {
    console.error("[migrate] falhou no boot (app segue sem migrações):", error.code || "", error.message);
    return null;
  }
}
