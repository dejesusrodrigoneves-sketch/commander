
import pg from "pg";
import fs from "node:fs";
import path from "node:path";
import dotenv from "dotenv";
import { fileURLToPath } from "node:url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Carrega o .env da raiz do projeto
dotenv.config({
  path: path.resolve(__dirname, "../../.env")
});

const DEFAULT_DIR = path.join(__dirname, "../../supabase/migrations");

export async function runMigrations(pool, migrationsDir = DEFAULT_DIR) {
  await pool.query(
    "create table if not exists schema_migrations (version text primary key, applied_at timestamptz not null default now())"
  );

  const applied = new Set(
    (await pool.query("select version from schema_migrations")).rows.map(r => r.version)
  );

  const files = fs.readdirSync(migrationsDir).filter(f => f.endsWith(".sql")).sort();
  const appliedNow = [];

  for (const file of files) {
    if (applied.has(file)) continue;

    const sql = fs.readFileSync(path.join(migrationsDir, file), "utf8");
    const client = await pool.connect();

    try {
      await client.query("begin");
      await client.query(sql);
      await client.query("insert into schema_migrations (version) values ($1)", [file]);
      await client.query("commit");
      appliedNow.push(file);
    } catch (error) {
      await client.query("rollback");
      throw error;
    } finally {
      client.release();
    }
  }

  return appliedNow;
}

const isMain = process.argv[1] &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isMain) {
  const databaseUrl = process.env.DATABASE_URL;

  if (!databaseUrl) {
    console.error("DATABASE_URL ausente");
    process.exit(1);
  }

  const pool = new pg.Pool({
    connectionString: databaseUrl,
    ssl: { rejectUnauthorized: false }
  });

  try {
    const applied = await runMigrations(pool);
    console.log(
      applied.length
        ? "Aplicadas: " + applied.join(", ")
        : "Nenhuma migracao pendente"
    );
  } finally {
    await pool.end();
  }
}