import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig({
  plugins: [react()],
  root: "src/ui",
  base: "./",
  build: {
    outDir: "../../public",
    emptyOutDir: true,
    rollupOptions: {
      input: {
        main: "index.html"
      }
    }
  },
  server: {
    port: 3021,
    proxy: {
      "/api": {
        target: "http://127.0.0.1:3020",
        changeOrigin: true
      }
    }
  }
});