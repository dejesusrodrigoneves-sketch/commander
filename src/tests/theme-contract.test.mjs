import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

const theme = fs.readFileSync("src/styles/theme.css", "utf8");
const style = fs.readFileSync("src/styles/style.css", "utf8");

test("theme.css é a única fonte de regras responsivas de largura", () => {
  const mediaLargura = style.match(/@media\s*\((?:max|min)-width[^)]*\)/g) || [];
  assert.deepEqual(mediaLargura, [], "style.css ainda tem media query de largura: " + mediaLargura.join(", "));
});

test("theme.css mantém os breakpoints canônicos 1024 / 760 / 480", () => {
  for (const bp of ["1024px", "760px", "480px"]) {
    assert.ok(theme.includes("@media (max-width: " + bp + ")"), "falta breakpoint " + bp);
  }
});

test("regras migradas do legado estão no theme.css", () => {
  for (const sel of [".overlay", ".modal", ".cash-summary", ".cash-forms", ".inline-form", ".category-admin-row", ".product-actions"]) {
    assert.ok(theme.includes(sel), "seletor ausente no theme.css: " + sel);
  }
  // cash-summary responsivo
  assert.match(theme, /\.cash-summary\s*\{[^}]*grid-template-columns:\s*repeat\(2/);
  assert.match(theme, /\.cash-summary\s*\{[^}]*grid-template-columns:\s*1fr/);
});

test("nenhuma regra esconde o preço do produto", () => {
  for (const css of [theme, style]) {
    const regras = css.match(/[^{}]*\.product-price[^{}]*\{[^}]*\}/g) || [];
    for (const r of regras) assert.ok(!/display\s*:\s*none/.test(r), "preço escondido: " + r.trim());
  }
});

test("a sidebar de categorias não vira faixa de chips (regressão do print mobile)", () => {
  assert.ok(!/\.category-panel\s*\{[^}]*overflow-x:\s*auto/.test(theme), ".category-panel com overflow-x:auto (faixa de chips)");
  assert.ok(!/\.category-panel button\s*\{/.test(theme), "regra genérica .category-panel button vazando para os .icon-btn");
});

test("sidebar e painel de produtos são superfícies (card)", () => {
  assert.match(theme, /\.category-panel\s*\{[^}]*background:/);
  assert.match(theme, /\.catalog-panel\s*\{[^}]*background:/);
  assert.match(theme, /\.add-category\s*\{[^}]*width:\s*100%/);
  assert.match(theme, /\.add-category\s*\{[^}]*border:/);
});
