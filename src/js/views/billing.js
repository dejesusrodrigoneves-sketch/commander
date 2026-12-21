// View de assinatura/cobrança (spec v2 §10.2/§10.3 + spec pix-avulsa §3.3).
// O front NUNCA fala com o Asaas: tudo via BFF (/api/billing/*).
import { formatBRL } from "../utils/money.js";
import { escapeHTML } from "../utils/dom.js";

const BLOQUEADOS = ["aguardando_pagamento", "inadimplente", "cancelada"];
const LABEL = {
  trial: "Trial",
  ativa: "Ativa",
  aguardando_pagamento: "Aguardando pagamento",
  inadimplente: "Inadimplente",
  isenta: "Isenta",
  cancelada: "Cancelada"
};

export function createBillingView({ api, showToast }) {
  let lastCobrancas = [];
  let pixAtual = null;
  let ultimoFoco = null;

  function renderBanner(status) {
    const el = document.querySelector("#billing-banner");
    if (!el) return;
    if (!status) { el.hidden = true; return; }
    el.hidden = false;
    el.className = "billing-banner";
    if (BLOQUEADOS.includes(status.status)) {
      el.classList.add("blocked");
      el.textContent = "Conta Pausada — modo somente leitura. Regularize sua assinatura para voltar a operar.";
    } else if (status.status === "trial") {
      el.classList.add("trial");
      el.textContent = "Teste grátis: " + (status.diasRestantes ?? "—") + " dia(s) restante(s).";
    } else if (status.status === "isenta") {
      el.classList.add("isenta");
      el.textContent = "Conta isenta — sem cobrança.";
    } else {
      el.hidden = true;
    }
  }

  // Overlay "Cobrança Pix" (spec pix-avulsa §3.3): resumo + ações; slot futuro de
  // QR/copia-e-cola fica oculto até a API Asaas expor os campos (spec §2).
  function openPixOverlay(cob) {
    pixAtual = cob;
    const ov = document.querySelector("#pix-overlay");
    if (!ov) return;
    ultimoFoco = document.activeElement;
    document.querySelector("#pix-summary").innerHTML =
      "<p><strong>Status:</strong> " + escapeHTML(cob.status || "—") + "</p>" +
      "<p><strong>Valor:</strong> " + formatBRL(cob.value) +
      " · <strong>Vencimento:</strong> " + (cob.dueDate ? new Date(cob.dueDate).toLocaleDateString("pt-BR") : "—") + "</p>" +
      "<p><strong>Cobrança:</strong> " + escapeHTML(cob.id) + "</p>";
    document.querySelector("#pix-qr-slot").hidden = true;
    const wallet = document.querySelector("#pix-wallet");
    wallet.hidden = !cob.walletButtonUrl;
    wallet.onclick = () => { globalThis.open(cob.walletButtonUrl, "_blank", "noopener"); };
    document.querySelector("#pix-fallback").hidden = true;
    document.querySelector("#pix-status-line").textContent = "";
    ov.hidden = false;
    document.querySelector("#pix-open-asaas").focus();
  }

  function closePixOverlay() {
    const ov = document.querySelector("#pix-overlay");
    if (ov) ov.hidden = true;
    if (ultimoFoco && ultimoFoco.focus) ultimoFoco.focus();
  }

  function renderPanel(status, cobrancas) {
    const panel = document.querySelector("#billing-panel");
    if (!panel) return;
    lastCobrancas = cobrancas || [];
    const rows = lastCobrancas
      .map((c, i) =>
        '<button type="button" class="billing-cob-row" data-cob-idx="' + i + '"><span>' + escapeHTML(c.description || c.id) + "</span><span>" +
        (c.dueDate ? new Date(c.dueDate).toLocaleDateString("pt-BR") : "—") + " · " + formatBRL(c.value) +
        " · " + escapeHTML(c.status || "") + "</span></button>")
      .join("") || '<p class="muted">Nenhuma cobrança ainda.</p>';
    panel.innerHTML =
      '<div class="billing-card"><h3>Situação: ' + escapeHTML(LABEL[status.status] || status.status) + "</h3>" +
      "<p>Valor mensal: " + formatBRL(status.valorMensal ?? 0) +
      (status.temAssinatura ? " · assinatura ativa" : " · sem assinatura") + "</p>" +
      (status.status === "trial" ? "<p>Trial termina em " + (status.diasRestantes ?? "—") + " dia(s).</p>" : "") +
      '<div class="billing-actions">' +
      '<button class="btn btn-primary" id="billing-pix">Pagar via Pix</button>' +
      '<button class="btn btn-outline" id="billing-cartao">Assinar com cartão</button>' +
      "</div></div>" +
      '<div class="billing-card"><h3>Cobranças</h3>' + rows + "</div>";
    document.querySelector("#billing-pix").onclick = () => assinar("pix");
    document.querySelector("#billing-cartao").onclick = () => assinar("cartao");
    panel.querySelectorAll("[data-cob-idx]").forEach((btn) => {
      btn.onclick = () => openPixOverlay(lastCobrancas[Number(btn.dataset.cobIdx)]);
    });
  }

  async function assinar(metodo) {
    try {
      const res = await api.billingAssinar(metodo);
      if (metodo === "cartao" && res.checkoutUrl) {
        globalThis.location.href = res.checkoutUrl;
        return;
      }
      if (metodo === "pix") {
        // spec pix-avulsa §3.3: overlay em vez de toast com id cru.
        if (res.assinaturaAntigaCancelada) showToast("Assinatura antiga cancelada ao migrar para Pix avulsa.");
        openPixOverlay({
          id: res.paymentId,
          invoiceUrl: res.invoiceUrl,
          walletButtonUrl: res.walletButtonUrl || null,
          dueDate: res.dueDate,
          value: res.value,
          status: "PENDING"
        });
        await render();
        return;
      }
      showToast("Assinatura criada.");
      await render();
    } catch (e) {
      showToast(e.message, true);
    }
  }

  async function render() {
    const panel = document.querySelector("#billing-panel");
    if (!panel) return;
    panel.textContent = "Carregando…";
    try {
      const [status, cobr] = await Promise.all([
        api.billingStatus(),
        api.billingCobrancas().catch(() => ({ cobrancas: [] }))
      ]);
      renderBanner(status);
      renderPanel(status, cobr.cobrancas || []);
    } catch (e) {
      panel.textContent = "Não foi possível carregar a assinatura.";
    }
  }

  // Eventos do overlay (registrados uma vez por instância da view).
  const ovEl = document.querySelector("#pix-overlay");
  document.querySelector("#pix-close")?.addEventListener("click", closePixOverlay);
  ovEl?.addEventListener("click", (e) => { if (e.target.id === "pix-overlay") closePixOverlay(); });
  document.addEventListener("keydown", (e) => {
    const ov = document.querySelector("#pix-overlay");
    if (e.key === "Escape" && ov && !ov.hidden) closePixOverlay();
  });
  document.querySelector("#pix-open-asaas")?.addEventListener("click", () => {
    if (!pixAtual || !pixAtual.invoiceUrl) return;
    const win = globalThis.open(pixAtual.invoiceUrl, "_blank", "noopener");
    if (!win) {
      // Popup bloqueado: fallback âncora clicável (spec pix-avulsa §5).
      const fb = document.querySelector("#pix-fallback");
      fb.href = pixAtual.invoiceUrl;
      fb.hidden = false;
      document.querySelector("#pix-status-line").textContent = "Popup bloqueado — use o link abaixo.";
    }
  });
  document.querySelector("#pix-copy-link")?.addEventListener("click", async () => {
    if (!pixAtual || !pixAtual.invoiceUrl) return;
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) await navigator.clipboard.writeText(pixAtual.invoiceUrl);
      else throw new Error("sem clipboard");
      showToast("Link copiado.");
    } catch {
      showToast("Não foi possível copiar o link.", true);
    }
  });

  return { render, renderBanner };
}
