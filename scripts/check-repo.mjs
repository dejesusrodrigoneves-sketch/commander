import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const SECRET_PATTERN = /(eyJ[A-Za-z0-9_-]{10,}|supabase\.co|postgres(ql)?:\/\/|service_role)/i;

export function gitRepoReady(cwd) {
  try {
    execFileSync("git", ["rev-parse", "--is-inside-work-tree"], { cwd, encoding: "utf8", stdio: "pipe" });
    return true;
  } catch {
    return false;
  }
}

export function gitTrackedFiles(cwd) {
  try {
    return execFileSync("git", ["ls-files"], { cwd, encoding: "utf8", stdio: "pipe" })
      .split(/\r?\n/).filter(Boolean);
  } catch {
    return null;
  }
}

export function envIsTracked(cwd) {
  const files = gitTrackedFiles(cwd);
  if (files === null) return false;
  return files.some(f => f === ".env" || f.endsWith("/.env"));
}

export function gitignoreProtects(cwd) {
  const file = path.join(cwd, ".gitignore");
  if (!fs.existsSync(file)) return false;
  const lines = fs.readFileSync(file, "utf8").split(/\r?\n/).map(l => l.trim()).filter(Boolean);
  return [".env", "node_modules/", "dist/", ".superpowers/"].every(e => lines.includes(e));
}

export function exampleHasSecretValues(cwd) {
  const file = path.join(cwd, ".env.example");
  if (!fs.existsSync(file)) return true;
  const lines = fs.readFileSync(file, "utf8").split(/\r?\n/)
    .map(l => l.trim()).filter(l => l && !l.startsWith("#"));
  if (lines.length === 0) return true;
  return lines.some(l => {
    const eq = l.indexOf("=");
    if (eq === -1) return false;
    return SECRET_PATTERN.test(l);
  });
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const problems = [];
  if (!gitignoreProtects(root0())) problems.push(".gitignore incompleto");
  if (!gitRepoReady(root0())) problems.push("git nao inicializado");
  else if (envIsTracked(root0())) problems.push(".env rastreado pelo git");
  if (exampleHasSecretValues(root0())) problems.push(".env.example ausente/vazio/com segredo");
  if (problems.length) {
    console.error("FAIL: " + problems.join("; "));
    process.exit(1);
  }
  console.log("OK: repositorio integro, sem segredos rastreados");
}
function root0() { return process.cwd(); }
