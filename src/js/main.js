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
import { applyViewVisibility, applySuperadminVisibility, SUPERADMIN_ABAS } from "./navigation.js";
import { createSuperadminView } from "./views/superadmin.js";
import { createBillingView } from "./views/billing.js";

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
  document.querySelector("#nav-mesas").hidden = true;
  document.querySelector("#nav-produtos").hidden = true;
  document.querySelector("#nav-caixa").hidden = true;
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
}

qs("#btn-go-cash").addEventListener("click", () => showView("caixa"));

qs("#btn-logout").addEventListener("click", async () => {
  await logout();
  currentUser = null;
  document.querySelector("#view-mesas").hidden = true;
  document.querySelector("#view-produtos").hidden = true;
  document.querySelector("#view-caixa").hidden = true;
  document.querySelector("#view-billing").hidden = true;
  document.querySelector("#view-login").hidden = false;
  document.querySelector("#view-login").classList.add("active");
  document.querySelector("nav.main-nav").hidden = true;
});

qs("#login-form").addEventListener("submit", async event => {
  event.preventDefault();
  const email = document.querySelector("#login-email").value;
  const password = document.querySelector("#login-password").value;
  const errorEl = document.querySelector("#login-error");
  errorEl.hidden = true;
  try {
    await withLoading("login", async () => {
      await auth.login(email, password);
      currentUser = (await me()).user ?? null;
      atualizarUsuarioLogado();
      if (currentUser.role === "superadmin") { showSuperadminScreen(); return; }
      showAuthenticatedView();
      await refreshAll();
    });
  } catch (err) {
    errorEl.hidden = false;
    errorEl.textContent = err.message || "Falha ao fazer login";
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

for (const view of ["mesas", "produtos", "caixa", "billing"]) {
  qs("#nav-" + view).addEventListener("click", () => showView(view));
}
for (const aba of SUPERADMIN_ABAS) {
  qs("#nav-superadmin-" + aba).addEventListener("click", () => showSuperadminScreen(aba));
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
