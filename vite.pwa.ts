// The installable app's service worker, written after each build. It keeps a
// copy of that build's own files, so the app opens without a connection, and
// leaves every other request alone: calls to our servers and to other sites
// always go to the network and are never stored. The same build always writes
// the same worker, so it's checked by `npm run verify` like any other file.
import { createHash } from "node:crypto";
import { readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { join, relative, resolve, sep } from "node:path";
import type { Plugin } from "vite";

export const WORKER = "sw.js";
/**
 * Served but never kept: the host's header rules, the worker itself, and what only other
 * sites read (the link preview's picture and the crawler rules), which the app never opens.
 */
const SKIP = new Set(["_headers", WORKER, "og.png", "robots.txt"]);

const sha256 = (data: Buffer | string) => createHash("sha256").update(data).digest("hex");

/** What the worker keeps: every file of the build, the page itself at its own address. */
export function precacheList(paths: string[]): string[] {
  return paths
    .filter((p) => !SKIP.has(p))
    .map((p) => (p === "index.html" ? "./" : `./${p}`))
    .sort();
}

/** The worker for these files. Its version changes whenever any file does. */
export function serviceWorkerSource(files: { path: string; content: Buffer | string }[]): string {
  const kept = files.filter((f) => !SKIP.has(f.path)).sort((a, b) => (a.path < b.path ? -1 : 1));
  const version = sha256(kept.map((f) => `${f.path}\n${sha256(f.content)}`).join("\n")).slice(0, 16);
  const list = precacheList(kept.map((f) => f.path));
  return `// Volatile VPN's service worker. It keeps this version's own files so the app
// opens offline, and leaves every other request alone: calls to our servers
// and to other sites always go to the network and are never stored.
const VERSION = ${JSON.stringify(version)};
const FILES = ${JSON.stringify(list)};
const CACHE = "vvpn-" + VERSION;
const PAGE = new URL("./", self.registration.scope).href;

self.addEventListener("install", (event) => {
  event.waitUntil(caches.open(CACHE).then((cache) => cache.addAll(FILES)));
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith("vvpn-") && k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

// The page sends this when someone chooses to load the new version.
self.addEventListener("message", (event) => {
  if (event.data === "skip-waiting") self.skipWaiting();
});

self.addEventListener("fetch", (event) => {
  const request = event.request;
  const url = new URL(request.url);
  // Only this site's own files, and only reads: nothing else is touched.
  if (request.method !== "GET" || url.origin !== self.location.origin) return;
  if (request.mode === "navigate") {
    // The page: the network first, so a new version shows at once; the kept copy offline.
    event.respondWith(fetch(request).catch(() => caches.match(PAGE)));
    return;
  }
  event.respondWith(caches.match(request).then((kept) => kept || fetch(request)));
});
`;
}

function filesIn(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? filesIn(path) : [path];
  });
}

/** Writes `sw.js` into the build output once everything else, the public files included, is there. */
export function serviceWorker(): Plugin {
  let outDir = "";
  return {
    name: "vvpn-service-worker",
    apply: "build",
    configResolved(config) {
      outDir = resolve(config.root, config.build.outDir);
    },
    closeBundle() {
      const files = filesIn(outDir).map((path) => ({
        path: relative(outDir, path).split(sep).join("/"),
        content: readFileSync(path),
      }));
      writeFileSync(join(outDir, WORKER), serviceWorkerSource(files));
    },
  };
}
