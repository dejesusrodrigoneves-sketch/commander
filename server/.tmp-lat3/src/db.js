import pg from "pg";

export function createPool(config) {
  return new pg.Pool({
    connectionString: config.databaseUrl,
    ssl: { rejectUnauthorized: false },
    max: 10,
    // Latência diagnóstica (spec pix-overlay): pool quente entre requests —
    // keep-alive no socket e conexões ociosas mantidas até 30s.
    keepAlive: true,
    idleTimeoutMillis: 30000,
    connectionTimeoutMillis: 10000
  });
}
