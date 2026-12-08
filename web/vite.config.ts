import { defineConfig } from "vite";
import { resolve } from "node:path";

export default defineConfig({
  root: __dirname,
  base: "./",
  server: { port: 5174, strictPort: true, fs: { allow: [resolve(__dirname, "..")] }, proxy: { "/api": "http://127.0.0.1:4777" } },
  build: {
    outDir: resolve(__dirname, "dist"),
    emptyOutDir: true,
    rollupOptions: { input: { index: resolve(__dirname, "index.html"), karakterler: resolve(__dirname, "karakterler.html") } },
  },
});
