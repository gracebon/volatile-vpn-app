// The installable app: the manifest and icons a browser needs to install it,
// and a service worker that keeps only the app's own files and is the same for
// the same build (so `npm run verify` can still check the live site).
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { precacheList, serviceWorkerSource } from "../vite.pwa";

const here = (path: string) => new URL(path, import.meta.url);
const pngSize = (path: string) => {
  const png = readFileSync(here(path));
  return [png.readUInt32BE(16), png.readUInt32BE(20)];
};

describe("the service worker", () => {
  const files = [
    { path: "index.html", content: "<html>" },
    { path: "assets/index-a1.js", content: "app" },
    { path: "_headers", content: "/*" },
    { path: "sw.js", content: "old worker" },
    { path: "icon-192.png", content: "png" },
    { path: "og.png", content: "link preview" },
    { path: "robots.txt", content: "User-agent: *" },
  ];

  it("keeps every file of the build, the page at its own address, and not the host's rules, itself or what only other sites read", () => {
    expect(precacheList(files.map((f) => f.path))).toEqual(["./", "./assets/index-a1.js", "./icon-192.png"]);
  });

  it("is the same for the same build, and changes version when any file changes", () => {
    const a = serviceWorkerSource(files);
    expect(serviceWorkerSource([...files].reverse())).toBe(a);
    const b = serviceWorkerSource(files.map((f) => (f.path === "index.html" ? { ...f, content: "<html>2" } : f)));
    const version = (source: string) => /const VERSION = "([0-9a-f]{16})"/.exec(source)?.[1];
    expect(version(a)).toBeTruthy();
    expect(version(b)).not.toBe(version(a));
  });

  it("leaves our servers and other sites alone, and never stores anything but its own files", () => {
    const source = serviceWorkerSource(files);
    expect(source).toContain('request.method !== "GET" || url.origin !== self.location.origin');
    expect(source).not.toMatch(/cache\.put|https?:\/\//);
  });
});

describe("installing the app", () => {
  const manifest = JSON.parse(readFileSync(here("../public/manifest.webmanifest"), "utf8"));

  it("has a manifest a browser can install from", () => {
    expect(manifest).toMatchObject({ name: "Volatile VPN", start_url: "/", scope: "/", display: "standalone" });
    for (const icon of manifest.icons) {
      const [w, h] = pngSize(`../public${icon.src}`);
      expect(`${w}x${h}`, icon.src).toBe(icon.sizes);
    }
    const purposes = (size: string) => manifest.icons.filter((i: { sizes: string }) => i.sizes === size).map((i: { purpose: string }) => i.purpose);
    expect(purposes("512x512").sort()).toEqual(["any", "maskable"]);
  });

  it("is linked from the page, with room for notches, and allowed by the page's security policy", () => {
    const html = readFileSync(here("../index.html"), "utf8");
    expect(html).toContain('<link rel="manifest" href="/manifest.webmanifest" />');
    expect(html).toContain("viewport-fit=cover");
    expect(html).toContain('name="theme-color"');
    const csp = readFileSync(here("../vite.csp.ts"), "utf8");
    expect(csp).toContain(`"manifest-src 'self'"`);
    expect(csp).toContain(`"worker-src 'self'"`);
    expect(readFileSync(here("../public/_headers"), "utf8")).toMatch(/\/sw\.js\n {2}Cache-Control: no-cache/);
  });
});
