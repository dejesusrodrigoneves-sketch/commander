import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { JSDOM } from "jsdom";
import { createProdutosView } from "../js/views/produtos.js";

function setup({ api = {}, categorias = [] } = {}) {
  const dom = new JSDOM(fs.readFileSync("index.html", "utf8"), { url: "http://localhost/" });
  globalThis.window = dom.window;
  globalThis.document = dom.window.document;
  globalThis.FormData = dom.window.FormData;
  let prompted = false;
  globalThis.prompt = () => { prompted = true; return "promptado"; };
  // simula o usuário na tela de Produtos (elementos dentro de [hidden] não recebem foco)
  dom.window.document.querySelector("#view-produtos").hidden = false;
  const state = { tables: [], products: [], categories: categorias, order: null, selectedCategory: "Todos", catalogSearch: "" };
  const calls = { create: [], update: [] };
  const apiMock = {
    createCategory: async body => { calls.create.push(body); return { id: "c9", ...body }; },
    updateCategory: async (id, body) => { calls.update.push([id, body]); return { id, ...body }; },
    deleteCategory: async () => ({ ok: true }),
    ...api
  };
  const view = createProdutosView({ api: apiMock, state, refreshAll: async () => {}, showToast: () => {} });
  view.renderCategories();
  view.renderProducts();
  return { dom, state, calls, apiMock, view, prompted: () => prompted };
}
const flush = () => new Promise(r => setTimeout(r, 0));

test("Nova categoria abre overlay e NÃO usa window.prompt", async () => {
  const { dom, prompted } = setup();
  document.querySelector("#btn-new-category").click();
  await flush();
  const overlay = document.querySelector("#category-overlay");
  assert.ok(overlay, "#category-overlay ausente no index.html");
  assert.equal(overlay.hidden, false, "overlay não abriu");
  assert.equal(prompted(), false, "não deve usar window.prompt");
  dom.window.close();
});

test("nome vazio ou só espaços é bloqueado sem chamar a API", async () => {
  const { dom, calls } = setup();
  document.querySelector("#btn-new-category").click();
  await flush();
  for (const valor of ["", "   "]) {
    document.querySelector("#category-name").value = valor;
    document.querySelector("#category-form").dispatchEvent(new dom.window.Event("submit", { cancelable: true }));
    await flush();
    assert.equal(calls.create.length, 0, "não deve chamar createCategory com nome vazio");
    const erro = document.querySelector("#category-error");
    assert.ok(erro && !erro.hidden && erro.textContent.length > 0, "deve exibir erro inline");
  }
  dom.window.close();
});

test("nome com mais de 60 caracteres é bloqueado; 60 é aceito", async () => {
  const { dom, calls } = setup();
  document.querySelector("#btn-new-category").click();
  await flush();
  document.querySelector("#category-name").value = "x".repeat(61);
  document.querySelector("#category-form").dispatchEvent(new dom.window.Event("submit", { cancelable: true }));
  await flush();
  assert.equal(calls.create.length, 0, "61 caracteres deve ser bloqueado");
  document.querySelector("#category-name").value = "y".repeat(60);
  document.querySelector("#category-form").dispatchEvent(new dom.window.Event("submit", { cancelable: true }));
  await flush();
  assert.equal(calls.create.length, 1, "60 caracteres deve ser aceito");
  assert.equal(calls.create[0].name.length, 60);
  dom.window.close();
});

test("submissões duplicadas geram apenas uma chamada à API", async () => {
  let resolveApi;
  const { dom, calls } = setup({ api: { createCategory: async (body) => { calls.create.push(body); await new Promise(r => { resolveApi = r; }); return { id: "c9" }; } } });
  document.querySelector("#btn-new-category").click();
  await flush();
  document.querySelector("#category-name").value = "Bebidas";
  const form = document.querySelector("#category-form");
  form.dispatchEvent(new dom.window.Event("submit", { cancelable: true }));
  form.dispatchEvent(new dom.window.Event("submit", { cancelable: true }));
  form.dispatchEvent(new dom.window.Event("submit", { cancelable: true }));
  await flush();
  assert.equal(calls.create.length, 1, "apenas 1 chamada (veio " + calls.create.length + ")");
  resolveApi && resolveApi();
  dom.window.close();
});

test("erro da API mantém o overlay aberto e mostra o erro", async () => {
  const { dom } = setup({ api: { createCategory: async () => { const e = new Error("Falhou no servidor"); throw e; } } });
  document.querySelector("#btn-new-category").click();
  await flush();
  document.querySelector("#category-name").value = "Bebidas";
  document.querySelector("#category-form").dispatchEvent(new dom.window.Event("submit", { cancelable: true }));
  await flush();
  const overlay = document.querySelector("#category-overlay");
  assert.equal(overlay.hidden, false, "overlay deve permanecer aberto no erro");
  const erro = document.querySelector("#category-error");
  assert.ok(erro && erro.textContent.includes("Falhou"), "erro da API deve aparecer");
  dom.window.close();
});

test("fechar por Esc, botão × ou clique fora não chama a API e restaura o foco", async () => {
  for (const modo of ["esc", "close", "fora"]) {
    const { dom, calls } = setup();
    const opener = document.querySelector("#btn-new-category");
    opener.focus();
    opener.click();
    await flush();
    assert.equal(document.querySelector("#category-overlay").hidden, false, "overlay não abriu (" + modo + ")");
    if (modo === "esc") {
      document.dispatchEvent(new dom.window.KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    } else if (modo === "close") {
      document.querySelector("#category-close").click();
    } else {
      document.querySelector("#category-overlay").dispatchEvent(new dom.window.MouseEvent("click", { bubbles: true }));
    }
    await flush();
    assert.equal(document.querySelector("#category-overlay").hidden, true, "overlay não fechou (" + modo + ")");
    assert.equal(calls.create.length, 0, "não deve chamar a API ao fechar (" + modo + ")");
    assert.equal(document.activeElement, opener, "foco não foi restaurado ao opener (" + modo + ")");
    dom.window.close();
  }
});

test("modo editar envia updateCategory com o id da categoria", async () => {
  const { dom, calls } = setup({ categorias: [{ id: "c1", name: "Bebidas", active: true, productCount: 2 }] });
  document.querySelector("[data-category-action=edit][data-id=c1]").click();
  await flush();
  const overlay = document.querySelector("#category-overlay");
  assert.equal(overlay.hidden, false, "overlay de edição não abriu");
  assert.equal(document.querySelector("#category-name").value, "Bebidas", "nome não foi preenchido");
  document.querySelector("#category-name").value = "Bebidas e Vinhos";
  document.querySelector("#category-form").dispatchEvent(new dom.window.Event("submit", { cancelable: true }));
  await flush();
  assert.deepEqual(calls.update[0], ["c1", { name: "Bebidas e Vinhos" }]);
  dom.window.close();
});
