// Tasks 3-5 do plano 2026-12-28-superadmin-assinaturas:
// contrato DOM + CSS + render/comportamento da aba Assinaturas do superadmin
// (mockup aprovado: 4 cards + 4 overlays; sem distribuição, sem lista completa).
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { JSDOM } from "jsdom";

function loadDoc() {
  const dom = new JSDOM(fs.readFileSync("index.html", "utf8"), { url: "http://localhost/" });
  return { dom, doc: dom.window.document };
}

// ===== Task 3: estrutura DOM =====

const IDS_OVERLAYS = [
  "sup-ov-total", "sup-ov-total-body", "sup-ov-total-close",
  "sup-ov-trial", "sup-ov-trial-body", "sup-ov-trial-close",
  "sup-ov-inadimplentes", "sup-ov-inadimplentes-body", "sup-ov-inadimplentes-close", "sup-ov-inad-gerenciar",
  "sup-ov-pagando", "sup-ov-pagando-body", "sup-ov-pagando-close",
];

test("estrutura DOM: ids, overlays e colunas das tabelas", () => {
  const { doc } = loadDoc();
  for (const id of [...IDS_OVERLAYS, "sup-assin-cards", "sup-assin-refresh"]) {
    assert.ok(doc.querySelector("#" + id), "ausente no index.html: #" + id);
  }
  for (const id of ["sup-ov-total", "sup-ov-trial", "sup-ov-inadimplentes", "sup-ov-pagando"]) {
    const ov = doc.querySelector("#" + id);
    assert.ok(ov.classList.contains("overlay"), id + " precisa da classe .overlay");
    assert.equal(ov.hidden, true, id + " precisa nascer hidden");
  }
  const COLUNAS = {
    "sup-ov-total": ["Empresa", "Situação", "Cadastro", "Usuários"],
    "sup-ov-trial": ["Empresa", "Trial termina em", "Restam", "Valor após trial"],
    "sup-ov-inadimplentes": ["Empresa", "CPF/CNPJ", "Mensalidade", "Inadimplente desde", "Atraso"],
    "sup-ov-pagando": ["Empresa", "Situação", "Mensalidade", "Usuários"],
  };
  for (const [id, cols] of Object.entries(COLUNAS)) {
    const ths = [...doc.querySelectorAll("#" + id + " thead th")].map(th => th.textContent.trim());
    assert.deepEqual(ths, cols, "colunas de #" + id);
  }
  const secao = doc.querySelector("#view-superadmin-assinaturas");
  assert.ok(secao.querySelector("#sup-assin-cards"), "#sup-assin-cards precisa estar dentro da seção");
});

// ===== Task 4: contrato CSS =====

test("contrato CSS: seletores novos no theme.css", () => {
  const theme = fs.readFileSync("src/styles/theme.css", "utf8");
  for (const sel of [".sup-cards", ".sup-card", ".sup-card--trial", ".sup-card--inadimplente", ".sup-card--pagando", ".sup-bill-badge", ".sup-bill-badge--inadimplente", ".sup-ov-table", ".sup-ov-empty"]) {
    assert.ok(theme.includes(sel), "seletor ausente no theme.css: " + sel);
  }
  const i = theme.indexOf("/* ===== Aba Assinaturas");
  assert.ok(i >= 0, "marcador de seção ausente no theme.css");
  assert.ok(theme.slice(i).includes(".sup-cards"), ".sup-cards fora do bloco da aba");
});
// ===== Task 5: render + comportamento =====

import { createSuperadminView } from "../js/views/superadmin.js";
import { formatBRL } from "../js/utils/money.js";

const DIA = 86400000;
const AGORA = Date.now();

const FIXTURE = [
  { id: "e1", nome: "Bar do Comando",    billing_status: "isenta",               isento_cobranca: true,  cobranca_valor: 0,    trial_ends_at: null, billing_updated_at: "2026-11-02T10:00:00.000Z", created_at: "2026-11-02T10:00:00.000Z", usuarios: 2, comandas_fechadas: 10, cpfCnpjMascarado: "123.***.**-09", usuariosList: [] },
  { id: "e2", nome: "Boteco da Praia",   billing_status: "ativa",                isento_cobranca: false, cobranca_valor: 99.9, trial_ends_at: null, billing_updated_at: "2026-12-01T10:00:00.000Z", created_at: "2026-11-10T10:00:00.000Z", usuarios: 5, comandas_fechadas: 30, cpfCnpjMascarado: "12.***.**/0001-90", usuariosList: [] },
  { id: "e3", nome: "Balada Noir",       billing_status: "inadimplente",         isento_cobranca: false, cobranca_valor: 99.9, trial_ends_at: null, billing_updated_at: new Date(AGORA - 10 * DIA).toISOString(), created_at: "2026-12-05T10:00:00.000Z", usuarios: 4, comandas_fechadas: 3, cpfCnpjMascarado: "12.***.**/0001-90", usuariosList: [] },
  { id: "e4", nome: "Tabacaria Central", billing_status: "inadimplente",         isento_cobranca: false, cobranca_valor: 99.9, trial_ends_at: null, billing_updated_at: null, created_at: "2026-12-08T10:00:00.000Z", usuarios: 2, comandas_fechadas: 0, cpfCnpjMascarado: "***", usuariosList: [] },
  { id: "e5", nome: "Bar do Zé",         billing_status: "trial",                isento_cobranca: false, cobranca_valor: 99.9, trial_ends_at: new Date(AGORA + 5 * DIA).toISOString(), billing_updated_at: null, created_at: "2026-12-19T10:00:00.000Z", usuarios: 2, comandas_fechadas: 0, cpfCnpjMascarado: "***", usuariosList: [] },
  { id: "e6", nome: "Sabor & Arte",      billing_status: "trial",                isento_cobranca: false, cobranca_valor: 99.9, trial_ends_at: new Date(AGORA - 1 * DIA).toISOString(), billing_updated_at: null, created_at: "2026-12-27T10:00:00.000Z", usuarios: 1, comandas_fechadas: 0, cpfCnpjMascarado: "***", usuariosList: [] },
  { id: "e7", nome: "Estrela do Norte",  billing_status: "aguardando_pagamento", isento_cobranca: false, cobranca_valor: 99.9, trial_ends_at: null, billing_updated_at: null, created_at: "2026-12-01T10:00:00.000Z", usuarios: 3, comandas_fechadas: 0, cpfCnpjMascarado: "***", usuariosList: [] },
  { id: "e8", nome: "Space Karaoke",     billing_status: "cancelada",            isento_cobranca: false, cobranca_valor: 99.9, trial_ends_at: null, billing_updated_at: null, created_at: "2026-12-03T10:00:00.000Z", usuarios: 1, comandas_fechadas: 0, cpfCnpjMascarado: "***", usuariosList: [] },
];

function mockApi(empresas) {
  const calls = { empresas: 0, pendentes: 0, auditoria: 0 };
  return {
    calls,
    listPendentes: async () => { calls.pendentes++; return { pendentes: [] }; },
    listEmpresasGlobal: async () => { calls.empresas++; return { total: empresas.length, empresas }; },
    listAuditoria: async () => { calls.auditoria++; return { auditoria: [] }; }
  };
}

async function montar(empresas) {
  const dom = new JSDOM(fs.readFileSync("index.html", "utf8"), { url: "http://localhost/" });
  globalThis.window = dom.window;
  globalThis.document = dom.window.document;
  const api = mockApi(empresas);
  const view = createSuperadminView({ api, showToast: () => {} });
  await view.refresh();
  return { dom, doc: dom.window.document, api, view };
}

test("cards: 4 cards com contagens 8/2/2/2 e predicado pagando (ativa || isento)", async () => {
  const { dom, doc } = await montar(FIXTURE);
  const cards = [...doc.querySelectorAll("#sup-assin-cards .sup-card")];
  assert.equal(cards.length, 4);
  assert.deepEqual(cards.map(c => c.querySelector(".sup-card-value").textContent), ["8", "2", "2", "2"]);
  assert.ok(cards[1].classList.contains("sup-card--trial"));
  assert.ok(cards[2].classList.contains("sup-card--inadimplente"));
  assert.ok(cards[3].classList.contains("sup-card--pagando"));
  dom.window.close();
});

test("overlay inadimplentes: linhas com nome, CNPJ mascarado, mensalidade BRL, desde + dias", async () => {
  const { dom, doc } = await montar(FIXTURE);
  doc.querySelector('[data-sup-ov="sup-ov-inadimplentes"]').click();
  // Ruling: innerHTML serializa U+00A0 (espaço do formatBRL pt-BR) como &nbsp; —
  // a asserção de texto usa textContent, que devolve o caractere real.
  const html = doc.querySelector("#sup-ov-inadimplentes-body").textContent;
  assert.equal(doc.querySelectorAll("#sup-ov-inadimplentes-body tr").length, 2);
  assert.ok(html.includes("Balada Noir"), "nome da empresa");
  assert.ok(html.includes(formatBRL(99.9)), "mensalidade formatada em BRL");
  assert.ok(html.includes(new Date(AGORA - 10 * DIA).toLocaleDateString("pt-BR")), "data desde billing_updated_at");
  assert.ok(html.includes("há 10 dia(s)"), "dias de atraso");
  assert.ok(html.includes("—"), "billing_updated_at null vira travessão");
  dom.window.close();
});

test("LGPD: cpf_cnpj cru nunca chega ao DOM", async () => {
  const fix = [{ id: "x1", nome: "Balada Noir", billing_status: "inadimplente", isento_cobranca: false, cobranca_valor: 99.9, trial_ends_at: null, billing_updated_at: new Date(AGORA - 3 * DIA).toISOString(), created_at: "2026-12-05T10:00:00.000Z", usuarios: 1, comandas_fechadas: 0, cpfCnpjMascarado: "123.***.**-09", cpf_cnpj: "12345678909", usuariosList: [] }];
  const { dom, doc } = await montar(fix);
  for (const btn of doc.querySelectorAll("#sup-assin-cards [data-sup-ov]")) btn.click();
  const body = doc.body.innerHTML;
  assert.ok(body.includes("123.***.**-09"), "forma mascarada deve aparecer");
  assert.ok(!body.includes("12345678909"), "CPF/CNPJ cru NUNCA pode chegar ao DOM");
  dom.window.close();
});

test("XSS: nome de empresa escapado", async () => {
  const fix = [{ id: "x2", nome: "<img src=x onerror=alert(1)>", billing_status: "ativa", isento_cobranca: false, cobranca_valor: 99.9, trial_ends_at: null, billing_updated_at: null, created_at: "2026-12-01T10:00:00.000Z", usuarios: 1, comandas_fechadas: 0, cpfCnpjMascarado: "***", usuariosList: [] }];
  const { dom, doc } = await montar(fix);
  doc.querySelector('[data-sup-ov="sup-ov-total"]').click();
  const html = doc.querySelector("#sup-ov-total-body").innerHTML;
  assert.ok(html.includes("&lt;img"), "nome precisa ser escapado");
  assert.ok(!html.includes("<img src=x"), "nenhum HTML cru no DOM");
  dom.window.close();
});

test("trial expirado (job lag): badge expirado, sem dias negativos", async () => {
  const { dom, doc } = await montar(FIXTURE);
  doc.querySelector('[data-sup-ov="sup-ov-trial"]').click();
  const html = doc.querySelector("#sup-ov-trial-body").innerHTML;
  assert.ok(html.includes("expirado"), "trial vencido mostra expirado");
  assert.ok(html.includes("5 dia(s)"), "trial futuro mostra dias restantes");
  assert.ok(!html.includes("-1 dia"), "dias negativos são proibidos");
  dom.window.close();
});

test("overlays: abrir por card; fechar por close, backdrop e ESC; scroll restaurado", async () => {
  const { dom, doc } = await montar(FIXTURE);
  const ov = doc.querySelector("#sup-ov-total");
  doc.querySelector('[data-sup-ov="sup-ov-total"]').click();
  assert.equal(ov.hidden, false, "abrir por card");
  assert.equal(doc.body.style.overflow, "hidden", "scroll travado ao abrir");
  doc.querySelector("#sup-ov-total-close").click();
  assert.equal(ov.hidden, true, "fechar por botão ×");
  assert.equal(doc.body.style.overflow, "", "scroll restaurado ao fechar");
  doc.querySelector('[data-sup-ov="sup-ov-total"]').click();
  ov.dispatchEvent(new dom.window.Event("click", { bubbles: true }));
  assert.equal(ov.hidden, true, "fechar por backdrop");
  doc.querySelector('[data-sup-ov="sup-ov-total"]').click();
  doc.dispatchEvent(new dom.window.KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
  assert.equal(ov.hidden, true, "fechar por ESC");
  assert.equal(doc.body.style.overflow, "", "scroll restaurado após ESC");
  dom.window.close();
});

test("gerenciar: fecha overlay e dispara click em #nav-superadmin-empresas", async () => {
  const { dom, doc } = await montar(FIXTURE);
  doc.querySelector('[data-sup-ov="sup-ov-inadimplentes"]').click();
  let clics = 0;
  doc.querySelector("#nav-superadmin-empresas").addEventListener("click", () => { clics++; });
  doc.querySelector("#sup-ov-inad-gerenciar").click();
  assert.equal(clics, 1, "deve disparar a troca para a aba Empresas");
  assert.equal(doc.querySelector("#sup-ov-inadimplentes").hidden, true, "overlay fecha ao gerenciar");
  dom.window.close();
});

test("atualizar: #sup-assin-refresh re-busca os dados", async () => {
  const { dom, doc, api } = await montar(FIXTURE);
  assert.equal(api.calls.empresas, 1, "refresh inicial buscou 1x");
  doc.querySelector("#sup-assin-refresh").click();
  await new Promise(r => setTimeout(r, 50));
  assert.equal(api.calls.empresas, 2, "botão Atualizar re-busca");
  const values = [...doc.querySelectorAll("#sup-assin-cards .sup-card-value")].map(v => v.textContent);
  assert.deepEqual(values, ["8", "2", "2", "2"], "cards re-renderizados");
  dom.window.close();
});

test("vazio: sem empresas → cards 0 e mensagem Nenhuma inadimplência ✅", async () => {
  const { dom, doc } = await montar([]);
  const values = [...doc.querySelectorAll("#sup-assin-cards .sup-card-value")].map(v => v.textContent);
  assert.deepEqual(values, ["0", "0", "0", "0"]);
  doc.querySelector('[data-sup-ov="sup-ov-inadimplentes"]').click();
  const td = doc.querySelector("#sup-ov-inadimplentes-body td.sup-ov-empty");
  assert.ok(td, "linha de vazio ausente");
  assert.ok(td.textContent.includes("Nenhuma inadimplência"), "mensagem de vazio");
  dom.window.close();
});