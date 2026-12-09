import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { resolve } from "node:path";

// The browser talks to the API through this same-origin proxy, so no API URL or credentials reach the frontend.
const apiTarget = process.env.API_PROXY_TARGET ?? "http://127.0.0.1:3000";

export default defineConfig({
  plugins: [react()],
  server: {
    host: process.env.WEB_HOST ?? "127.0.0.1",
    port: 5173,
    strictPort: true,
    allowedHosts: (process.env.WEB_ALLOWED_HOSTS ?? "localhost,127.0.0.1").split(","),
    // Run artefacts and the local DB change constantly; watching them would reload the Studio mid-run.
    watch: { ignored: ["**/artifacts/**", "**/.local/**", "**/test-results/**", "**/playwright-report/**", "**/tests/**", "**/src/execution/runner/**"] },
    proxy: {
      "/api": { target: apiTarget, changeOrigin: false },
      "/health": { target: apiTarget }
    }
  },
  build: {
    outDir: "dist",
    rollupOptions: {
      input: {
        studio: resolve(import.meta.dirname, "index.html"),
        shop: resolve(import.meta.dirname, "shop/index.html"),
        presentation: resolve(import.meta.dirname, "presentation/index.html")
      }
    }
  }
});