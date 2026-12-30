import { loadConfig } from "./config.js";
import { migrateAtBoot } from "./migrate-boot.js";
import { createPool } from "./db.js";
import { createStorage } from "./storage.js";
import { createServices } from "./services/index.js";
import { createApp } from "./app.js";
import { runBillingJob } from "./billing/job.js";
import { createAsaasClient } from "./billing/asaas.js";
import { createResendClient } from "./notify/resend.js";
import { processOnce as processOutboxOnce, purgeOnce as purgeSecurityOnce } from "./notify/outbox.js";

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
  runBillingJob({ pool, asaas: billingAsaas, diasTolerancia: config.billing?.diasTolerancia ?? 3, valorMensal: config.billing?.valorMensal ?? null, diasCancelamento: config.billing?.cancelamentoDias ?? 30 }).catch((e) =>
    console.error("[billing-job] erro:", e.message)
  );
const BILLING_JOB_INTERVAL_MS = 24 * 60 * 60 * 1000;
const billingJobTimer = setInterval(runBillingJobSafe, BILLING_JOB_INTERVAL_MS);
billingJobTimer.unref?.();
runBillingJobSafe(); // primeira execução no boot (idempotente via advisory lock)

// Outbox de alertas de segurança (spec v2 §7/D10): processa pendências vencidas a cada 60s.
// Advisory lock evita duplicidade entre instâncias; sem RESEND_API_KEY acumula backlog (D10b).
const resendClient = createResendClient({ apiKey: config.resendApiKey, fromEmail: config.resendFromEmail });
const runOutboxSafe = () =>
  processOutboxOnce(pool, resendClient, { timezone: config.appDefaultTimezone }).catch((e) =>
    console.error("[notify-outbox] erro:", e.message)
  );
const OUTBOX_INTERVAL_MS = 60 * 1000;
const outboxTimer = setInterval(runOutboxSafe, OUTBOX_INTERVAL_MS);
outboxTimer.unref?.();
runOutboxSafe(); // primeira execução no boot (idempotente via advisory lock)

// Purge de retenção LGPD (D17): diário; remove SOMENTE o elegível (sent>30d, recovery>90d, tokens>24d, devices>30d, access_events>retention).
const runPurgeSafe = () =>
  purgeSecurityOnce(pool, { retentionDays: config.securityRetentionDays }).catch((e) =>
    console.error("[security-purge] erro:", e.message)
  );
const PURGE_INTERVAL_MS = 24 * 60 * 60 * 1000;
const purgeTimer = setInterval(runPurgeSafe, PURGE_INTERVAL_MS);
purgeTimer.unref?.();
