import { fileURLToPath } from "node:url";
import { defineConfig, loadEnv } from "vite";
import { contentSecurityPolicy, originsFor } from "./vite.csp.ts";
import { serviceWorker } from "./vite.pwa.ts";

const here = (path: string) => fileURLToPath(new URL(path, import.meta.url));

export default defineConfig(({ command, mode }) => {
  const origins = originsFor(mode, loadEnv(mode, here("."), "VITE_"));
  if (command === "build" && origins.length === 0) {
    throw new Error("Set VITE_SUPABASE_URL and VITE_SUPABASE_PUBLISHABLE_KEY first (see apps/web/.env.example).");
  }
  return {
    // Pinned, so files outside this folder (the control plane's modules the
    // tests import) never pick up some other tsconfig.json further up the tree.
    tsconfig: here("tsconfig.json"),
    // Relative asset paths: the build works from any static host or sub-path.
    base: "./",
    plugins: [contentSecurityPolicy(origins), serviceWorker()],
    build: { target: "es2022" },
    server: { host: "127.0.0.1", port: 5173 },
    preview: { host: "127.0.0.1", port: 4173 },
    test: {
      include: ["test/**/*.test.ts"],
      environment: "node",
      // Lets code written for Deno import the blind-RSA library from node_modules.
      alias: [
        {
          find: /^npm:@cloudflare\/blindrsa-ts@0\.4\.6$/,
          replacement: here("node_modules/@cloudflare/blindrsa-ts/lib/src/index.js"),
        },
      ],
    },
  };
});
