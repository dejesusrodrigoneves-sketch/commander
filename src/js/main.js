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

const api = createApiClient(API_BASE_URL);
let currentView = "mesas";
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
  currentView = view;
  for (const name of ["mesas", "produtos", "caixa"]) {
    qs("#view-" + name).hidden = name !== view;
    qs("#nav-" + name).classList.toggle("active", name === view);
  }
  if (view === "produtos") { produtos.renderCategories(); produtos.renderProducts(); }
  if (view === "caixa") {
    try { await caixa.refresh(); } catch (error) { showToast(error.message, true); }
  }
}

qs("#btn-go-cash").addEventListener("click", () => showView("caixa"));

for (const view of ["mesas", "produtos", "caixa"]) {
  qs("#nav-" + view).addEventListener("click", () => showView(view));
}

refreshAll().catch(error => {
  showToast("Não foi possível conectar à API. Verifique se o backend está em execução. " + error.message, true);
  qs("#tables").innerHTML = '<div class="empty">API indisponível. Tente recarregar a página.</div>';
});
