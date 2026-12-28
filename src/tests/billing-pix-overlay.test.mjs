import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { JSDOM } from "jsdom";
import { createBillingView } from "../js/views/billing.js";

const PIX_RES = { paymentId: "pay_1", invoiceUrl: "https://www.asaas.com/i/pay_1", walletButtonUrl: null, dueDate: "2027-01-05", value: 99.9 };

const QR_DEFAULT = { success: true, encodedImage: "data:image/png;base64,AA", payload: "0002", expirationDate: null };
function setup({ assinarRes = PIX_RES, cobrancas = [], qr = QR_DEFAULT, qrImpl = null, assinarDelay = 0 } = {}) {
  const dom = new JSDOM(fs.readFileSync("index.html", "utf8"), { url: "http://localhost/" });
  globalThis.window = dom.window;
  globalThis.document = dom.window.document;
  const toasts = [];
  const qrCalls = [];
  const api = {
    billingStatus: async () => ({ status: "trial", diasRestantes: 9, valorMensal: 99.9, temAssinatura: false }),
    billingCobrancas: async () => ({ cobrancas }),
    billingAssinar: async (m) => { if (assinarDelay) await new Promise((r) => setTimeout(r, assinarDelay)); return m === "pix" ? assinarRes : { checkoutId: "k", checkoutUrl: "http://checkout" }; },
    billingPixQrCode: async (id) => { qrCalls.push(id); return qrImpl ? qrImpl(id) : qr; }
  };
  const view = createBillingView({ api, showToast: (m) => toasts.push(m) });
  return { dom, view, toasts, qrCalls };
}
const flush = () => new Promise((r) => setTimeout(r, 0));

test("clicar Pagar via Pix abre overlay com resumo e ações", async () => {
  const { dom, view } = setup();
  await view.render();
  dom.window.document.querySelector("#billing-pix").click();
  await flush();
  const ov = dom.window.document.querySelector("#pix-overlay");
  assert.equal(ov.hidden, false);
  assert.equal(ov.querySelector("section").getAttribute("role"), "dialog");
  assert.equal(ov.querySelector("section").getAttribute("aria-modal"), "true");
  assert.match(ov.querySelector("#pix-summary").textContent, /PENDING/);
  assert.ok(ov.querySelector("#pix-open-asaas"));
  assert.ok(ov.querySelector("#pix-copy-link"));
  // spec v2 (pix-overlay): o QR inline é preenchido por padrão — o slot fica visível.
  assert.equal(ov.querySelector("#pix-qr-slot").hidden, false, "slot QR preenchido por padrão (spec v2)");
});

test("abrir QR no Asaas usa window.open(invoiceUrl)", async () => {
  const { dom, view } = setup();
  let opened = null;
  globalThis.open = (url) => { opened = url; return { fake: true }; };
  await view.render();
  dom.window.document.querySelector("#billing-pix").click();
  await flush();
  dom.window.document.querySelector("#pix-open-asaas").click();
  assert.equal(opened, PIX_RES.invoiceUrl);
});

test("popup bloqueado mostra fallback âncora + aviso", async () => {
  const { dom, view } = setup();
  globalThis.open = () => null;
  await view.render();
  dom.window.document.querySelector("#billing-pix").click();
  await flush();
  dom.window.document.querySelector("#pix-open-asaas").click();
  const fb = dom.window.document.querySelector("#pix-fallback");
  assert.equal(fb.hidden, false);
  assert.equal(fb.href.includes("pay_1"), true);
  assert.match(dom.window.document.querySelector("#pix-status-line").textContent, /Popup bloqueado/);
});

test("copiar link usa clipboard e mostra toast", async () => {
  const { dom, view, toasts } = setup();
  let copied = null;
  Object.defineProperty(globalThis, "navigator", { value: { clipboard: { writeText: async (t) => { copied = t; } } }, configurable: true });
  await view.render();
  dom.window.document.querySelector("#billing-pix").click();
  await flush();
  dom.window.document.querySelector("#pix-copy-link").click();
  await flush();
  assert.equal(copied, PIX_RES.invoiceUrl);
  assert.ok(toasts.some((t) => /copiado/i.test(t)));
});

test("Esc fecha o overlay e devolve foco", async () => {
  const { dom, view } = setup();
  await view.render();
  dom.window.document.querySelector("#billing-pix").click();
  await flush();
  dom.window.document.dispatchEvent(new dom.window.KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
  assert.equal(dom.window.document.querySelector("#pix-overlay").hidden, true);
});

test("linha de cobrança PIX abre o overlay com aquela cobrança", async () => {
  const { dom, view } = setup({ cobrancas: [{ id: "pay_row", description: "Mensal", value: 99.9, dueDate: "2027-01-05", status: "PENDING", invoiceUrl: "https://x/row" }] });
  await view.render();
  const row = dom.window.document.querySelector("[data-cob-idx=\"0\"]");
  assert.ok(row, "linha é botão");
  row.click();
  await flush();
  const ov = dom.window.document.querySelector("#pix-overlay");
  assert.equal(ov.hidden, false);
  assert.match(ov.querySelector("#pix-summary").textContent, /pay_row/);
});

test("não mostra toast com id cru da cobrança", async () => {
  const { dom, view, toasts } = setup();
  await view.render();
  dom.window.document.querySelector("#billing-pix").click();
  await flush();
  assert.equal(toasts.some((t) => /pay_1/.test(t)), false);
});

test("flag assinaturaAntigaCancelada mostra toast informativo", async () => {
  const { dom, view, toasts } = setup({ assinarRes: { ...PIX_RES, assinaturaAntigaCancelada: true } });
  await view.render();
  dom.window.document.querySelector("#billing-pix").click();
  await flush();
  assert.ok(toasts.some((t) => /Assinatura antiga cancelada/.test(t)));
});

test("sem flag não mostra toast de migração", async () => {
  const { dom, view, toasts } = setup();
  await view.render();
  dom.window.document.querySelector("#billing-pix").click();
  await flush();
  assert.equal(toasts.some((t) => /Assinatura antiga cancelada/.test(t)), false);
});

test("markup: #pix-qr-expira e #pix-refresh-qr existem; #pix-note sem 'limitação' (F4)", () => {
  const dom = new JSDOM(fs.readFileSync("index.html", "utf8"), { url: "http://localhost/" });
  const doc = dom.window.document;
  assert.ok(doc.querySelector("#pix-qr-expira"), "#pix-qr-expira ausente");
  assert.ok(doc.querySelector("#pix-refresh-qr"), "#pix-refresh-qr ausente");
  const note = doc.querySelector(".pix-note");
  assert.ok(note, ".pix-note ausente");
  assert.equal(/limita/i.test(note.textContent), false, "nota ainda afirma limitação da API (fica falsa)");
});

test("slot populado com QR e copia-e-cola; refresh re-dispara", async () => {
  const { dom, view, qrCalls } = setup();
  await view.render();
  dom.window.document.querySelector("#billing-pix").click();
  await flush();
  assert.equal(dom.window.document.querySelector("#pix-qr-slot").hidden, false);
  assert.equal(dom.window.document.querySelector("#pix-qr-img").src.includes("data:image/png;base64,AA"), true);
  assert.equal(dom.window.document.querySelector("#pix-copia-e-cola").value, "0002");
  assert.equal(dom.window.document.querySelector("#pix-refresh-qr").hidden, false);
  assert.equal(qrCalls.length, 1);
  dom.window.document.querySelector("#pix-refresh-qr").click();
  await flush();
  assert.equal(qrCalls.length, 2);
});

test("copiar copia-e-cola usa o estado (payload), não o textarea", async () => {
  const { dom, view, toasts } = setup();
  let copied = null;
  Object.defineProperty(globalThis, "navigator", { value: { clipboard: { writeText: async (t) => { copied = t; } } }, configurable: true });
  await view.render();
  dom.window.document.querySelector("#billing-pix").click();
  await flush();
  dom.window.document.querySelector("#pix-copia-e-cola").value = "TENTATIVA-DE-EDICAO";
  dom.window.document.querySelector("#pix-copy-emv").click();
  await flush();
  assert.equal(copied, "0002");
  assert.ok(toasts.some((t) => /copiado/i.test(t)));
});

test("race A→B: só o QR da última cobrança aberta popula o slot", async () => {
  const deferreds = [];
  const { dom, view } = setup({
    cobrancas: [
      { id: "pay_A", billingType: "PIX", description: "A", value: 1, dueDate: "2027-01-05", status: "PENDING", invoiceUrl: "u" },
      { id: "pay_B", billingType: "PIX", description: "B", value: 2, dueDate: "2027-01-05", status: "PENDING", invoiceUrl: "u" }
    ],
    qrImpl: (id) => new Promise((res) => deferreds.push({ id, res }))
  });
  await view.render();
  const rows = dom.window.document.querySelectorAll("[data-cob-idx]");
  rows[0].click();
  rows[1].click();
  await flush();
  assert.equal(deferreds.length, 2);
  deferreds[1].res({ success: true, encodedImage: "data:B", payload: "PAYLOAD_B", expirationDate: null });
  await flush();
  deferreds[0].res({ success: true, encodedImage: "data:A", payload: "PAYLOAD_A", expirationDate: null });
  await flush();
  assert.equal(dom.window.document.querySelector("#pix-copia-e-cola").value, "PAYLOAD_B");
});

test("fetch que resolve após fechar o overlay é descartado", async () => {
  const deferreds = [];
  const { dom, view } = setup({ qrImpl: (id) => new Promise((res) => deferreds.push({ id, res })) });
  await view.render();
  dom.window.document.querySelector("#billing-pix").click();
  await flush();
  dom.window.document.dispatchEvent(new dom.window.KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
  assert.equal(dom.window.document.querySelector("#pix-overlay").hidden, true);
  deferreds[0].res({ success: true, encodedImage: "data:X", payload: "PX", expirationDate: null });
  await flush();
  assert.equal(dom.window.document.querySelector("#pix-qr-slot").hidden, true);
});

test("fail-soft 401: sem aviso nem toast extra; slot oculto", async () => {
  const { dom, view, toasts } = setup({ qrImpl: async () => { const e = new Error("sessão"); e.status = 401; e.code = "unauthenticated"; throw e; } });
  await view.render();
  dom.window.document.querySelector("#billing-pix").click();
  await flush();
  assert.equal(dom.window.document.querySelector("#pix-status-line").textContent, "");
  assert.equal(dom.window.document.querySelector("#pix-qr-slot").hidden, true);
  assert.equal(toasts.some((t) => /QR/i.test(t)), false);
});

test("fail-soft 404: slot oculto silencioso", async () => {
  const { dom, view } = setup({ qrImpl: async () => { const e = new Error("nf"); e.status = 404; throw e; } });
  await view.render();
  dom.window.document.querySelector("#billing-pix").click();
  await flush();
  assert.equal(dom.window.document.querySelector("#pix-qr-slot").hidden, true);
  assert.equal(dom.window.document.querySelector("#pix-status-line").textContent, "");
});

test("fail-soft 502: aviso visível em #pix-status-line", async () => {
  const { dom, view } = setup({ qrImpl: async () => { const e = new Error("down"); e.status = 502; throw e; } });
  await view.render();
  dom.window.document.querySelector("#billing-pix").click();
  await flush();
  assert.match(dom.window.document.querySelector("#pix-status-line").textContent, /Não foi possível carregar o QR/);
});

test("linha não-PIX: sem chamada de QR e título genérico", async () => {
  const { dom, view, qrCalls } = setup({ cobrancas: [{ id: "pay_b", billingType: "BOLETO", description: "Boleto", value: 9, dueDate: "2027-01-05", status: "PENDING", invoiceUrl: "u" }] });
  await view.render();
  dom.window.document.querySelectorAll("[data-cob-idx]")[0].click();
  await flush();
  assert.equal(qrCalls.length, 0);
  assert.equal(dom.window.document.querySelector("#pix-title").textContent, "Cobrança");
  assert.equal(dom.window.document.querySelector("#pix-qr-slot").hidden, true);
});

test("linha PIX: título Cobrança Pix e QR chamado", async () => {
  const { dom, view, qrCalls } = setup({ cobrancas: [{ id: "pay_p", billingType: "PIX", description: "Pix", value: 9, dueDate: "2027-01-05", status: "PENDING", invoiceUrl: "u" }] });
  await view.render();
  dom.window.document.querySelectorAll("[data-cob-idx]")[0].click();
  await flush();
  assert.equal(qrCalls.length, 1);
  assert.equal(dom.window.document.querySelector("#pix-title").textContent, "Cobrança Pix");
  assert.equal(dom.window.document.querySelector("#pix-qr-slot").hidden, false);
});

test("feedback imediato: botões desabilitam durante o request e restauram depois", async () => {
  const { dom, view } = setup({ assinarDelay: 80 });
  await view.render();
  const btn = dom.window.document.querySelector("#billing-pix");
  btn.click();
  await new Promise((r) => setTimeout(r, 20));
  assert.equal(btn.disabled, true, "botão deve desabilitar imediatamente");
  assert.match(btn.textContent, /Gerando cobrança/);
  await new Promise((r) => setTimeout(r, 200));
  assert.equal(btn.disabled, false, "botão restaura após resposta");
  assert.equal(dom.window.document.querySelector("#pix-overlay").hidden, false);
});

test("dueDate date-only exibe o dia correto (sem shift UTC)", async () => {
  const { dom, view } = setup({ cobrancas: [{ id: "pay_tz", billingType: "PIX", description: "Mensal", value: 99, dueDate: "2026-12-26", status: "PENDING", invoiceUrl: "u" }] });
  await view.render();
  const row = dom.window.document.querySelector('[data-cob-idx="0"]');
  assert.match(row.textContent, /26\/12\/2026/);
});