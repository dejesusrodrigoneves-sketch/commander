import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { JSDOM } from "jsdom";
import { VIEWS, applyViewVisibility } from "../js/navigation.js";

test("formulário de cadastro tem CPF/CNPJ obrigatório", () => {
  const dom = new JSDOM(fs.readFileSync("index.html", "utf8"), { url: "http://localhost/" });
  const el = dom.window.document.querySelector("#reg-cpf-cnpj");
  assert.ok(el, "campo #reg-cpf-cnpj existe");
  assert.equal(el.required, true);
});

test("main.js envia cpfCnpj no createCompany", () => {
  const main = fs.readFileSync("src/js/main.js", "utf8");
  assert.match(main, /createCompany\(\{ name, email, password, nome: name, cpfCnpj, whatsapp, consentPrivacy, consentMarketing \}\)/);
});

test("VIEWS inclui billing e applyViewVisibility alterna a seção", () => {
  assert.ok(VIEWS.includes("billing"));
  const dom = new JSDOM(fs.readFileSync("index.html", "utf8"), { url: "http://localhost/" });
  applyViewVisibility(dom.window.document, "billing");
  assert.equal(dom.window.document.querySelector("#view-billing").hidden, false);
  assert.equal(dom.window.document.querySelector("#view-mesas").hidden, true);
});
test("termo de atraso do cadastro tem slot servido (#reg-termos)", () => {
  const dom = new JSDOM(fs.readFileSync("index.html", "utf8"), { url: "http://localhost/" });
  assert.ok(dom.window.document.querySelector("#reg-termos"), "slot #reg-termos existe");
});

test("main.js consome billingPreco e preenche o termo de atraso", () => {
  const main = fs.readFileSync("src/js/main.js", "utf8");
  assert.match(main, /billingPreco/);
  assert.match(main, /reg-termos/);
  assert.match(main, /textoAtraso/);
});
test("cadastro tem WhatsApp + checkboxes de consentimento + link da política", () => {
  const dom = new JSDOM(fs.readFileSync("index.html", "utf8"), { url: "http://localhost/" });
  const d = dom.window.document;
  assert.ok(d.querySelector("#reg-whatsapp"), "#reg-whatsapp existe");
  assert.ok(d.querySelector("#reg-consent-privacy"), "#reg-consent-privacy existe");
  assert.ok(d.querySelector("#reg-consent-marketing"), "#reg-consent-marketing existe");
  assert.ok(d.querySelector("#view-register-company a[href*=privacidade]"), "link da política no cadastro");
});
test("main.js bloqueia sem consentimento e envia whatsapp/consents", () => {
  const main = fs.readFileSync("src/js/main.js", "utf8");
  assert.match(main, /consentPrivacy/);
  assert.match(main, /consentMarketing/);
  assert.match(main, /whatsapp/);
  assert.match(main, /aceitar a Política de Privacidade/);
});


