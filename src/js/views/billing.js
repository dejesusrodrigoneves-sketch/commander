// View de assinatura/cobrança (spec v2 §10.2/§10.3 + spec pix-avulsa §3.3).
// O front NUNCA fala com o Asaas: tudo via BFF (/api/billing/*).
import { formatBRL } from "../utils/money.js";
import { escapeHTML } from "../utils/dom.js";

// Diagnóstico [pix] (Fase 1): logs para rastrear a origem de falhas do overlay
// sem alterar comportamento. Filtro no console do navegador: "[pix]".
const log = (...args) => { try { console.log("[pix]", ...args); } catch { /* sem console */ } };
const logErr = (...args) => { try { console.error("[pix]", ...args); } catch { /* sem console */ } };
// querySelector com guard: loga quando o elemento some do DOM em vez de estourar mudo.
const $pix = (sel) => {
  const el = document.querySelector(sel);
  if (!el) logErr("elemento ausente no DOM:", sel);
  return el;
};

const BLOQUEADOS = ["aguardando_pagamento", "inadimplente", "cancelada"];
// dueDate do Asaas vem como "YYYY-MM-DD" (meia-noite UTC): parsear como data LOCAL
// evita exibir o dia anterior no fuso do usuário (America/Sao_Paulo).
export function parseLocalDate(d) {
  return typeof d === "string" && /^\d{4}-\d{2}-\d{2}$/.test(d) ? new Date(d + "T00:00:00") : new Date(d);
}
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
  let pixQrPayload = null;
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
    log("openPixOverlay ← chamada com:", cob);
    pixAtual = cob;
    const ov = document.querySelector("#pix-overlay");
    if (!ov) { logErr("openPixOverlay: #pix-overlay NÃO encontrado no DOM — abortando"); return; }
    ultimoFoco = document.activeElement;
    const summary = $pix("#pix-summary");
    if (summary) summary.innerHTML =
      "<p><strong>Status:</strong> " + escapeHTML(cob.status || "—") + "</p>" +
      "<p><strong>Valor:</strong> " + formatBRL(cob.value) +
      " · <strong>Vencimento:</strong> " + (cob.dueDate ? parseLocalDate(cob.dueDate).toLocaleDateString("pt-BR") : "—") + "</p>" +
      "<p><strong>Cobrança:</strong> " + escapeHTML(cob.id) + "</p>";
    const titleEl = $pix("#pix-title");
    if (titleEl) titleEl.textContent = cob.billingType === "PIX" ? "Cobrança Pix" : "Cobrança";
    pixQrPayload = null;
    const qrSlot = $pix("#pix-qr-slot"); if (qrSlot) qrSlot.hidden = true;
    const expira = $pix("#pix-qr-expira");
    if (expira) { expira.hidden = true; expira.textContent = ""; }
    const refreshBtn = $pix("#pix-refresh-qr"); if (refreshBtn) refreshBtn.hidden = true;
    const wallet = $pix("#pix-wallet");
    if (wallet) {
      wallet.hidden = !cob.walletButtonUrl;
      wallet.onclick = () => { globalThis.open(cob.walletButtonUrl, "_blank", "noopener"); };
    }
    const fallback = $pix("#pix-fallback"); if (fallback) fallback.hidden = true;
    const statusLine = $pix("#pix-status-line"); if (statusLine) statusLine.textContent = "";
    ov.hidden = false;
    log("openPixOverlay: overlay ABERTO (ov.hidden =", ov.hidden + ")");
    const openBtn = $pix("#pix-open-asaas"); if (openBtn) openBtn.focus();
    carregarQr(cob.id, cob.billingType, false);
  }

  // spec pix-overlay §4.2: QR inline via BFF com race guard por token (F1) e
  // fail-soft granular (F11): 401 → fluxo global; 400/404 → slot oculto; 502 → aviso.
  async function carregarQr(paymentId, billingType, auto) {
    const token = paymentId;
    if (billingType && billingType !== "PIX") {
      log("carregarQr: billingType não-PIX (" + billingType + ") — slot fica oculto (F8)");
      return;
    }
    log("carregarQr: iniciando para", paymentId, "(auto =" + auto + ")");
    try {
      const qr = await api.billingPixQrCode(paymentId);
      log("carregarQr: resposta recebida — payload?", Boolean(qr && qr.payload), "· encodedImage?", Boolean(qr && qr.encodedImage), "· expirationDate:", qr && qr.expirationDate);
      if (!pixAtual || pixAtual.id !== token) { log("carregarQr: resposta descartada (race A→B, F1)"); return; } // race A→B (F1)
      const ov = document.querySelector("#pix-overlay");
      if (!ov || ov.hidden) { log("carregarQr: overlay já fechado — resposta descartada (F1)"); return; } // resolve após fechar: descarta (F1)
      pixQrPayload = qr.payload || null;
      const img = $pix("#pix-qr-img"); if (img) img.src = qr.encodedImage;
      const emv = $pix("#pix-copia-e-cola"); if (emv) emv.value = qr.payload || "";
      const slot = $pix("#pix-qr-slot"); if (slot) slot.hidden = false;
      const refreshBtn = $pix("#pix-refresh-qr"); if (refreshBtn) refreshBtn.hidden = false;
      const expira = $pix("#pix-qr-expira");
      let expirado = false;
      if (qr.expirationDate) {
        const d = new Date(qr.expirationDate);
        if (!isNaN(d.getTime()) && d.getTime() > Date.now()) {
          expira.textContent = "QR válido até " + d.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });
          expira.hidden = false;
        } else {
          expira.textContent = "QR expirado — atualizando…";
          expira.hidden = false;
          expirado = true;
        }
      } else {
        if (expira) expira.hidden = true;
      }
      if (expirado && !auto) await carregarQr(paymentId, billingType, true); // uma atualização automática (F4)
    } catch (e) {
      logErr("carregarQr: FALHOU —", { status: e && e.status, code: e && e.code, message: e && e.message });
      if (!pixAtual || pixAtual.id !== token) return;
      const ov = document.querySelector("#pix-overlay");
      if (!ov || ov.hidden) return;
      const st = e && e.status;
      if (st === 401) return; // fluxo global de sessão (api.js) — sem toast extra (F11)
      if (st === 400 || st === 404) {
        const slot = $pix("#pix-qr-slot"); if (slot) slot.hidden = true;
        const refreshBtn = $pix("#pix-refresh-qr"); if (refreshBtn) refreshBtn.hidden = true;
        return; // silencioso (F11)
      }
      const statusLine = $pix("#pix-status-line");
      if (statusLine) statusLine.textContent = "Não foi possível carregar o QR agora — use Atualizar ou os botões abaixo.";
    }
  }

  async function atualizarQr() {
    if (!pixAtual || !pixAtual.id) return;
    const btn = document.querySelector("#pix-refresh-qr");
    if (btn) btn.disabled = true;
    try { await carregarQr(pixAtual.id, pixAtual.billingType, false); }
    finally { if (btn) btn.disabled = false; }
  }

  function closePixOverlay() {
    log("closePixOverlay ← chamada");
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
        (c.dueDate ? parseLocalDate(c.dueDate).toLocaleDateString("pt-BR") : "—") + " · " + formatBRL(c.value) +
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
    document.querySelector("#billing-pix").onclick = () => { log("clique em #billing-pix (Pagar via Pix)"); assinar("pix"); };
    document.querySelector("#billing-cartao").onclick = () => { log("clique em #billing-cartao (Assinar com cartão)"); assinar("cartao"); };
    panel.querySelectorAll("[data-cob-idx]").forEach((btn) => {
      btn.onclick = () => { log("clique na cobrança idx", btn.dataset.cobIdx); openPixOverlay(lastCobrancas[Number(btn.dataset.cobIdx)]); };
    });
  }

  async function assinar(metodo) {
    log("assinar: método =", metodo);
    // Feedback imediato (latência real do backend é de segundos): desabilita os
    // botões e troca o rótulo até a resposta chegar — a espera vira visível.
    const btnPix = document.querySelector("#billing-pix");
    const btnCartao = document.querySelector("#billing-cartao");
    const labelPix = btnPix ? btnPix.textContent : "";
    if (btnPix) { btnPix.disabled = true; btnPix.textContent = "Gerando cobrança…"; }
    if (btnCartao) btnCartao.disabled = true;
    try {
      const res = await api.billingAssinar(metodo);
      log("assinar: resposta da API —", res);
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
          status: "PENDING",
          billingType: "PIX"
        });
        await render();
        return;
      }
      showToast("Assinatura criada.");
      await render();
    } catch (e) {
      logErr("assinar: FALHOU —", { status: e && e.status, code: e && e.code, message: e && e.message });
      showToast(e.message, true);
    } finally {
      if (btnPix) { btnPix.disabled = false; btnPix.textContent = labelPix; }
      if (btnCartao) btnCartao.disabled = false;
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
      logErr("render: falha ao carregar billing —", { status: e && e.status, code: e && e.code, message: e && e.message });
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
  document.querySelector("#pix-copy-emv")?.addEventListener("click", async () => {
    if (!pixQrPayload) return;
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) await navigator.clipboard.writeText(pixQrPayload);
      else throw new Error("sem clipboard");
      showToast("Copia-e-cola copiado.");
    } catch {
      showToast("Não foi possível copiar o código.", true);
    }
  });
  document.querySelector("#pix-refresh-qr")?.addEventListener("click", () => { log("clique em #pix-refresh-qr"); atualizarQr(); });
  log("listeners do overlay Pix registrados (#pix-close, backdrop, Esc, #pix-open-asaas, #pix-copy-emv, #pix-refresh-qr, #pix-copy-link)");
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
