import { defineConfig } from "vite";
import { cloudflare } from "@cloudflare/vite-plugin";

export default defineConfig({
  plugins: [cloudflare()],
  build: { outDir: "dist" },
  server: {
    proxy: {
      // Em dev local, o frontend chama o backend Fastify na porta 3000
      "/api": { target: "http://localhost:3000", changeOrigin: true },
      "/privacidade": { target: "http://localhost:3000", changeOrigin: true }
    }
  }
});
