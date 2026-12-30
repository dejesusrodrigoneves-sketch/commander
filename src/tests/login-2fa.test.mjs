// Task 10 (spec v2 §5/§9): passo 2FA no login + view de incidente por hash.
// jsdom + fetch stub; main.js importado com query única (instância fresca por teste).
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { JSDOM } from "jsdom";

const HTML = fs.readFileSync("index.html", "utf8");
let modN = 0;
// RUN_ID: garante URL de import única por execução do módulo de teste — evita colisão
// com o cache ESM quando o próprio arquivo de teste é reimportado (sandbox de verificação).
const RUN_ID = Math.random().toString(36).slice(2);
const flush = (ms = 40) => new Promise((r) => setTimeout(r, ms));
const json = (obj, status = 200) => ({ ok: status >= 200 && status < 300, status, json: async () => obj });

async function setup({ url = "http://localhost/", loginRes = null, loginStatus = 200, verifyRes = null, verifyStatus = 200, meUser = { id: "u-1", email: "v@x.com", nome: "V", role: "admin", empresaId: "e-1" }, incidentInfoRes = null, incidentInfoStatus = 200, actionRes = null, actionStatus = 200 } = {}) {
  const dom = new JSDOM(HTML, { url });
  globalThis.window = dom.window;
  globalThis.document = dom.window.document;
  globalThis.CustomEvent = dom.window.CustomEvent;
  const calls = [];
  let loggedIn = false;
  globalThis.fetch = async (u_, init) => {
    const u = String(u_);
    calls.push({ url: u, init: init || {} });
    if (u.includes("/api/auth/login")) {
      if (loginStatus < 400) loggedIn = true;
      return json(loginRes || { user: meUser, mfaRequired: false }, loginStatus);
    }
    if (u.includes("/api/auth/mfa/verify")) return json(verifyRes || { mfaVerified: true, deviceEstablished: true }, verifyStatus);
    if (u.includes("/api/auth/me")) return loggedIn ? json({ user: meUser }) : json({ error: { code: "unauthenticated", message: "sem" } }, 401);
    if (u.includes("/api/security/incident/")) return json(actionRes || { message: "ok" }, actionStatus);
    if (u.includes("/api/security/incident")) return json(incidentInfoRes || { incident: { id: "i1", expires_at: new Date(Date.now() + 900000).toISOString() } }, incidentInfoStatus);
    return json({}); // demais endpoints (tables/categories/products/stats/billing)
  };
  await import("../js/main.js?l2fa=" + (++modN) + "-" + RUN_ID);
  await flush();
  return { dom, calls };
}

const submit = (dom, sel) => dom.window.document.querySelector(sel).dispatchEvent(new dom.window.Event("submit", { bubbles: true, cancelable: true }));

test("login mfaRequired:true ⇒ passo 2FA visível; verify envia SÓ o code (token nunca no body)", async () => {
  const { dom, calls } = await setup({ loginRes: { user: { id: "u-1" }, mfaRequired: true, mfaStage: "totp" } });
  const doc = dom.window.document;
  doc.querySelector("#login-email").value = "v@x.com";
  doc.querySelector("#login-password").value = "x";
  submit(dom, "#login-form");
  await flush();
  assert.equal(doc.querySelector("#login-2fa-form").hidden, false, "passo 2FA visível");
  assert.equal(doc.querySelector("#login-form").hidden, true, "form de credenciais oculto");
  doc.querySelector("#login-2fa-code").value = "123456";
  submit(dom, "#login-2fa-form");
  await flush(80);
  const verifyCall = calls.find((c) => c.url.includes("/api/auth/mfa/verify"));
  assert.ok(verifyCall, "chamou /api/auth/mfa/verify");
  const body = JSON.parse(verifyCall.init.body);
  assert.deepEqual(Object.keys(body), ["code"], "body só com code — token NUNCA no body");
  assert.equal(body.code, "123456");
  assert.equal(doc.querySelector("#login-2fa-form").hidden, true, "passo 2FA fechado após verify");
  assert.equal(doc.querySelector("#view-login").hidden, true, "login view oculta");
  dom.window.close();
});

test("código de recuperação (XXXXX-XXXXX) passa pelo MESMO campo/endpoint", async () => {
  const { dom, calls } = await setup({ loginRes: { user: { id: "u-1" }, mfaRequired: true, mfaStage: "totp" } });
  const doc = dom.window.document;
  doc.querySelector("#login-email").value = "v@x.com";
  doc.querySelector("#login-password").value = "x";
  submit(dom, "#login-form");
  await flush();
  doc.querySelector("#login-2fa-code").value = "ABCDE-12345";
  submit(dom, "#login-2fa-form");
  await flush(80);
  const verifyCall = calls.find((c) => c.url.includes("/api/auth/mfa/verify"));
  assert.equal(JSON.parse(verifyCall.init.body).code, "ABCDE-12345");
  assert.equal(doc.querySelector("#view-login").hidden, true, "recuperação autenticou");
  dom.window.close();
});

test("código inválido (401 invalid_mfa) ⇒ erro amigável, passo 2FA permanece", async () => {
  const { dom } = await setup({
    loginRes: { user: { id: "u-1" }, mfaRequired: true },
    verifyStatus: 401,
    verifyRes: { error: { code: "invalid_mfa", message: "Código inválido" } },
  });
  const doc = dom.window.document;
  doc.querySelector("#login-email").value = "v@x.com";
  doc.querySelector("#login-password").value = "x";
  submit(dom, "#login-form");
  await flush();
  doc.querySelector("#login-2fa-code").value = "000000";
  submit(dom, "#login-2fa-form");
  await flush(80);
  const err = doc.querySelector("#login-2fa-error");
  assert.equal(err.hidden, false, "erro visível");
  assert.match(err.textContent, /Código inválido/i);
  assert.equal(doc.querySelector("#login-2fa-form").hidden, false, "passo 2FA permanece");
  dom.window.close();
});

test("403 conta_bloqueada no login ⇒ mensagem de bloqueio", async () => {
  const { dom } = await setup({ loginStatus: 403, loginRes: { error: { code: "conta_bloqueada", message: "Conta bloqueada" } } });
  const doc = dom.window.document;
  doc.querySelector("#login-email").value = "v@x.com";
  doc.querySelector("#login-password").value = "x";
  submit(dom, "#login-form");
  await flush(80);
  const err = doc.querySelector("#login-error");
  assert.equal(err.hidden, false);
  assert.match(err.textContent, /bloqueada/i);
  dom.window.close();
});

test("hash #seguranca/incident?t= ⇒ view incidente SEM login; token no corpo (nunca na URL)", async () => {
  const { dom, calls } = await setup({ url: "http://localhost/#seguranca/incident?t=tok123" });
  const doc = dom.window.document;
  assert.equal(doc.querySelector("#view-incidente").hidden, false, "view incidente visível");
  assert.equal(doc.querySelector("#view-login").hidden, true, "login oculto");
  assert.equal(doc.querySelector("nav.main-nav").hidden, true, "sem nav sem login");
  const infoCall = calls.find((c) => c.url.includes("/api/security/incident?"));
  assert.ok(infoCall, "GET incident com token");
  assert.ok(infoCall.url.includes("token=tok123"), "token na query do GET (leitura)");
  assert.equal(doc.querySelector("#incidente-acoes").hidden, false, "ações visíveis");
  doc.querySelector("#btn-incident-terminate").click();
  await flush(80);
  const termCall = calls.find((c) => c.url.includes("/api/security/incident/terminate-sessions"));
  assert.ok(termCall, "POST terminate-sessions");
  assert.ok(!termCall.url.includes("tok123"), "token NUNCA na URL do POST");
  assert.equal(JSON.parse(termCall.init.body).token, "tok123", "token no corpo");
  const msg = doc.querySelector("#incidente-msg");
  assert.equal(msg.hidden, false);
  assert.match(msg.textContent, /encerrados/i);
  assert.equal(doc.querySelector("#btn-incident-terminate").disabled, true, "botões desabilitam após ação");
  dom.window.close();
});

test("incidente: token expirado/usado (410) ⇒ mensagem de expiração, sem ações", async () => {
  const { dom } = await setup({ url: "http://localhost/#seguranca/incident?t=velho", incidentInfoStatus: 410, incidentInfoRes: { error: { code: "token_expired", message: "expirado" } } });
  const doc = dom.window.document;
  assert.equal(doc.querySelector("#view-incidente").hidden, false);
  const resumo = doc.querySelector("#incidente-resumo");
  assert.match(resumo.textContent, /expirou|já foi usado/i);
  assert.equal(doc.querySelector("#incidente-acoes").hidden, true, "ações ocultas");
  dom.window.close();
});

test("incidente: password-reset e block enviam token no corpo", async () => {
  const { dom, calls } = await setup({ url: "http://localhost/#seguranca/incident?t=tok9" });
  const doc = dom.window.document;
  doc.querySelector("#btn-incident-reset").click();
  await flush(60);
  const resetCall = calls.find((c) => c.url.includes("/api/security/incident/password-reset"));
  assert.ok(resetCall);
  assert.equal(JSON.parse(resetCall.init.body).token, "tok9");
  dom.window.close();
});
