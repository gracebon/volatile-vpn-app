// What other sites read from the page: the link preview that chat apps and social sites show
// when someone shares the site, its canonical address, and the rules for search engines. The
// site's address is a build setting, so moving to a new domain changes no file.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { DEFAULT_SITE_URL, readSiteUrl } from "../src/lib/config";

const here = (path: string) => new URL(path, import.meta.url);
const read = (path: string) => readFileSync(here(path), "utf8");
const html = read("../index.html");
const meta = (key: string) => new RegExp(`<meta (?:property|name)="${key}" content="([^"]*)" />`).exec(html)?.[1];

describe("the site's address", () => {
  it("is the current address until VITE_SITE_URL names another", () => {
    expect(readSiteUrl({})).toBe(DEFAULT_SITE_URL);
    expect(readSiteUrl({ VITE_SITE_URL: " " })).toBe(DEFAULT_SITE_URL);
    expect(readSiteUrl({ VITE_SITE_URL: "https://example.com/" })).toBe("https://example.com");
    expect(readSiteUrl({ VITE_SITE_URL: "https://example.com/vpn/" })).toBe("https://example.com/vpn");
  });

  it("must be a plain https address", () => {
    expect(() => readSiteUrl({ VITE_SITE_URL: "http://example.com" })).toThrow(/https/);
    expect(() => readSiteUrl({ VITE_SITE_URL: "example.com" })).toThrow(/VITE_SITE_URL/);
    expect(() => readSiteUrl({ VITE_SITE_URL: "https://example.com/?ref=1" })).toThrow(/VITE_SITE_URL/);
  });
});

describe("the link preview", () => {
  it("has a title, a description, the address and a large picture, all from the site's address", () => {
    expect(meta("og:title")).toBe(/<title>([^<]+)<\/title>/.exec(html)?.[1]);
    expect(meta("og:site_name")).toBe("Volatile VPN");
    expect(meta("og:description")?.length).toBeLessThanOrEqual(200);
    expect(meta("og:url")).toBe("%VITE_SITE_URL%/");
    expect(meta("og:image")).toBe("%VITE_SITE_URL%/og.png");
    expect(html).toContain('<link rel="canonical" href="%VITE_SITE_URL%/" />');
    expect(meta("twitter:card")).toBe("summary_large_image");
    expect(meta("og:image:alt")).toBeTruthy();
    expect(meta("twitter:image:alt")).toBe(meta("og:image:alt"));
  });

  it("has a picture of the size it states, small enough for every app", () => {
    const png = readFileSync(here("../public/og.png"));
    expect(png.subarray(1, 4).toString()).toBe("PNG");
    const size = [png.readUInt32BE(16), png.readUInt32BE(20)];
    expect(size).toEqual([1200, 630]);
    expect(size).toEqual([Number(meta("og:image:width")), Number(meta("og:image:height"))]);
    expect(meta("og:image:type")).toBe("image/png");
    expect(png.length).toBeLessThan(300 * 1024);
  });

  it("is written in the site's plain style: no long dashes", () => {
    const words = [...html.matchAll(/content="([^"]*)"/g)].map((m) => m[1]).join("\n");
    expect(words).not.toMatch(/[\u2013\u2014]/);
  });
});

describe("search engines", () => {
  it("may read the whole site", () => {
    expect(read("../public/robots.txt")).toMatch(/^User-agent: \*\nAllow: \/$/m);
  });
});
