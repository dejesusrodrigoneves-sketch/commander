import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { JSDOM } from "jsdom";
import { applyViewVisibility } from "../js/navigation.js";

const VIEWS = ["mesas", "produtos", "caixa"];

function buildDom() {
  const html = VIEWS.map(v => `<section id="view-${v}" class="screen${v === "mesas" ? " active" : ""}"${v === "mesas" ? "" : " hidden"}></section>
    <button id="nav-${v}" class="${v === "mesas" ? "active" : ""}"></button>`).join("\n");
  return new JSDOM(`<body>${html}</body>`, { url: "http://localhost/" });
}

test("applyViewVisibility ativa a classe .active na seção alvo (display:block no CSS)", () => {
  const dom = buildDom();
  applyViewVisibility(dom.window.document, "produtos");
  const target = dom.window.document.querySelector("#view-produtos");
  const mesas = dom.window.document.querySelector("#view-mesas");
  assert.equal(target.hidden, false, "seção alvo deve estar visível (sem hidden)");
  assert.ok(target.classList.contains("active"), "seção alvo precisa da classe .active (CSS .screen.active{display:block})");
  assert.equal(mesas.hidden, true, "seção anterior deve ficar oculta");
  assert.equal(mesas.classList.contains("active"), false, "seção anterior não deve manter .active");
  dom.window.close();
});

test("applyViewVisibility alterna todas as seções e os botões da nav", () => {
  const dom = buildDom();
  for (const view of ["produtos", "caixa", "mesas"]) {
    applyViewVisibility(dom.window.document, view);
    for (const v of VIEWS) {
      const el = dom.window.document.querySelector("#view-" + v);
      const nav = dom.window.document.querySelector("#nav-" + v);
      const esperado = v === view;
      assert.equal(el.hidden, !esperado, v + ": hidden errado para view " + view);
      assert.equal(el.classList.contains("active"), esperado, v + ": .active errado para view " + view);
      assert.equal(nav.classList.contains("active"), esperado, v + ": nav .active errado para view " + view);
    }
  }
  dom.window.close();
});

test("o CSS do tema preserva .screen{display:none} e .screen.active{display:block}", () => {
  const css = fs.readFileSync("src/styles/theme.css", "utf8");
  assert.match(css, /\.screen\s*\{[^}]*display:\s*none/);
  assert.match(css, /\.screen\.active\s*\{[^}]*display:\s*block/);
});

test("index.html tem as três seções view-* com a classe screen", () => {
  const html = fs.readFileSync("index.html", "utf8");
  for (const v of VIEWS) {
    assert.ok(new RegExp('<section id="view-' + v + '" class="screen').test(html), "view-" + v + " ausente");
  }
});
