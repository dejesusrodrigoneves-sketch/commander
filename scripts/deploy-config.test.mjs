import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(__dirname, "..");

test("railway.json fixa build/start/healthcheck do backend", () => {
  const raw = fs.readFileSync(path.join(root, "railway.json"), "utf8");
  const cfg = JSON.parse(raw);
  assert.ok(cfg.build.buildCommand.includes("npm ci --prefix server"));
  assert.ok(cfg.deploy.startCommand.includes("node server/src/index.js"));
  assert.equal(cfg.deploy.healthcheckPath, "/api/health");
});

test("vite.config.js tem proxy /api para o backend local em dev", async () => {
  const mod = await import(pathToFileURL(path.join(root, "vite.config.js")).href);
  const cfg = typeof mod.default === "function" ? mod.default({ command: "serve", mode: "development" }) : mod.default;
  assert.ok(cfg.server && cfg.server.proxy, "server.proxy ausente");
  assert.ok(cfg.server.proxy["/api"], "proxy /api ausente");
  assert.ok(String(cfg.server.proxy["/api"].target).includes("localhost:3000"));
});

test(".env.example documenta VITE_API_URL com exemplo railway e segredos do backend", () => {
  const env = fs.readFileSync(path.join(root, ".env.example"), "utf8");
  assert.match(env, /VITE_API_URL=https:\/\/[^\s]*up\.railway\.app/);
  for (const v of ["DATABASE_URL", "SUPABASE_URL", "SUPABASE_SERVICE_ROLE_KEY", "ALLOWED_ORIGINS"]) {
    assert.ok(env.includes(v), v + " ausente em .env.example");
  }
});

test("DEPLOY.md existe na raiz com passo a passo de Railway e Pages", () => {
  const doc = fs.readFileSync(path.join(root, "DEPLOY.md"), "utf8");
  for (const term of ["Railway", "pages.dev", "VITE_API_URL", "ALLOWED_ORIGINS", "DATABASE_URL", "/api/health", "wrangler pages deploy", "SUPABASE_SERVICE_ROLE_KEY"]) {
    assert.ok(doc.includes(term), term + " ausente em DEPLOY.md");
  }
});

test("build da Railway usa Node 22+ (engines + .nvmrc)", () => {
  const rootPkg = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8"));
  const serverPkg = JSON.parse(fs.readFileSync(path.join(root, "server/package.json"), "utf8"));
  for (const [name, pkg] of [["raiz", rootPkg], ["server", serverPkg]]) {
    assert.ok(pkg.engines && pkg.engines.node, name + ": engines.node ausente");
    assert.ok(!/\d+/.exec(pkg.engines.node) || Number(/\d+/.exec(pkg.engines.node)[0]) >= 22, name + ": engines.node < 22 (" + pkg.engines.node + ")");
  }
  const nvmrc = fs.readFileSync(path.join(root, ".nvmrc"), "utf8").trim();
  assert.ok(Number(nvmrc) >= 22, ".nvmrc deve ser >= 22 (atual: " + nvmrc + ")");
});
