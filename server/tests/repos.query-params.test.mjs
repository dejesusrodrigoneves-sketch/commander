import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

// Guard de regressão: toda query ESTÁTICA de repositories/index.js deve ter
// exatamente a mesma quantidade de placeholders ($N) e de parâmetros no array.
// Teria pego o 08P01 ("supplies 2 parameters, but prepared statement requires 1")
// de orders.totalsByPayment antes de chegar ao usuário. Builders dinâmicos
// (padrão params.push / concatenação) ficam cobertos por auditoria manual.

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoPath = path.join(__dirname, "..", "src", "repositories", "index.js");

function splitTopLevel(s) {
  // separa por vírgulas fora de parênteses
  const parts = [];
  let depth = 0, cur = "";
  for (const ch of s) {
    if (ch === "(") depth++;
    if (ch === ")") depth--;
    if (ch === "," && depth === 0) { parts.push(cur); cur = ""; continue; }
    cur += ch;
  }
  if (cur.trim()) parts.push(cur);
  return parts.map(p => p.trim()).filter(p => p.length > 0);
}

test("queries estáticas do repositório: placeholders == parâmetros", () => {
  const src = fs.readFileSync(repoPath, "utf8");
  const lines = src.split("\n");
  const mismatches = [];
  let currentFn = "";

  for (let i = 0; i < lines.length; i++) {
    const l = lines[i];
    const fnMatch = l.match(/^\s{4,8}(\w+):/);
    if (fnMatch) currentFn = fnMatch[1];

    if (!/db\.query\(/.test(l)) continue;

    // coleta o bloco da chamada (até fechar o parêntese da query)
    let block = l;
    let j = i;
    while (j < Math.min(lines.length - 1, i + 8)) {
      if (/^\s*\),?\s*$/.test(lines[j + 1]) && j > i) { break; }
      j++;
      block += "\n" + lines[j];
      if (/^\s*\),?\s*$/.test(lines[j])) break;
    }

    // builders dinâmicos (params.push etc.) não são verificáveis estaticamente aqui
    if (/params\.push|clauses\.push|sets\.push|\+ where|\+ sets\.join/.test(block)) continue;

    // SQL = primeira string dupla do bloco
    const sqlMatch = block.match(/"((?:[^"\\]|\\.)*)"/);
    if (!sqlMatch) continue;
    const placeholders = new Set(sqlMatch[1].match(/\$\d+/g) || []);

    // array de params = último [...] do bloco
    const arrMatch = block.match(/\[([^\[\]]*)\]\s*,?\s*\)?\s*;?\s*$/m);
    if (!arrMatch) continue; // query sem array literal (ex.: variável) → auditoria manual
    const params = splitTopLevel(arrMatch[1]);

    if (placeholders.size !== params.length) {
      mismatches.push(
        currentFn + " (linha " + (i + 1) + "): placeholders=" + JSON.stringify([...placeholders]) +
        " (" + placeholders.size + ") vs params=" + params.length + " [" + arrMatch[1].slice(0, 60) + "]"
      );
    }
  }

  assert.deepEqual(mismatches, [], "Divergências placeholders×params em repositories/index.js:\n" + mismatches.join("\n"));
});
