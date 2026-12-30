// Task 10: view Segurança (2FA setup/confirm/disable/regen + devices + histórico) — jsdom.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { JSDOM } from "jsdom";
import { createSegurancaView } from "../js/views/seguranca.js";

const HTML = fs.readFileSync("index.html", "utf8");
const flush = (ms = 30) => new Promise((r) => setTimeout(r, ms));

const DEVICE = { id: "d-1", nome: "Chrome do Bar", sistema: "windows", navegador: "chrome", modelo: null, ip_ultimo: "10.0.0.5", cidade: "Recife", estado: "PE", pais: "Brazil", criado_em: "2026-12-28T10:00:00Z", ultimo_acesso: "2026-12-29T09:00:00Z", expira_em: "2026-12-30T09:00:00Z", revogado_em: null, status: "ativo" };
const EVENT = { id: "e-1", usuario_id: "u-1", empresa_id: "e-1", ip: "10.0.0.5", cidade: "Recife", estado: "PE", pais: "Brazil", sistema: "windows", navegador: "chrome", modelo: null, dispositivo: "desktop", resultado: "sucesso", dispositivo_confiavel: false, novo_dispositivo: true, requer_totp: false, created_at: "2026-12-29T09:00:00Z" };

function setup(overrides = {}, apiOverrides = {}) {
  const dom = new JSDOM(HTML, { url: "http://localhost/" });
  globalThis.window = dom.window;
  globalThis.document = dom.window.document;
  const toasts = [];
  const calls = [];
  const state = {
    status: { mfaEnabled: false },
    devices: { devices: [DEVICE] },
    events: { events: [EVENT] },
    setupRes: { secret: "JBSWY3DPEHPK3PXP", otpauthUrl: "otpauth://totp/Commander:v@x.com?secret=X", qrDataUri: "data:image/png;base64,AAAA" },
    confirmRes: { mfaEnabled: true, recoveryCodes: ["AAAAA-BBBBB", "CCCCC-DDDDD"] },
    ...overrides,
  };
  const api = {
    securityStatus: async () => { calls.push("status"); return state.status; },
    securityDevices: async () => { calls.push("devices"); return state.devices; },
    accessEvents: async () => { calls.push("events"); return state.events; },
    mfaSetup: async () => { calls.push("setup"); return state.setupRes; },
    mfaSetupConfirm: async (code) => { calls.push("confirm:" + code); return state.confirmRes; },
    mfaDisable: async () => { calls.push("disable"); return { message: "MFA desabilitado" }; },
    mfaRecoveryRegenerate: async () => { calls.push("regen"); return { recoveryCodes: ["NOVO-NOV00"] }; },
    renameDevice: async (id, nome) => { calls.push("rename:" + id + ":" + nome); return { message: "ok" }; },
    revokeDevice: async (id) => { calls.push("revoke:" + id); return { message: "ok" }; },
    revokeAllDevices: async () => { calls.push("revoke-all"); return { message: "ok" }; },
  };
  Object.assign(api, apiOverrides);
  const view = createSegurancaView({ api, showToast: (m, isError) => toasts.push({ m, isError: !!isError }) });
  return { dom, view, toasts, calls, state };
}

test("render: 2FA desativado + devices + histórico", async () => {
  const { dom, view } = setup();
  await view.render();
  await flush();
  const doc = dom.window.document;
  assert.match(doc.querySelector("#seg-2fa-status").textContent, /DESATIVADO/);
  assert.equal(doc.querySelector("#btn-seg-2fa-enable").hidden, false);
  assert.equal(doc.querySelector("#btn-seg-2fa-disable").hidden, true);
  const devHtml = doc.querySelector("#seg-devices").innerHTML;
  assert.match(devHtml, /Chrome do Bar/);
  assert.match(devHtml, /10\.0\.0\.5/);
  assert.match(doc.querySelector("#seg-access-events").innerHTML, /Recife/);
  dom.window.close();
});

test("render: 2FA ativo ⇒ disable + regen visíveis", async () => {
  const { dom, view } = setup({ status: { mfaEnabled: true } });
  await view.render();
  await flush();
  const doc = dom.window.document;
  assert.match(doc.querySelector("#seg-2fa-status").textContent, /ATIVO/);
  assert.equal(doc.querySelector("#btn-seg-2fa-disable").hidden, false);
  assert.equal(doc.querySelector("#btn-seg-recovery-regen").hidden, false);
  dom.window.close();
});

test("fluxo enable: setup ⇒ QR + segredo manual ⇒ confirm ⇒ recovery codes", async () => {
  const { dom, view, toasts, calls } = setup();
  await view.render();
  await flush();
  const doc = dom.window.document;
  doc.querySelector("#btn-seg-2fa-enable").click();
  await flush();
  assert.equal(doc.querySelector("#seg-2fa-setup").hidden, false, "setup visível");
  assert.equal(doc.querySelector("#seg-2fa-qr").hidden, false, "QR visível");
  assert.match(doc.querySelector("#seg-2fa-qr").src, /^data:image/);
  assert.equal(doc.querySelector("#seg-2fa-manual-wrap").hidden, true, "entrada manual oculta quando há QR");
  doc.querySelector("#seg-2fa-confirm").value = "123456";
  doc.querySelector("#btn-seg-2fa-confirm").click();
  await flush();
  assert.ok(calls.includes("confirm:123456"), "confirm chamado com o código");
  assert.equal(doc.querySelector("#seg-2fa-setup").hidden, true, "setup fechado");
  assert.equal(doc.querySelector("#seg-recovery").hidden, false, "recovery visível");
  assert.match(doc.querySelector("#seg-recovery-codes").textContent, /AAAAA-BBBBB/);
  assert.ok(toasts.some((t) => /2FA ativado/i.test(t.m)), "toast de sucesso");
  dom.window.close();
});

test("fluxo enable SEM qrDataUri ⇒ entrada manual do segredo", async () => {
  const { dom, view } = setup({ setupRes: { secret: "JBSWY3DPEHPK3PXP", otpauthUrl: "otpauth://...", qrDataUri: null } });
  await view.render();
  await flush();
  const doc = dom.window.document;
  doc.querySelector("#btn-seg-2fa-enable").click();
  await flush();
  assert.equal(doc.querySelector("#seg-2fa-qr").hidden, true, "sem QR");
  assert.equal(doc.querySelector("#seg-2fa-manual-wrap").hidden, false, "entrada manual visível");
  assert.equal(doc.querySelector("#seg-2fa-secret").textContent, "JBSWY3DPEHPK3PXP");
  dom.window.close();
});

test("confirm com código inválido ⇒ toast 'Código inválido', setup permanece", async () => {
  const err = new Error("Código inválido");
  err.code = "invalid_mfa";
  err.status = 401;
  const { dom, view, toasts } = setup({}, { mfaSetupConfirm: async () => { throw err; } });
  const doc = dom.window.document;
  await view.render();
  await flush();
  doc.querySelector("#btn-seg-2fa-enable").click();
  await flush();
  doc.querySelector("#seg-2fa-confirm").value = "000000";
  doc.querySelector("#btn-seg-2fa-confirm").click();
  await flush();
  assert.ok(toasts.some((t) => /Código inválido/i.test(t.m)), "toast de código inválido");
  assert.equal(doc.querySelector("#seg-2fa-setup").hidden, false, "setup permanece para nova tentativa");
  dom.window.close();
});

test("disable 403 mfa_disable_forbidden ⇒ toast de role obrigatória", async () => {
  const err = new Error("MFA obrigatório para sua role");
  err.code = "mfa_disable_forbidden";
  err.status = 403;
  const { dom, view, toasts } = setup({ status: { mfaEnabled: true } }, { mfaDisable: async () => { throw err; } });
  const doc = dom.window.document;
  await view.render();
  await flush();
  doc.querySelector("#btn-seg-2fa-disable").click();
  await flush();
  assert.ok(toasts.some((t) => /obrigatório/i.test(t.m)), "toast explica a role obrigatória");
  dom.window.close();
});

test("devices: revogar um + revogar todos + rename inline", async () => {
  const { dom, view, calls, state } = setup();
  await view.render();
  await flush();
  const doc = dom.window.document;
  // revoke um
  doc.querySelector("#seg-devices .btn-revoke").click();
  await flush();
  assert.ok(calls.includes("revoke:d-1"), "revokeDevice(d-1)");
  // rename inline: click Renomear ⇒ input ⇒ Enter
  doc.querySelector("#seg-devices .btn-rename").click();
  await flush();
  const input = doc.querySelector("#seg-devices .seg-device input");
  assert.ok(input, "input de rename aparece");
  input.value = "Tablet do Salão";
  input.dispatchEvent(new dom.window.KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
  await flush();
  assert.ok(calls.includes("rename:d-1:Tablet do Salão"), "renameDevice com nome novo");
  // revoke all
  doc.querySelector("#btn-seg-revoke-all").click();
  await flush();
  assert.ok(calls.includes("revoke-all"));
  dom.window.close();
});

test("devices vazios + eventos vazios ⇒ mensagens vacío", async () => {
  const { dom, view } = setup({ devices: { devices: [] }, events: { events: [] } });
  await view.render();
  await flush();
  const doc = dom.window.document;
  assert.match(doc.querySelector("#seg-devices").textContent, /Nenhum dispositivo/);
  assert.match(doc.querySelector("#seg-access-events").textContent, /Sem acessos/);
  dom.window.close();
});

test("XSS: nome de device escapado no DOM", async () => {
  const { dom, view } = setup({ devices: { devices: [{ ...DEVICE, nome: "<img src=x onerror=alert(1)>" }] } });
  await view.render();
  await flush();
  const doc = dom.window.document;
  assert.equal(doc.querySelector("#seg-devices img"), null, "nenhum img injetado");
  assert.match(doc.querySelector("#seg-devices").textContent, /<img src=x/);
  dom.window.close();
});
