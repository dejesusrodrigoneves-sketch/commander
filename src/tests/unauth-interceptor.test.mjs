import { test } from "node:test";
import assert from "node:assert/strict";
import { JSDOM } from "jsdom";
import { createApiClient } from "../js/api.js";

// Task 5: 401 (session_expired/unauthenticated) dispara o evento global
// commander:unauthenticated UMA vez por rajada (guard 5s) — main.js faz o logout amigável.

function setupDom() {
  const dom = new JSDOM("", { url: "http://localhost/" });
  globalThis.window = dom.window;
  globalThis.CustomEvent = dom.window.CustomEvent;
  globalThis.document = dom.window.document;
  return dom;
}

test("401 session_expired dispara UMA vez por rajada (guard 5s)", async () => {
  const dom = setupDom();
  let count = 0;
  dom.window.addEventListener("commander:unauthenticated", () => count++);
  const res401 = { ok: false, status: 401, json: async () => ({ error: { code: "session_expired", message: "Sessão expirada" } }) };
  const api = createApiClient("http://x", async () => res401);
  await api.listPendentes().catch(() => {});
  await api.listPendentes().catch(() => {});
  await api.listPendentes().catch(() => {});
  assert.equal(count, 1, "rajada de 3 → 1 disparo");
  dom.window.close();
});

test("após a janela de 5s dispara novamente", async () => {
  const dom = setupDom();
  let count = 0;
  dom.window.addEventListener("commander:unauthenticated", () => count++);
  const res401 = { ok: false, status: 401, json: async () => ({ error: { code: "unauthenticated", message: "Sessão não encontrada" } }) };
  const api = createApiClient("http://x", async () => res401);
  await api.listPendentes().catch(() => {});
  assert.equal(count, 1);
  const realNow = Date.now;
  Date.now = () => realNow() + 6000;
  try { await api.listPendentes().catch(() => {}); } finally { Date.now = realNow; }
  assert.equal(count, 2, "janela passou → dispara de novo");
  dom.window.close();
});

test("409/403 NÃO disparam o evento", async () => {
  const dom = setupDom();
  let count = 0;
  dom.window.addEventListener("commander:unauthenticated", () => count++);
  const res409 = { ok: false, status: 409, json: async () => ({ error: { code: "conta_ja_processada", message: "x" } }) };
  const api = createApiClient("http://x", async () => res409);
  await api.aprovarConta("u1").catch(() => {});
  const res403 = { ok: false, status: 403, json: async () => ({ error: { code: "forbidden", message: "x" } }) };
  const api2 = createApiClient("http://x", async () => res403);
  await api2.listPendentes().catch(() => {});
  assert.equal(count, 0, "outros erros não deslogam");
  dom.window.close();
});
