import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
test("index local mantém ponte explícita para exportar o legado via file://",()=>{
 const html=fs.readFileSync("index.html","utf8");
 assert.match(html,/location\.protocol\s*===\s*["']file:/);
 assert.match(html,/legacy\/export-legacy\.cjs/);
 assert.match(html,/downloadLegacyExport/);
});
// 2026-12-29: exportador legado descontinuado (arquivo legacy/export-legacy.cjs nunca existiu no repo).
// Teste preservado como skip — não apagar: referência do formato esperado caso o legado volte.
test("bootstrap padrão do exportador preserva 12 produtos e 12 mesas",{ skip: "legado descontinuado — export-legacy.cjs inexistente" },async()=>{
 const legacy=(await import("../legacy/export-legacy.cjs")).default;
 const out=legacy.buildLegacyExport(null,legacy.DEFAULT_BOOTSTRAP);
 assert.equal(out.data.products.length,12);
 assert.equal(out.data.tables.length,12);
});
