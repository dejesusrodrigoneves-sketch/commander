import { loadConfig } from "./config.js";
import { runMigrations } from "../scripts/migrate.js";
import { createPool } from "./db.js";
import { createStorage } from "./storage.js";
import { createServices } from "./services/index.js";
import { createApp } from "./app.js";

const config = loadConfig();
const pool = createPool(config);
// Migrações idempotentes no boot: garante o schema na primeira subida (Railway)
const applied = await runMigrations(pool);
if (applied.length) console.log("[migrate] aplicadas: " + applied.join(", "));
const storage = createStorage(config);
const services = createServices(pool, storage, config);
const app = await createApp({ config, pool, storage, services });

await app.listen({ port: config.port, host: "0.0.0.0" });
console.log("API ouvindo em http://0.0.0.0:" + config.port);
