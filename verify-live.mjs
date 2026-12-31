#!/usr/bin/env node
// Checks that the live site serves exactly what this source builds, byte for
// byte: every file in dist/ against the same path on the site, then that the
// live page loads nothing this build didn't make.
//
//   npm ci && npm run build && npm run verify
//   npm run verify -- https://another-address-of-the-site
import { createHash } from "node:crypto";
import { readdir, readFile } from "node:fs/promises";
import { join, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";

const site = (process.argv[2] ?? "https://volatile-vpn.pages.dev").replace(/\/+$/, "");
const dist = fileURLToPath(new URL("./dist", import.meta.url));
// The host applies _headers as response headers; it's never served as a file.
const NOT_SERVED = new Set(["_headers"]);

async function list(dir) {
  const out = [];
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) out.push(...(await list(path)));
    else out.push(relative(dist, path).split(sep).join("/"));
  }
  return out;
}

const sha256 = (bytes) => createHash("sha256").update(bytes).digest("hex");

async function served(path) {
  // The page itself is served at the site's root.
  const res = await fetch(`${site}/${path === "index.html" ? "" : path}`, { cache: "no-store" });
  return res.ok ? Buffer.from(await res.arrayBuffer()) : null;
}

let files;
try {
  files = (await list(dist)).filter((p) => !NOT_SERVED.has(p)).sort();
} catch {
  console.error("There's no dist/ folder yet: run `npm ci && npm run build` first.");
  process.exit(2);
}

let differences = 0;
for (const path of files) {
  const ours = await readFile(join(dist, path));
  const theirs = await served(path);
  const verdict = theirs === null ? "MISSING" : sha256(theirs) === sha256(ours) ? "same" : "DIFFERS";
  if (verdict !== "same") differences++;
  console.log(`${verdict.padEnd(8)}${path}  sha256 ${sha256(ours).slice(0, 16)}`);
}

// Everything the live page loads must be one of the files above.
const page = (await served("index.html"))?.toString("utf8") ?? "";
for (const [, ref] of page.matchAll(/(?:src|href)="(?:\.\/|\/)?([^"#?]+)"/g)) {
  if (/^[a-z][a-z0-9+.-]*:/i.test(ref) || files.includes(ref)) continue;
  differences++;
  console.log(`UNKNOWN ${ref}: the live page loads it, but this build didn't make it`);
}

console.log(
  differences === 0
    ? `\nThe site at ${site} serves exactly this build: ${files.length} files, byte for byte.`
    : `\n${differences} difference(s): the site at ${site} doesn't match this build. Check that you built the version it runs.`,
);
process.exit(differences === 0 ? 0 : 1);
