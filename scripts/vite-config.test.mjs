// Fix 2026-12-28 (vite dev "write EOF"): o plugin Cloudflare só pode entrar no
// BUILD (deploy Pages, commit e51bb4c) ou com CF_DEV=1 explícito. No dev (serve),
// o workerd nativo crasha em CPUs sem AVX (0xC000001D — Celeron E3300) e derruba
// o Vite com "write EOF" (rejeição órfã do miniflare: once(stdin,"finish")).
// Este teste trava o contrato do config para a regressão não reintroduzir o bug.
import { test } from "node:test";
import assert from "node:assert/strict";
import configExport from "../vite.config.js";

// defineConfig é identidade: o export pode ser função ({command, mode}) => config
// (forma nova) ou o config objeto direto (forma antiga — o teste cobre as duas).
function load({ command = "serve", cfDev } = {}) {
  const prev = process.env.CF_DEV;
  if (cfDev === undefined) delete process.env.CF_DEV; else process.env.CF_DEV = cfDev;
  try {
    return typeof configExport === "function"
      ? configExport({ command, mode: "development" })
      : configExport;
  } finally {
    if (prev === undefined) delete process.env.CF_DEV; else process.env.CF_DEV = prev;
  }
}

test("dev (serve): plugin Cloudflare OFF — workerd crasha em CPUs sem AVX", () => {
  const cfg = load({ command: "serve" });
  assert.equal(cfg.plugins.length, 0, "dev não pode carregar o plugin Cloudflare (write EOF)");
});

test("build: plugin Cloudflare ON — deploy Pages precisa dele (fix e51bb4c)", () => {
  const cfg = load({ command: "build" });
  assert.equal(cfg.plugins.length, 1, "build precisa do plugin Cloudflare");
});

test("dev com CF_DEV=1: plugin ON (opt-in para máquinas com AVX)", () => {
  const cfg = load({ command: "serve", cfDev: "1" });
  assert.equal(cfg.plugins.length, 1);
});

test("proxy /api e /privacidade preservados (front em localhost depende deles)", () => {
  for (const command of ["serve", "build"]) {
    const cfg = load({ command });
    assert.ok(cfg.server?.proxy?.["/api"], "proxy /api ausente em " + command);
    assert.ok(cfg.server?.proxy?.["/privacidade"], "proxy /privacidade ausente em " + command);
    assert.ok(String(cfg.server.proxy["/api"].target).includes("localhost:3000"), "target do proxy mudou");
  }
});

test("outDir do build permanece dist", () => {
  const cfg = load({ command: "build" });
  assert.equal(cfg.build.outDir, "dist");
});