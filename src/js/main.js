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
import { applyViewVisibility } from "./navigation.js";

const api = createApiClient(API_BASE_URL);
let currentView = "mesas";
let currentUser = null;

async function initAuth() {
  console.log("[main] initAuth() iniciado");
  try {
    const data = await me();
    currentUser = data.user;
    console.log("[main] usuário autenticado:", currentUser.email, "role:", currentUser.role, "empresaId:", currentUser.empresaId);
    return true;
  } catch (e) {
    console.log("[main] initAuth falhou (usuário não autenticado):", e.message);
    currentUser = null;
    showLoginView();
    return false;
  }
}

function showLoginView() {
  // Nada autenticado visível: remove active das views protegidas (defesa contra flash)
  document.querySelector("#view-mesas").hidden = true;
  document.querySelector("#view-produtos").hidden = true;
  document.querySelector("#view-caixa").hidden = true;
  document.querySelector("#view-mesas").classList.remove("active");
  document.querySelector("#view-produtos").classList.remove("active");
  document.querySelector("#view-caixa").classList.remove("active");
  document.querySelector("#view-login").hidden = false;
  document.querySelector("#view-login").classList.add("active");
  document.querySelector("nav.main-nav").hidden = true;
  console.log("[main] tela de login exibida");
}

function requireAuth() {
  if (!currentUser) {
    document.querySelector("#view-mesas").hidden = true;
    document.querySelector("#view-produtos").hidden = true;
    document.querySelector("#view-caixa").hidden = true;
    document.querySelector("#view-login").hidden = false;
    document.querySelector("#view-login").classList.add("active");
    document.querySelector("nav.main-nav").hidden = true;
    return false;
  }
  return true;
}

function showAuthenticatedView() {
  document.querySelector("#view-login").hidden = true;
  document.querySelector("#view-register-company").hidden = true;
  document.querySelector("nav.main-nav").hidden = false;
  if (!currentView || document.querySelector("#view-" + currentView).hidden) {
    currentView = "mesas";
  }
  applyViewVisibility(document, currentView);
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
}

qs("#btn-go-cash").addEventListener("click", () => showView("caixa"));

qs("#btn-logout").addEventListener("click", async () => {
  console.log("[main] clicou em logout");
  await logout();
  currentUser = null;
  document.querySelector("#view-mesas").hidden = true;
  document.querySelector("#view-produtos").hidden = true;
  document.querySelector("#view-caixa").hidden = true;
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
    console.log("[main] tentativa de login:", email);
    await withLoading("login", async () => {
      await auth.login(email, password);
      currentUser = await me();
      showAuthenticatedView();
      await refreshAll();
    });
  } catch (err) {
    errorEl.hidden = false;
    errorEl.textContent = err.message || "Falha ao fazer login";
  }
});

qs("#btn-register-company").addEventListener("click", () => {
  document.querySelector("#view-login").hidden = true;
  document.querySelector("#view-register-company").hidden = false;
  document.querySelector("#view-register-company").classList.add("active");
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
  try {
    await withLoading("createCompany", async () => {
      await auth.createCompany({ name, email, password, nome: name });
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

for (const view of ["mesas", "produtos", "caixa"]) {
  qs("#nav-" + view).addEventListener("click", () => showView(view));
}

initAuth().then(ok => {
  if (ok) {
    showAuthenticatedView();
    refreshAll().catch(error => {
      showToast("Não foi possível conectar à API. Verifique se o backend está em execução. " + error.message, true);
      qs("#tables").innerHTML = '<div class="empty">API indisponível. Tente recarregar a página.</div>';
    });
  } else {
    console.log("[main] usuário não autenticado, mostrando login");
    showLoginView();
  }
});
