import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

const theme = fs.readFileSync(new URL("../styles/theme.css", import.meta.url), "utf8");
const style = fs.readFileSync(new URL("../styles/style.css", import.meta.url), "utf8");
const css = theme + style;

test("theme.css é a fonte única dos breakpoints responsivos", () => {
  // breakpoints canônicos do tema
  for (const query of ["max-width: 1024px", "max-width: 760px", "max-width: 480px"]) {
    assert.ok(theme.includes(query), "theme.css sem " + query);
  }
  // o legado não deve mais ter media query de largura
  const legado = style.match(/@media\s*\((?:max|min)-width[^)]*\)/g) || [];
  assert.deepEqual(legado, [], "style.css ainda tem media query de largura: " + legado.join(", "));
});

test("controles novos e estados de toque/erro têm estilo", () => {
  for (const selector of [".cash-summary", ".table-open", ".product-thumb", ".modal-open", "#toast.error", "focus-visible"]) {
    assert.ok(css.includes(selector), selector);
  }
});
