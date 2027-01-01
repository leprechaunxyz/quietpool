import { resolve } from "node:path";
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig(({ mode }) => ({
  base: process.env.VITE_BASE_PATH || (process.env.GITHUB_ACTIONS === "true" ? "/quietpool/" : "/"),
  plugins: [react()],
  resolve: mode === "e2e" ? {
    alias: [{
      find: "../fhe/adapter",
      replacement: resolve(process.cwd(), "test/e2e/fhe-adapter.ts")
    }]
  } : undefined,
  server: { host: "0.0.0.0" },
  build: { target: "es2022", assetsInlineLimit: 0 }
}));
