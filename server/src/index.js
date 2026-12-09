import { loadConfig } from "./config.js";
import { migrateAtBoot } from "./migrate-boot.js";
import { createPool } from "./db.js";
import { createStorage } from "./storage.js";
import { createServices } from "./services/index.js";
import { createApp } from "./app.js";

const config = loadConfig();
const pool = createPool(config);
// Migracoes idempotentes no boot (nao derruba o app se o banco estiver inalcancavel,
// mas o erro fica visivel em /api/health e /api/health/strict)
const migrations = await migrateAtBoot(pool);
const storage = createStorage(config);
const services = createServices(pool, storage, config);
const app = await createApp({ config, pool, storage, services, migrations });

await app.listen({ port: config.port, host: "0.0.0.0" });
console.log("API ouvindo em http://0.0.0.0:" + config.port);
