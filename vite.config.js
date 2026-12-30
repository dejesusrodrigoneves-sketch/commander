import { defineConfig } from "vite";
import { cloudflare } from "@cloudflare/vite-plugin";

// O runtime Cloudflare (workerd nativo) crasha em CPUs sem AVX (ex.: Celeron E3300 —
// 0xC000001D) e derruba o dev com "write EOF" (rejeição órfã do miniflare ao escrever
// a config no pipe do workerd já morto). O plugin só é necessário no BUILD (deploy
// Pages, commit e51bb4c); no dev ele é opt-in via CF_DEV=1 (máquinas com AVX).
// Contrato travado por scripts/vite-config.test.mjs.
export default defineConfig(({ command }) => ({
  plugins: command === "build" || process.env.CF_DEV === "1" ? [cloudflare()] : [],
  build: { outDir: "dist" },
  server: {
    proxy: {
      // Em dev local, o frontend chama o backend Fastify na porta 3000
      "/api": { target: "http://localhost:3000", changeOrigin: true },
      "/privacidade": { target: "http://localhost:3000", changeOrigin: true }
    }
  }
}));