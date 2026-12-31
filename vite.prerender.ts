import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { build, type Plugin } from "vite";

// Renders the landing page into dist/index.html once the client build is written,
// before the service worker lists the files (keep this plugin before it). The
// render is deterministic (no dates, ids or random values), so the public build
// still matches the live site byte for byte. theme.js hides the copy on every
// other route, so they never flash it.
export function prerender(): Plugin {
  let root = "", outDir = "", mode = "production";
  return {
    name: "vvpn-prerender",
    apply: "build",
    configResolved(config) {
      root = config.root;
      outDir = resolve(config.root, config.build.outDir);
      mode = config.mode;
    },
    async closeBundle() {
      // Inside node_modules, so the bundle's bare imports (react) resolve.
      const tmp = mkdtempSync(join(root, "node_modules", ".vvpn-prerender-"));
      try {
        await build({
          configFile: false, root, mode, logLevel: "warn",
          build: { ssr: "src/prerender.tsx", outDir: tmp, emptyOutDir: true, rollupOptions: { output: { entryFileNames: "prerender.mjs" } } },
        });
        const { render } = await import(pathToFileURL(join(tmp, "prerender.mjs")).href);
        const file = join(outDir, "index.html");
        const page = readFileSync(file, "utf8");
        const slot = '<div id="root"></div>';
        if (!page.includes(slot)) throw new Error("index.html has no empty #root to fill");
        writeFileSync(file, page.replace(slot, `<div id="root" data-prerendered="">${render()}</div>`));
      } finally {
        rmSync(tmp, { recursive: true, force: true });
      }
    },
  };
}
