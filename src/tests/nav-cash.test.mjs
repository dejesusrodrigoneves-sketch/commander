import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

test("main.js liga o botão Ver faturamento (#btn-go-cash) à view de caixa", () => {
  const main = fs.readFileSync("src/js/main.js", "utf8");
  assert.match(main, /#btn-go-cash[\s\S]*?showView\("caixa"\)/);
});
