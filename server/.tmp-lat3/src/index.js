import { loadConfig } from "./config.js?v=lat3";
import { migrateAtBoot } from "./migrate-boot.js?v=lat3";
import { createPool } from "./db.js?v=lat3";
import { createStorage } from "./storage.js?v=lat3";
import { createServices } from "./services/index.js?v=lat3";
import { createApp } from "./app.js?v=lat3";
import { runBillingJob } from "./billing/job.js?v=lat3";
import { createAsaasClient } from "./billing/asaas.js?v=lat3";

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

// Job de reconciliação de cobrança (spec §9.5): trial expirado, inadimplência por
// tolerância e retry de saga. Advisory lock evita duplicidade entre instâncias.
const billingAsaas = config.billing?.apiKey
  ? createAsaasClient({ baseUrl: config.billing.baseUrl, apiKey: config.billing.apiKey })
  : null;
const runBillingJobSafe = () =>
  runBillingJob({ pool, asaas: billingAsaas, diasTolerancia: config.billing?.diasTolerancia ?? 3, valorMensal: config.billing?.valorMensal ?? null }).catch((e) =>
    console.error("[billing-job] erro:", e.message)
  );
const BILLING_JOB_INTERVAL_MS = 24 * 60 * 60 * 1000;
const billingJobTimer = setInterval(runBillingJobSafe, BILLING_JOB_INTERVAL_MS);
billingJobTimer.unref?.();
runBillingJobSafe(); // primeira execução no boot (idempotente via advisory lock)
