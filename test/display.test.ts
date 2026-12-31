// What the page loads and shows: its fonts are files of this site, never a font
// service's, and prices read "$" in any language, never "US$".
import { existsSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { localMoney } from "../src/lib/payments";
import { money } from "../src/lib/pricing";

const here = (path: string) => new URL(path, import.meta.url);
const read = (path: string) => readFileSync(here(path), "utf8");

describe("fonts", () => {
  it("are files of this site", () => {
    const css = read("../src/styles.css");
    const urls = [...css.matchAll(/@font-face\s*\{[^}]*?src:\s*([^;]+);/g)].flatMap((face) =>
      [...face[1].matchAll(/url\("?([^")]+)"?\)/g)].map((m) => m[1]),
    );
    expect(urls.length).toBeGreaterThanOrEqual(4);
    for (const url of urls) {
      expect(url).toMatch(/^\.\/assets\/fonts\/[a-z-]+\.woff2$/);
      expect(existsSync(here(`../src/${url.slice(2)}`))).toBe(true);
    }
    // Nothing in the stylesheet or the page names another site.
    expect(css).not.toMatch(/url\(\s*["']?(https?:)?\/\//);
    expect(read("../index.html")).not.toMatch(/(href|src)="(https?:)?\/\//);
  });

  it("are allowed from this site only", () => {
    expect(read("../vite.csp.ts")).toContain(`"font-src 'self'"`);
  });

  it("come with their licence", () => {
    expect(read("../src/assets/fonts/OFL.txt")).toContain("SIL Open Font License");
  });
});

describe("prices", () => {
  it("read $ in any language, never US$", () => {
    for (const locale of ["en-US", "en-GB", "en-NG", "en-IN", "en-CA", "fr-FR", "de-DE"]) {
      expect(money(4788, "USD", locale)).toContain("$");
      expect(money(4788, "USD", locale)).not.toContain("US");
      expect(localMoney("47.88", "USD", locale)).not.toContain("US");
    }
    expect(money(4788, "USD", "en-GB")).toBe("$47.88");
    expect(money(699, "USD", "en-NG")).toBe("$6.99");
  });
});
