(function (root, factory) {
  const api = factory();
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  root.buildLegacyExport = api.buildLegacyExport;
  root.downloadLegacyExport = api.downloadLegacyExport;
})(typeof self !== "undefined" ? self : globalThis, function () {
  "use strict";

  const STORAGE_KEY = "gestao-bar-v1";

  function normalizePayload(parsed, bootstrap) {
    if (parsed == null) {
      return {
        formatVersion: 1,
        source: STORAGE_KEY,
        exportedAt: new Date().toISOString(),
        data: {
          products: Array.isArray(bootstrap?.products) ? bootstrap.products : [],
          tables: Array.isArray(bootstrap?.tables) ? bootstrap.tables : [],
          history: Array.isArray(bootstrap?.history) ? bootstrap.history : []
        }
      };
    }
    if (
      typeof parsed !== "object" ||
      !Array.isArray(parsed.products) ||
      !Array.isArray(parsed.tables) ||
      !Array.isArray(parsed.history)
    ) {
      throw new Error("Payload legado invalido: products/tables/history devem ser arrays");
    }
    return {
      formatVersion: 1,
      source: STORAGE_KEY,
      exportedAt: new Date().toISOString(),
      data: { products: parsed.products, tables: parsed.tables, history: parsed.history }
    };
  }

  function buildLegacyExport(raw, bootstrap) {
    if (raw == null || raw === "") return normalizePayload(null, bootstrap);
    let parsed;
    try {
      parsed = JSON.parse(raw);
    } catch {
      throw new Error("Conteudo do localStorage nao e JSON valido");
    }
    return normalizePayload(parsed, bootstrap);
  }

  function downloadLegacyExport() {
    const raw = (typeof localStorage !== "undefined") ? localStorage.getItem(STORAGE_KEY) : null;
    const bootstrap = {
      products: (typeof products !== "undefined") ? products : [],
      tables: (typeof tables !== "undefined") ? tables : [],
      history: (typeof history !== "undefined") ? history : []
    };
    const payload = buildLegacyExport(raw, bootstrap);
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "commander-legacy-export.json";
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 5000);
    return payload;
  }

  return { buildLegacyExport, downloadLegacyExport, STORAGE_KEY };
});
