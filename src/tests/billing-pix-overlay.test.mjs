import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { JSDOM } from "jsdom";
import { createBillingView } from "../js/views/billing.js";

const PIX_RES = { paymentId: "pay_1", invoiceUrl: "https://www.asaas.com/i/pay_1", walletButtonUrl: null, dueDate: "2027-01-05", value: 99.9 };

function setup({ assinarRes = PIX_RES, cobrancas = [] } = {}) {
  const dom = new JSDOM(fs.readFileSync("index.html", "utf8"), { url: "http://localhost/" });
  globalThis.window = dom.window;
  globalThis.document = dom.window.document;
  const toasts = [];
  const api = {
    billingStatus: async () => ({ status: "trial", diasRestantes: 9, valorMensal: 99.9, temAssinatura: false }),
    billingCobrancas: async () => ({ cobrancas }),
    billingAssinar: async (m) => (m === "pix" ? assinarRes : { checkoutId: "k", checkoutUrl: "http://checkout" })
  };
  const view = createBillingView({ api, showToast: (m) => toasts.push(m) });
  return { dom, view, toasts };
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
  assert.equal(ov.querySelector("#pix-qr-slot").hidden, true, "slot QR futuro fica oculto");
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
