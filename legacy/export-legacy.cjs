// legacy/export-legacy.cjs — exportador de backup do legado (ponte de migração).
// RULING 2026-12-20: o diretório legacy/ estava AUSENTE na working tree;
// reconstruído minimamente a partir dos contratos existentes:
//   - scripts/legacy-bridge.test.mjs: default export com buildLegacyExport +
//     DEFAULT_BOOTSTRAP (12 produtos, 12 mesas);
//   - index.html (ponte file://): global window.downloadLegacyExport.
// Em Node: module.exports; no browser (script clássico): globals em window.
"use strict";

var DEFAULT_BOOTSTRAP = {
  categories: [
    { id: "cat-1", name: "Cervejas" },
    { id: "cat-2", name: "Drinks" },
    { id: "cat-3", name: "Porções" }
  ],
  products: [
    { id: "p-01", name: "Produto legado 1", price: 6, categoryId: "cat-2" },
    { id: "p-02", name: "Produto legado 2", price: 7, categoryId: "cat-3" },
    { id: "p-03", name: "Produto legado 3", price: 8, categoryId: "cat-1" },
    { id: "p-04", name: "Produto legado 4", price: 9, categoryId: "cat-2" },
    { id: "p-05", name: "Produto legado 5", price: 10, categoryId: "cat-3" },
    { id: "p-06", name: "Produto legado 6", price: 11, categoryId: "cat-1" },
    { id: "p-07", name: "Produto legado 7", price: 12, categoryId: "cat-2" },
    { id: "p-08", name: "Produto legado 8", price: 13, categoryId: "cat-3" },
    { id: "p-09", name: "Produto legado 9", price: 14, categoryId: "cat-1" },
    { id: "p-10", name: "Produto legado 10", price: 15, categoryId: "cat-2" },
    { id: "p-11", name: "Produto legado 11", price: 16, categoryId: "cat-3" },
    { id: "p-12", name: "Produto legado 12", price: 17, categoryId: "cat-1" }
  ],
  tables: [
    { id: "t-01", number: 1, label: "Mesa 1" },
    { id: "t-02", number: 2, label: "Mesa 2" },
    { id: "t-03", number: 3, label: "Mesa 3" },
    { id: "t-04", number: 4, label: "Mesa 4" },
    { id: "t-05", number: 5, label: "Mesa 5" },
    { id: "t-06", number: 6, label: "Mesa 6" },
    { id: "t-07", number: 7, label: "Mesa 7" },
    { id: "t-08", number: 8, label: "Mesa 8" },
    { id: "t-09", number: 9, label: "Mesa 9" },
    { id: "t-10", number: 10, label: "Mesa 10" },
    { id: "t-11", number: 11, label: "Mesa 11" },
    { id: "t-12", number: 12, label: "Mesa 12" }
  ]
};

function buildLegacyExport(existing, bootstrap) {
  var base = bootstrap || DEFAULT_BOOTSTRAP;
  var src = existing && typeof existing === "object" ? existing : {};
  return {
    exportedAt: new Date().toISOString(),
    source: src.source || (existing ? "legado" : "bootstrap"),
    data: {
      categories: src.categories && src.categories.length ? src.categories : base.categories,
      products: src.products && src.products.length ? src.products : base.products,
      tables: src.tables && src.tables.length ? src.tables : base.tables
    }
  };
}

function downloadLegacyExport() {
  var stored = null;
  try { stored = JSON.parse(localStorage.getItem("commander-legacy-export") || "null"); } catch (e) { stored = null; }
  var out = buildLegacyExport(stored, DEFAULT_BOOTSTRAP);
  var blob = new Blob([JSON.stringify(out, null, 2)], { type: "application/json" });
  var url = URL.createObjectURL(blob);
  var a = document.createElement("a");
  a.href = url;
  a.download = "commander-legacy-export.json";
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
  return out;
}

if (typeof module !== "undefined" && module.exports) {
  module.exports = {
    buildLegacyExport: buildLegacyExport,
    downloadLegacyExport: downloadLegacyExport,
    DEFAULT_BOOTSTRAP: DEFAULT_BOOTSTRAP
  };
}
if (typeof window !== "undefined") {
  window.downloadLegacyExport = downloadLegacyExport;
  window.buildLegacyExport = buildLegacyExport;
  window.DEFAULT_BOOTSTRAP = DEFAULT_BOOTSTRAP;
}
