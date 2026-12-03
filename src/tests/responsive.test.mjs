import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
const css=fs.readFileSync(new URL("../styles/style.css",import.meta.url),"utf8");
test("CSS cobre celular pequeno, tablet e desktop largo",()=>{
 for(const query of ["max-width: 360px","max-width: 768px","min-width: 1280px"]) assert.ok(css.includes(query),query);
});
test("controles novos e estados de toque/erro têm estilo",()=>{
 for(const selector of [".cash-summary",".table-open",".product-thumb",".modal-open","#toast.error","focus-visible"]) assert.ok(css.includes(selector),selector);
});
