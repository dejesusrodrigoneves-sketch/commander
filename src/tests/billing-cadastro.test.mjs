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
  assert.match(main, /createCompany\(\{ name, email, password, nome: name, cpfCnpj \}\)/);
});

test("VIEWS inclui billing e applyViewVisibility alterna a seção", () => {
  assert.ok(VIEWS.includes("billing"));
  const dom = new JSDOM(fs.readFileSync("index.html", "utf8"), { url: "http://localhost/" });
  applyViewVisibility(dom.window.document, "billing");
  assert.equal(dom.window.document.querySelector("#view-billing").hidden, false);
  assert.equal(dom.window.document.querySelector("#view-mesas").hidden, true);
});
