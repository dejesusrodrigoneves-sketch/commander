import { API_BASE_URL, BAR_NAME } from "./config.js";
import { createApiClient } from "./api.js";
import { state } from "./state.js";
import { createMesasView } from "./views/mesas.js";
import { createProdutosView } from "./views/produtos.js";
import { createCaixaView } from "./views/caixa.js";
import { printOrder } from "./utils/receipt.js";
import { formatBRL } from "./utils/money.js";
import { qs } from "./utils/dom.js";
import { loadInitialData } from "./bootstrap.js";
import { auth, me, logout } from "./auth.js";
import { withLoading } from "./utils/loading.js";
import { applyViewVisibility, applySuperadminVisibility, applyTenantNavVisibility, applySuperadminNavVisibility, SUPERADMIN_ABAS } from "./navigation.js";
import { createSuperadminView } from "./views/superadmin.js";
import { createBillingView } from "./views/billing.js";
import { createSegurancaView } from "./views/seguranca.js";

const api = createApiClient(API_BASE_URL);

// LGPD/I1: em produção o frontend é cross-origin do backend (Railway); aponta os links
// da política para a origem do backend. Em dev (API_BASE_URL vazio) fica relativo (proxy Vite).
for (const a of document.querySelectorAll("a.privacidade-link")) {
  if (API_BASE_URL) a.href = API_BASE_URL + "/privacidade";
}

let currentView = "mesas";
let currentUser = null;

function atualizarUsuarioLogado() {
  const el = qs("#usuario-logado");
  if (!el) return;
  if (currentUser && currentUser.nome) { el.textContent = "Olá, " + currentUser.nome; el.hidden = false; }
  else { el.hidden = true; }
}

async function initAuth() {
  try {
    const data = await me();
    currentUser = data.user;
    atualizarUsuarioLogado();
    return true;
  } catch (e) {
    console.log("[main] initAuth falhou (usuário não autenticado):", e.message);
    currentUser = null;
  atualizarUsuarioLogado();
    showLoginView();
    return false;
  }
}

function showLoginView() {
  const ul = qs("#usuario-logado"); if (ul) ul.hidden = true;
  // Nada autenticado visível: remove active das views protegidas (defesa contra flash)
  document.querySelector("#view-mesas").hidden = true;
  document.querySelector("#view-produtos").hidden = true;
  document.querySelector("#view-caixa").hidden = true;
  document.querySelector("#view-billing").hidden = true;
  document.querySelector("#view-billing").classList.remove("active");
  const vs = document.querySelector("#view-seguranca"); if (vs) { vs.hidden = true; vs.classList.remove("active"); }
  const vi = document.querySelector("#view-incidente"); if (vi) { vi.hidden = true; vi.classList.remove("active"); }
  const f2 = document.querySelector("#login-2fa-form"); if (f2) f2.hidden = true;
  const f1 = document.querySelector("#login-form"); if (f1) f1.hidden = false;
  const bbLogin = document.querySelector("#billing-banner"); if (bbLogin) bbLogin.hidden = true;
  document.querySelector("#view-mesas").classList.remove("active");
  document.querySelector("#view-produtos").classList.remove("active");
  document.querySelector("#view-caixa").classList.remove("active");
  document.querySelector("#view-login").hidden = false;
  document.querySelector("#view-login").classList.add("active");
  document.querySelector("nav.main-nav").hidden = true;
}

function requireAuth() {
  if (!currentUser) {
    document.querySelector("#view-mesas").hidden = true;
    document.querySelector("#view-produtos").hidden = true;
    document.querySelector("#view-caixa").hidden = true;
    document.querySelector("#view-billing").hidden = true;
    document.querySelector("#view-billing").classList.remove("active");
    document.querySelector("#view-login").hidden = false;
    document.querySelector("#view-login").classList.add("active");
    document.querySelector("nav.main-nav").hidden = true;
    return false;
  }
  return true;
}

function showAuthenticatedView() {
  atualizarUsuarioLogado();
  document.querySelector("#view-login").hidden = true;
  document.querySelector("#view-register-company").hidden = true;
  document.querySelector("nav.main-nav").hidden = false;
  // Tenant: 4 botões de nav visíveis, abas de superadmin ocultas (fix 2+3 — evita
  // vazamento de estado ao trocar de papel no mesmo navegador).
  applyTenantNavVisibility(document);
  if (!currentView || document.querySelector("#view-" + currentView).hidden) {
    currentView = "mesas";
  }
  applyViewVisibility(document, currentView);
  // Banner de situação (trial/bloqueado/isento) espelha o gate (spec §10.3).
  billing.render().catch(() => {});
}

let superadminAbaAtiva = "pendentes";
let superadminCarregado = false;

function showSuperadminScreen(aba) {
  superadminAbaAtiva = aba || "pendentes";
  atualizarUsuarioLogado();
  document.querySelector("#view-login").hidden = true;
  document.querySelector("#view-register-company").hidden = true;
  document.querySelector("#view-mesas").hidden = true;
  document.querySelector("#view-produtos").hidden = true;
  document.querySelector("#view-caixa").hidden = true;
  document.querySelector("#view-billing").hidden = true;
  document.querySelector("#view-billing").classList.remove("active");
  const bbSup = document.querySelector("#billing-banner"); if (bbSup) bbSup.hidden = true;
  document.querySelector("nav.main-nav").hidden = false;
  // Superadmin: esconde os 4 botões de tenant — inclusive #nav-billing ("Assinatura"),
  // que ficava sobreposta à nova aba "Assinaturas" (fix 2026-12-28).
  applySuperadminNavVisibility(document);
  document.querySelector("#btn-go-cash").hidden = true;
  applySuperadminVisibility(document, superadminAbaAtiva);
  // Carrega os dados na primeira exibição; após ações, o refresh() da view revalida
  if (!superadminCarregado) { superadminView.refresh(); superadminCarregado = true; }
}

let toastTimer;

function showToast(message, isError = false) {
  const toast = qs("#toast");
  toast.textContent = message;
  toast.classList.toggle("error", isError);
  toast.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { toast.hidden = true; }, isError ? 6000 : 3000);
}

const print = order => printOrder(order, { barName: BAR_NAME });
const mesas = createMesasView({ api, state, refreshAll, showToast, printOrder: print });
const produtos = createProdutosView({ api, state, refreshAll, showToast });
const caixa = createCaixaView({ api, state, refreshAll, showToast, printOrder: print });
const superadminView = createSuperadminView({ api, showToast });
const billing = createBillingView({ api, showToast });
const seguranca = createSegurancaView({ api, showToast });

async function refreshAll({ preserveOrder = false } = {}) {
  const { data, failed } = await loadInitialData(api);
  if (failed.length) showToast("Parte da API falhou (" + failed.length + " chamada(s)): " + failed[0].message, true);
  const { tables, categories, products, todaySales } = data;
  Object.assign(state, { tables, categories, products, todaySales });
  if (preserveOrder && state.order) state.order = await api.getOrder(state.order.id);
  mesas.renderTables();
  if (preserveOrder && state.order) mesas.renderOrder();
  produtos.renderCategories();
  produtos.renderProducts();
  qs("#stat-sales").textContent = formatBRL(state.todaySales);
  if (currentView === "caixa") await caixa.refresh();
}

async function showView(view) {
  if (!currentUser) {
    console.log("[main] showView bloqueado: usuário não autenticado, tentativa de acessar:", view);
    showLoginView();
    return;
  }
  currentView = view;
  applyViewVisibility(document, view);
  if (view === "produtos") { produtos.renderCategories(); produtos.renderProducts(); }
  if (view === "caixa") {
    try { await caixa.refresh(); } catch (error) { showToast(error.message, true); }
  }
  if (view === "billing") { await billing.render(); }
  if (view === "seguranca") { try { await seguranca.render(); } catch (error) { showToast(error.message, true); } }
}

qs("#btn-go-cash").addEventListener("click", () => showView("caixa"));

qs("#btn-logout").addEventListener("click", async () => {
  await logout();
  currentUser = null;
  atualizarUsuarioLogado();
  showLoginView(); // esconde views protegidas (incl. segurança/incidente) e reseta o passo 2FA
});

qs("#login-form").addEventListener("submit", async event => {
  event.preventDefault();
  const email = document.querySelector("#login-email").value;
  const password = document.querySelector("#login-password").value;
  const errorEl = document.querySelector("#login-error");
  errorEl.hidden = true;
  try {
    await withLoading("login", async () => {
      const res = await auth.login(email, password);
      // spec v2 §5/§9: credenciais válidas + 2FA ⇒ backend NÃO emite sessão; emite
      // cookie mfa_pending (uso único, 5min) e { mfaRequired, mfaStage }. O passo 2FA
      // troca o form; o token NUNCA vai no body/DOM (cookie httpOnly faz o transporte).
      if (res && res.mfaRequired) {
        showLogin2FAStep();
        return;
      }
      currentUser = (await me()).user ?? null;
      atualizarUsuarioLogado();
      if (currentUser.role === "superadmin") { showSuperadminScreen(); return; }
      showAuthenticatedView();
      await refreshAll();
    });
  } catch (err) {
    errorEl.hidden = false;
    errorEl.textContent = err.code === "conta_bloqueada"
      ? "Conta bloqueada por segurança. Entre em contato com o suporte."
      : (err.message || "Falha ao fazer login");
  }
});

// --- Passo 2FA do login (spec v2 §5.0/§9): TOTP ou código de recuperação no MESMO campo ---
function showLogin2FAStep() {
  const f = qs("#login-form"); if (f) f.hidden = true;
  const f2 = qs("#login-2fa-form"); if (f2) { f2.hidden = false; }
  const code = qs("#login-2fa-code"); if (code) { code.value = ""; code.focus(); }
  const err = qs("#login-2fa-error"); if (err) err.hidden = true;
}

qs("#btn-2fa-back").addEventListener("click", () => {
  const f2 = qs("#login-2fa-form"); if (f2) f2.hidden = true;
  const f = qs("#login-form"); if (f) f.hidden = false;
});

qs("#login-2fa-form").addEventListener("submit", async event => {
  event.preventDefault();
  const code = qs("#login-2fa-code").value.trim();
  const errorEl = qs("#login-2fa-error");
  errorEl.hidden = true;
  if (!code) { errorEl.hidden = false; errorEl.textContent = "Informe o código."; return; }
  try {
    await withLoading("login", async () => {
      // Cookie mfa_pending viaja automático (credentials:include); body só com o código.
      await auth.mfaVerify(code);
      currentUser = (await me()).user ?? null;
      atualizarUsuarioLogado();
      qs("#login-2fa-form").hidden = true;
      qs("#login-form").hidden = false;
      if (currentUser.role === "superadmin") { showSuperadminScreen(); return; }
      showAuthenticatedView();
      await refreshAll();
    });
  } catch (err) {
    errorEl.hidden = false;
    errorEl.textContent = err.code === "invalid_mfa"
      ? "Código inválido. Confira o app ou use um código de recuperação (XXXXX-XXXXX)."
      : (err.message || "Falha ao verificar o código");
  }
});

// Termo de atraso do cadastro servido por /billing/preco (spec v3 §4.22.6 / J5 / D13=a).
// Em falha, mantém o texto estático (fallback) — não bloqueia o cadastro.
async function carregarTermosCadastro() {
  const el = qs("#reg-termos");
  if (!el) return;
  try {
    const p = await api.billingPreco();
    const partes = ["Teste grátis por " + (p.trialDias ?? 14) + " dias. Após o período, assinatura mensal."];
    if (p.textoAtraso) partes.push(p.textoAtraso);
    el.textContent = partes.join(" ");
  } catch { /* fallback: texto estático */ }
}

qs("#btn-register-company").addEventListener("click", () => {
  document.querySelector("#view-login").hidden = true;
  document.querySelector("#view-register-company").hidden = false;
  document.querySelector("#view-register-company").classList.add("active");
  carregarTermosCadastro();
});

qs("#btn-back-to-login").addEventListener("click", () => {
  document.querySelector("#view-register-company").hidden = true;
  document.querySelector("#view-login").hidden = false;
  document.querySelector("#view-login").classList.add("active");
});

qs("#register-company-form").addEventListener("submit", async event => {
  event.preventDefault();
  const email = document.querySelector("#reg-email").value;
  const password = document.querySelector("#reg-password").value;
  const name = document.querySelector("#reg-name").value;
  const errorEl = document.querySelector("#reg-error");
  errorEl.hidden = true;
  // LGPD (spec §8/§9): consentimento à Política de Privacidade é obrigatório.
  const consentPrivacy = document.querySelector("#reg-consent-privacy").checked;
  if (!consentPrivacy) {
    errorEl.hidden = false;
    errorEl.textContent = "Você precisa aceitar a Política de Privacidade para continuar.";
    document.querySelector("#reg-consent-privacy").focus();
    return;
  }
  const whatsapp = document.querySelector("#reg-whatsapp").value;
  const consentMarketing = document.querySelector("#reg-consent-marketing").checked;
  try {
    await withLoading("createCompany", async () => {
      const cpfCnpj = document.querySelector("#reg-cpf-cnpj").value;
      await auth.createCompany({ name, email, password, nome: name, cpfCnpj, whatsapp, consentPrivacy, consentMarketing });
      await auth.login(email, password);
      currentUser = await me();
      showAuthenticatedView();
      await refreshAll();
    });
  } catch (err) {
    errorEl.hidden = false;
    errorEl.textContent = err.message || "Falha ao criar empresa";
  }
});

for (const view of ["mesas", "produtos", "caixa", "billing", "seguranca"]) {
  qs("#nav-" + view).addEventListener("click", () => showView(view));
}
for (const aba of SUPERADMIN_ABAS) {
  qs("#nav-superadmin-" + aba).addEventListener("click", () => showSuperadminScreen(aba));
}

// --- View de incidente (spec v2 D14/D28 + plano T10): link de e-mail em FRAGMENT ---
// #seguranca/incident?t=<token> — funciona SEM login: o token (hash, 15min, uso único)
// É o autenticador. Ações POST com token no CORPO (nunca em query/Referer).
function parseIncidentToken() {
  const h = window.location.hash || "";
  const m = h.match(/^#seguranca\/incident\?(?:.*&)?t=([^&]+)/);
  return m ? decodeURIComponent(m[1]) : null;
}

async function showIncidentView(token) {
  currentUser = null; // página de incidente não depende de sessão
  atualizarUsuarioLogado();
  for (const el of document.querySelectorAll(".screen")) { el.hidden = true; el.classList.remove("active"); }
  qs("nav.main-nav").hidden = true;
  const view = qs("#view-incidente");
  view.hidden = false;
  view.classList.add("active");
  const resumo = qs("#incidente-resumo");
  const acoes = qs("#incidente-acoes");
  const msg = qs("#incidente-msg");
  msg.hidden = true;
  acoes.hidden = true;
  try {
    await api.incidentInfo(token);
    resumo.textContent = "Detectamos um acesso não reconhecido à sua conta. Escolha uma ação para proteger:";
    acoes.hidden = false;
    wireIncidentButtons(token);
  } catch (err) {
    if (err.status === 410) {
      resumo.textContent = "Este link expirou ou já foi usado (tokens valem 15 minutos e uso único). Faça login e acesse Segurança para proteger sua conta.";
    } else {
      resumo.textContent = "Link inválido. Faça login e acesse Segurança para gerenciar seus dispositivos.";
    }
    acoes.hidden = true;
  }
}

let incidentWired = false;
function wireIncidentButtons(token) {
  if (incidentWired) return;
  incidentWired = true;
  const msg = qs("#incidente-msg");
  const done = (texto) => {
    msg.hidden = false;
    msg.textContent = texto;
    for (const b of [qs("#btn-incident-terminate"), qs("#btn-incident-reset"), qs("#btn-incident-block")]) b.disabled = true;
  };
  qs("#btn-incident-terminate").addEventListener("click", async () => {
    try { await api.incidentAction("terminate-sessions", token); done("Todas as sessões e dispositivos foram encerrados. Faça login com sua senha para continuar."); }
    catch (e) { handleIncidentError(e, msg); }
  });
  qs("#btn-incident-reset").addEventListener("click", async () => {
    try { await api.incidentAction("password-reset", token); done("Enviamos as instruções de redefinição de senha para o seu e-mail."); }
    catch (e) { handleIncidentError(e, msg); }
  });
  qs("#btn-incident-block").addEventListener("click", async () => {
    try { await api.incidentAction("block", token, { motivo: "Proteção acionada pelo titular via link de incidente" }); done("Conta bloqueada. Entre em contato com o suporte para reativar."); }
    catch (e) { handleIncidentError(e, msg); }
  });
}

function handleIncidentError(err, msgEl) {
  msgEl.hidden = false;
  if (err.status === 410) msgEl.textContent = "Este link expirou ou já foi usado. Faça login e acesse Segurança.";
  else msgEl.textContent = err.message || "Falha ao executar a ação.";
}

// Sessão expirada (401 em qualquer rota): limpa estado e volta ao login com
// mensagem amigável — nunca deixa o leigo preso numa página "com erro".
window.addEventListener("commander:unauthenticated", () => {
  currentUser = null;
  atualizarUsuarioLogado();
  for (const aba of SUPERADMIN_ABAS) {
    const view = qs("#view-superadmin-" + aba);
    if (view) { view.hidden = true; view.classList.remove("active"); }
  }
  showLoginView();
  showToast("Sua sessão expirou. Faça login novamente.", true);
});

// Conta pausada (402 em qualquer rota): abre a view de assinatura e avisa (spec §10.3).
window.addEventListener("commander:billing-paused", () => {
  if (!currentUser) return;
  showView("billing");
  showToast("Conta Pausada — modo somente leitura. Regularize sua assinatura.", true);
});

// Link de incidente (e-mail) tem prioridade sobre o fluxo de auth: a página
// funciona SEM sessão (token é o autenticador — D14/D28).
const _incidentToken = parseIncidentToken();
if (_incidentToken) {
  showIncidentView(_incidentToken);
} else {
  initAuth().then(ok => {
    if (ok) {
      if (currentUser && currentUser.role === "superadmin") { showSuperadminScreen(); return; }
      showAuthenticatedView();
      refreshAll().catch(error => {
        showToast("Não foi possível conectar à API. Verifique se o backend está em execução. " + error.message, true);
        qs("#tables").innerHTML = '<div class="empty">API indisponível. Tente recarregar a página.</div>';
      });
    } else {
      showLoginView();
    }
  });
}
