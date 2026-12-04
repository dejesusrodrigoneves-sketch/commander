import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { renderProductRow } from "../js/views/produtos.js";

const produto = { id: "p1", name: "Cerveja", categoryId: "c1", price: 12, active: true, imageUrl: null };

test("renderProductRow marca categoria e preço com classes explícitas", () => {
  const html = renderProductRow(produto, "Bebidas");
  assert.ok(html.includes("product-identity"), "falta .product-identity");
  assert.ok(html.includes("product-category"), "falta .product-category");
  assert.ok(html.includes("product-price"), "falta .product-price");
  assert.ok(html.includes("product-actions"), "falta .product-actions");
});

test("a lista de produtos usa o mesmo template (fonte única de markup)", () => {
  const src = fs.readFileSync("src/js/views/produtos.js", "utf8");
  const ocorrencias = (src.match(/class="product-row"/g) || []).length;
  assert.equal(ocorrencias, 1, "product-row deve ter UM único template (esperado 1, veio " + ocorrencias + ")");
});

test("CSS posiciona preço e ações com grid-template-areas", () => {
  const css = fs.readFileSync("src/styles/theme.css", "utf8");
  const areas = css.match(/\.product-row\s*\{[^}]*grid-template-areas:[^}]*\}/g) || [];
  assert.ok(areas.length >= 2, "esperava regra .product-row com grid-template-areas (base e mobile)");
  const joined = areas.join(" ");
  assert.match(joined, /price/, "grid-template-areas sem área 'price'");
  assert.match(joined, /actions/, "grid-template-areas sem área 'actions'");
  // área de preço precisa conviver com identidade na 1ª linha
  assert.match(joined, /identity\s+price/, "identidade e preço devem dividir a primeira linha");
});

test("o preço do produto nunca é escondido em nenhum breakpoint", () => {
  const arquivos = ["src/styles/theme.css", "src/styles/style.css"];
  for (const f of arquivos) {
    const css = fs.readFileSync(f, "utf8");
    const regras = css.match(/[^{}]*\.product-price[^{}]*\{[^}]*\}/g) || [];
    for (const r of regras) {
      assert.ok(!/display\s*:\s*none/.test(r), "regra esconde .product-price em " + f + ": " + r.trim());
    }
  }
});
