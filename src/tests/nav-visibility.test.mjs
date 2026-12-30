// Fix 2026-12-28 (aba "Assinatura" sobreposta no superadmin): a visibilidade dos
// botões de nav (tenant vs superadmin) mora em navigation.js e é testável aqui.
// Cobre: superadmin esconde #nav-billing (fix 1), tenant reexibe os 4 botões (fix 2)
// e abas de superadmin não vazam para o tenant (fix 3).
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { JSDOM } from "jsdom";
import { applyTenantNavVisibility, applySuperadminNavVisibility, applySuperadminVisibility, VIEWS, SUPERADMIN_ABAS } from "../js/navigation.js";

function loadDoc() {
  const dom = new JSDOM(fs.readFileSync("index.html", "utf8"), { url: "http://localhost/" });
  return { dom, doc: dom.window.document };
}

test("superadmin: esconde os 4 botões de tenant, incluindo #nav-billing (fix 1)", () => {
  const { doc } = loadDoc();
  applySuperadminNavVisibility(doc);
  for (const v of VIEWS) {
    assert.equal(doc.querySelector("#nav-" + v).hidden, true, "#nav-" + v + " deve ficar oculto no superadmin");
  }
  assert.equal(doc.querySelector("#nav-billing").hidden, true, "guard do bug exato: Assinatura sobreposta");
});

test("tenant: exibe os 4 botões de tenant e oculta as abas de superadmin (fix 2+3)", () => {
  const { doc } = loadDoc();
  applyTenantNavVisibility(doc);
  for (const v of VIEWS) {
    assert.equal(doc.querySelector("#nav-" + v).hidden, false, "#nav-" + v + " deve estar visível para o tenant");
  }
  for (const aba of SUPERADMIN_ABAS) {
    assert.equal(doc.querySelector("#nav-superadmin-" + aba).hidden, true, "aba de superadmin não pode vazar para o tenant");
  }
});

test("troca de papel no mesmo navegador: superadmin → tenant restaura #nav-billing e esconde abas de superadmin", () => {
  const { doc } = loadDoc();
  // superadmin entra
  applySuperadminNavVisibility(doc);
  applySuperadminVisibility(doc, "pendentes");
  assert.equal(doc.querySelector("#nav-billing").hidden, true);
  assert.equal(doc.querySelector("#nav-superadmin-pendentes").hidden, false);
  // tenant entra na mesma página
  applyTenantNavVisibility(doc);
  assert.equal(doc.querySelector("#nav-billing").hidden, false, "tenant precisa do botão Assinatura de volta");
  assert.equal(doc.querySelector("#nav-mesas").hidden, false);
  assert.equal(doc.querySelector("#nav-superadmin-pendentes").hidden, true, "abas de superadmin não vazam");
});