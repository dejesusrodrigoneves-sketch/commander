import { loadConfig } from "./server/.tmp-g409c/src/config.js";
import { createApp } from "./server/.tmp-g409c/src/app.js";
import { sessionFor, cookie, TEST_EMPRESA_ID } from "./server/.tmp-g409c/tests/helpers/sessions.mjs";
const HEX64 = "0123456789abcdef".repeat(4);
const env = { DATABASE_URL: "postgres://u:p@localhost:5432/db", SUPABASE_URL: "https://xyz.supabase.co", SUPABASE_SERVICE_ROLE_KEY: "k", SUPABASE_ANON_KEY: "anon", ENCRYPTION_KEY: HEX64, REDIS_URL: "rediss://default:pass@host:6379", SESSION_SECRET: "sessao_secreta_teste_12345678901234567890", ASAAS_API_KEY: "k2", ASAAS_WEBHOOK_TOKEN: "wh-token-32chars-abcdefghijklmnopqrstuvwxyz", BILLING_VALOR_MENSAL: "99.9" };
function fakePool(empRow) {
  const state = { empresa: { id: TEST_EMPRESA_ID, billing_status: "trial", trial_ends_at: null, isento_cobranca: false, asaas_subscription_id: null, asaas_customer_id: null, billing_method: null, cobranca_valor: 99.9, cpf_cnpj: "12345678901", ...empRow }, calls: [] };
  const mk = async (sql, params = []) => {
    state.calls.push({ sql, params });
    if (/for update/i.test(sql)) return { rows: [state.empresa] };
    if (/^begin$|^commit$|^rollback$/i.test(sql.trim())) return { rows: [] };
    if (/select id, cpf_cnpj, asaas_customer_id, asaas_subscription_id, billing_status, isento_cobranca from empresas/i.test(sql)) return { rows: [state.empresa] };
    if (/update empresas set asaas_customer_id/i.test(sql)) { state.empresa.asaas_customer_id = params[0]; return { rows: [] }; }
    if (/update empresas set asaas_subscription_id = null/i.test(sql)) { state.empresa.asaas_subscription_id = null; return { rows: [] }; }
    if (/update empresas set asaas_subscription_id/i.test(sql)) { state.empresa.asaas_subscription_id = params[0]; return { rows: [] }; }
    if (/update empresas set billing_method/i.test(sql)) { state.empresa.billing_method = sql.match(/billing_method = '(\w+)'/)[1]; return { rows: [] }; }
    return { rows: [] };
  };
  return { query: mk, connect: async () => ({ query: mk, release: () => {} }), state };
}
const calls = [];
const asaas = {
  calls,
  criarCliente: async () => ({ id: "cus_new" }),
  criarAssinaturaPix: async () => ({ id: "sub_new" }),
  criarCheckoutRecorrente: async () => ({ id: "chk_1", link: "https://x" }),
  buscarPorExternalReference: async () => ({ data: [] }),
  listarCobrancas: async () => ({ data: [] }),
  criarCobrancaPixAvulsa: async () => ({ id: "pay_av", invoiceUrl: "https://x/i/av", walletButtonUrl: null, value: 99.9, dueDate: "2027-01-05", billingType: "PIX" }),
  listarCobrancasPorCustomer: async () => ({ data: [] }),
  suspenderAssinatura: async () => ({}),
  cancelarAssinatura: async (id) => { calls.push({ op: "cancelarAssinatura", id }); throw new Error("cancel down"); }
};
const app = await createApp({ config: loadConfig(env), pool: fakePool({ asaas_subscription_id: "sub_old" }), storage: null, services: {}, auth: { supabase: { auth: {} }, redis: { isReady: () => true, status: "ready" } }, asaasClient: asaas });
const sid = await sessionFor({ empresaId: TEST_EMPRESA_ID });
const res = await app.inject({ method: "POST", url: "/api/billing/assinatura", ...cookie(sid), payload: { metodo: "pix" } });
console.log("status:", res.statusCode);
console.log("body:", res.body.slice(0, 300));
process.exit(0);
