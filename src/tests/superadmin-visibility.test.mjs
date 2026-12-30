import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { JSDOM } from "jsdom";
import { applySuperadminVisibility, SUPERADMIN_ABAS } from "../js/navigation.js";

// C2 (spec superadmin v2 / adendo 2): as 3 abas do superadmin alternam hidden + .active
// JUNTOS — alternar só o hidden deixa a seção invisível (.screen{display:none}).

function loadDoc() {
  const dom = new JSDOM(fs.readFileSync("index.html", "utf8"), { url: "http://localhost/" });
  return { dom, doc: dom.window.document };
}

test("aplica pendentes: seção pendentes visível, outras ocultas", () => {
  const { doc } = loadDoc();
  applySuperadminVisibility(doc, "pendentes");
  const pend = doc.querySelector("#view-superadmin-pendentes");
  const emp = doc.querySelector("#view-superadmin-empresas");
  const logs = doc.querySelector("#view-superadmin-logs");
  assert.equal(pend.hidden, false);
  assert.ok(pend.classList.contains("active"), "seção ativa precisa de .active (display:block)");
  assert.equal(emp.hidden, true);
  assert.equal(emp.classList.contains("active"), false);
  assert.equal(logs.hidden, true);
});

test("aplica empresas: troca a aba ativa corretamente", () => {
  const { doc } = loadDoc();
  applySuperadminVisibility(doc, "empresas");
  assert.equal(doc.querySelector("#view-superadmin-empresas").hidden, false);
  assert.ok(doc.querySelector("#view-superadmin-empresas").classList.contains("active"));
  assert.equal(doc.querySelector("#view-superadmin-pendentes").hidden, true);
  assert.equal(doc.querySelector("#view-superadmin-logs").hidden, true);
});

test("aplica assinaturas: seção e botão ativos, demais ocultos", () => {
  const { doc } = loadDoc();
  applySuperadminVisibility(doc, "assinaturas");
  const ass = doc.querySelector("#view-superadmin-assinaturas");
  assert.equal(ass.hidden, false);
  assert.ok(ass.classList.contains("active"), "seção ativa precisa de .active (display:block)");
  assert.equal(doc.querySelector("#view-superadmin-pendentes").hidden, true);
  assert.equal(doc.querySelector("#view-superadmin-empresas").hidden, true);
  assert.equal(doc.querySelector("#view-superadmin-logs").hidden, true);
  const btn = doc.querySelector("#nav-superadmin-assinaturas");
  assert.equal(btn.hidden, false);
  assert.ok(btn.classList.contains("active"));
});

test("nav: 4 botões visíveis, só o ativo com .active", () => {
  const { doc } = loadDoc();
  applySuperadminVisibility(doc, "logs");
  for (const nome of SUPERADMIN_ABAS) {
    const btn = doc.querySelector("#nav-superadmin-" + nome);
    assert.equal(btn.hidden, false, "botão da aba deve ficar visível: " + nome);
    assert.equal(btn.classList.contains("active"), nome === "logs");
  }
});

test("SUPERADMIN_ABAS cobre as 4 seções do index.html", () => {
  const html = fs.readFileSync("index.html", "utf8");
  for (const nome of SUPERADMIN_ABAS) {
    assert.ok(html.includes('id="view-superadmin-' + nome + '"'), "view ausente: " + nome);
    assert.ok(html.includes('id="nav-superadmin-' + nome + '"'), "nav ausente: " + nome);
  }
});
