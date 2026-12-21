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

test("painel superadmin tem regras responsivas nos breakpoints do tema", () => {
  // E1 da spec 2026-12-14-responsividade: as classes do superadmin não tinham
  // NENHUMA regra em @media — em 480px a tabela de Logs cortava colunas.
  for (const sel of [".panel-sup", ".sup-row", ".audit-table", ".usuario-logado"]) {
    assert.ok(css.includes(sel), "classe ausente no CSS: " + sel);
  }
  // 760: sup-row empilha (coluna) e botões com área de toque
  assert.ok(css.includes(".sup-row { flex-direction: column"), "sup-row sem coluna em mobile");
  assert.ok(css.includes(".sup-row .btn { min-height: 44px; }"), "botões sup-row sem min-height 44px");
  // 760: usuario-logado alinhado à direita
  assert.ok(css.includes(".usuario-logado { justify-self: end; }"), "usuario-logado sem alinhamento no 760");
  // 480: padding menor nos painéis
  assert.ok(css.includes(".panel-sup h3, .sup-row { padding: 10px 12px; }"), "padding 480 ausente");
});

test("usuario-logado é badge pill (verde, borda pontilhada preta, texto branco)", () => {
  // Pedido do usuário: espelhar o símbolo "C" (verde/borda preta/texto branco)
  const rules = theme.match(/\.usuario-logado\s*{[^}]*}/g) || [];
  const body = rules.find(r => r.includes("background")) || rules[0] || "";
  assert.match(body, /background:\s*var\(--forest\)/, "fundo verde ausente");
  assert.match(body, /border:\s*2px dashed #000/, "borda pontilhada preta ausente");
  assert.match(body, /color:\s*var\(--paper\)/, "texto branco ausente");
  assert.match(body, /border-radius:\s*var\(--radius-pill\)/, "formato pill ausente");
});

test("tabela de logs tem wrapper de scroll horizontal (sem cortar colunas)", () => {
  const html = fs.readFileSync(new URL("../../index.html", import.meta.url), "utf8");
  assert.ok(html.includes('class="table-scroll"'), "wrapper .table-scroll ausente no index.html");
  assert.ok(css.includes(".panel-sup .table-scroll { overflow-x: auto; }"), "scroll do wrapper ausente no CSS");
});

test("CSS morto .superadmin-grid foi removido (wrapper não existe mais no HTML)", () => {
  const html = fs.readFileSync(new URL("../../index.html", import.meta.url), "utf8");
  assert.ok(!html.includes("superadmin-grid"), "index.html ainda referencia o wrapper removido");
  assert.ok(!css.includes(".superadmin-grid"), "CSS morto .superadmin-grid ainda presente");
});

test("overlay pix segue os breakpoints do tema (spec pix-avulsa §8)", () => {
  assert.ok(css.includes(".pix-overlay { position: fixed"), "base pix-overlay ausente");
  assert.ok(css.includes(".pix-modal { width: 100%; max-height: 100dvh;"), "sheet mobile (760) ausente");
  assert.ok(css.includes(".pix-actions { flex-direction: column;"), "stack 480 ausente");
  assert.ok(css.includes("#pix-qr-img { max-width: 280px;"), "slot QR sem tamanho desktop");
  assert.ok(css.includes(".pix-actions .btn { min-height: 44px;"), "botões sem alvo de toque");
  assert.ok(style.includes(".billing-cob-row"), "linha de cobrança sem estilo de botão");
});
