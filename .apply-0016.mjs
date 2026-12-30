import { readFileSync } from "node:fs";
const line = readFileSync(".env", "utf8").split(/\r?\n/).find((l) => l.startsWith("DATABASE_URL="));
const url = line.slice("DATABASE_URL=".length).trim().replace(/^"|"$/g, "");
const pgMod = await import("./server/node_modules/pg/lib/index.js");
const pg = pgMod.default || pgMod;
const { Pool } = pg;
const pool = new Pool({ connectionString: url, ssl: { rejectUnauthorized: false } });
const ddl = readFileSync("supabase/migrations/0016_security_2fa.sql", "utf8");
await pool.query(ddl);
const tables = await pool.query("select table_name from information_schema.tables where table_schema='public' and table_name in ('totp_secrets','totp_recovery_codes','trusted_devices','access_events','notification_outbox','security_action_tokens','security_blocks') order by table_name");
console.log("tables:", tables.rows.map((r) => r.table_name).join(", "));
const idx = await pool.query("select indexname from pg_indexes where indexname in ('ux_totp_secret_ativo','ux_recovery_hash','idx_outbox_status','idx_devices_usuario','idx_access_events_usuario','idx_blocks_usuario','idx_recovery_usuario') order by indexname");
console.log("indexes:", idx.rows.map((r) => r.indexname).join(", "));
// unique parcial realmente única?
const con = await pool.query("select conname, contype from pg_constraint where conname in ('ux_totp_secret_ativo') or conindid in (select oid from pg_indexes where indexname='ux_totp_secret_ativo')");
console.log("constraint unique parcial:", JSON.stringify(con.rows));
await pool.end();
process.exit(0);
