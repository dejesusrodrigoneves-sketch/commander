import { defineConfig } from "vite";

export default defineConfig({
  build: { outDir: "dist" },
  server: {
    proxy: {
      // Em dev local, o frontend chama o backend Fastify na porta 3000
      "/api": { target: "http://localhost:3000", changeOrigin: true },
      "/privacidade": { target: "http://localhost:3000", changeOrigin: true }
    }
  }
});
