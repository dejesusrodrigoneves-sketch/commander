import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { JSDOM } from "jsdom";
import { createBillingView } from "../js/views/billing.js";

function setup(status, cobrancas = []) {
  const dom = new JSDOM(fs.readFileSync("index.html", "utf8"), { url: "http://localhost/" });
  globalThis.window = dom.window;
  globalThis.document = dom.window.document;
  const calls = { assinar: [] };
  const api = {
    billingStatus: async () => status,
    billingCobrancas: async () => ({ cobrancas }),
    billingPixQrCode: async () => ({ success: true, encodedImage: "data:image/png;base64,AA", payload: "0002", expirationDate: null }),
    billingAssinar: async (metodo) => {
      calls.assinar.push(metodo);
      return metodo === "pix"
        ? { paymentId: "pay_1", invoiceUrl: "http://inv", walletButtonUrl: null, dueDate: "2027-01-05", value: 99 }
        : { checkoutId: "k1", checkoutUrl: "http://checkout" };
    }
  };
  const toasts = [];
  const view = createBillingView({ api, showToast: (m) => toasts.push(m) });
  return { dom, view, calls, toasts };
}

test("renderiza situação + banner de trial com dias restantes", async () => {
  const { dom, view } = setup({ status: "trial", diasRestantes: 9, valorMensal: 99, temAssinatura: false });
  await view.render();
  const panel = dom.window.document.querySelector("#billing-panel");
  assert.match(panel.textContent, /Trial/);
  assert.match(panel.textContent, /99/);
  const banner = dom.window.document.querySelector("#billing-banner");
  assert.equal(banner.hidden, false);
  assert.match(banner.textContent, /9 dia/);
});

test("estado bloqueado => banner Conta Pausada (blocked)", async () => {
  const { dom, view } = setup({ status: "inadimplente", valorMensal: 99 });
  await view.render();
  const banner = dom.window.document.querySelector("#billing-banner");
  assert.equal(banner.hidden, false);
  assert.match(banner.textContent, /Conta Pausada/);
  assert.ok(banner.className.includes("blocked"));
});

test("botão Pix chama billingAssinar('pix') e lista cobranças", async () => {
  const { dom, view, calls, toasts } = setup(
    { status: "aguardando_pagamento", valorMensal: 99 },
    [{ id: "c1", description: "Mensal janeiro", value: 99, dueDate: "2027-01-05", status: "PENDING" }]
  );
  await view.render();
  const panel = dom.window.document.querySelector("#billing-panel");
  assert.match(panel.textContent, /Mensal janeiro/);
  dom.window.document.querySelector("#billing-pix").click();
  await new Promise((r) => setTimeout(r, 0));
  assert.deepEqual(calls.assinar, ["pix"]);
  // spec pix-avulsa §3.3: overlay em vez de toast com id cru.
  const ov = dom.window.document.querySelector("#pix-overlay");
  assert.equal(ov.hidden, false);
  assert.match(ov.querySelector("#pix-summary").textContent, /PENDING/);
  assert.equal(toasts.some((t) => /pay_1/.test(t)), false, "sem toast de id cru");
});

test("botão cartão chama billingAssinar('cartao') (checkout)", async () => {
  const { dom, view, calls } = setup({ status: "aguardando_pagamento", valorMensal: 99 });
  await view.render();
  dom.window.document.querySelector("#billing-cartao").click();
  await new Promise((r) => setTimeout(r, 0));
  assert.deepEqual(calls.assinar, ["cartao"]);
});
