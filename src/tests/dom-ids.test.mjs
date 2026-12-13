import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

// Guard estático: todo qs("#id") referenciado em src/js DEVE existir no index.html.
// Teria pego o crash do boot (caixa.js:142 — #import-file removido do HTML) na hora
// da edição, antes de o usuário abrir a tela. Limitação documentada: cobre seletores
// literais qs("#id"); seletores dinâmicos ficam para revisão de código.

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.join(__dirname, "..", "..");

function collectHtmlIds() {
  const html = fs.readFileSync(path.join(rootDir, "index.html"), "utf8");
  return new Set([...html.matchAll(/\bid="([^"]+)"/g)].map(m => m[1]));
}

function collectUsedIds() {
  const used = new Map(); // id -> [arquivo:linha]
  function walk(dir) {
    for (const f of fs.readdirSync(dir, { withFileTypes: true })) {
      const p = path.join(dir, f.name);
      if (f.isDirectory()) { walk(p); continue; }
      if (!f.name.endsWith(".js")) continue;
      const c = fs.readFileSync(p, "utf8");
      c.split("\n").forEach((l, i) => {
        for (const m of l.matchAll(/qs\("#([\w-]+)"\)/g)) {
          if (!used.has(m[1])) used.set(m[1], []);
          used.get(m[1]).push(path.relative(rootDir, p).replace(/\\/g, "/") + ":" + (i + 1));
        }
      });
    }
  }
  walk(path.join(rootDir, "src", "js"));
  return used;
}

test("todo qs('#id') do frontend existe no index.html", () => {
  const htmlIds = collectHtmlIds();
  const used = collectUsedIds();
  const orphans = [];
  for (const [id, locs] of [...used.entries()].sort()) {
    if (!htmlIds.has(id)) {
      orphans.push("#" + id + "  ←  " + locs.slice(0, 3).join(", "));
    }
  }
  assert.deepEqual(orphans, [], "IDs órfãos (referenciados no JS, ausentes no index.html):\n" + orphans.join("\n"));
});
