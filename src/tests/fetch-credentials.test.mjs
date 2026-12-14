import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

// Guard: todo arquivo de src/js que faz fetch( deve enviar credentials:"include".
// Produção é cross-site (workers.dev → railway.app): sem a opção, o default
// "same-origin" NÃO envia o cookie de sessão → 401 "Sessão não encontrada"
// nas 4 chamadas do loadInitialData (incidente 2026-12-14).
// Escopo: apenas src/js (fonte nossa); a ponte file:// do index.html não é scanneada.

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const srcDir = path.join(__dirname, "..", "js");

test("todo fetch( em src/js envia credentials:\"include\"", () => {
  const offenders = [];
  function walk(dir) {
    for (const f of fs.readdirSync(dir, { withFileTypes: true })) {
      const p = path.join(dir, f.name);
      if (f.isDirectory()) { walk(p); continue; }
      if (!f.name.endsWith(".js")) continue;
      const c = fs.readFileSync(p, "utf8");
      if (/fetch\(/.test(c) && !/credentials:\s*"include"/.test(c)) {
        offenders.push(path.relative(srcDir, p).replace(/\\/g, "/"));
      }
    }
  }
  walk(srcDir);
  assert.deepEqual(offenders, [], "Arquivos com fetch( sem credentials:\"include\":\n" + offenders.join("\n"));
});
