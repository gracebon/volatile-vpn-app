// The tips beside labels and the FAQ they lead to come from one module, so they
// can be checked together: every tip's link lands on a real answer, and the
// words follow the site's rules.
import { describe, expect, it } from "vitest";
import { faqGroups, faqItems, faqTopic, HELP, type HelpTopic, TOP_QUESTIONS } from "../src/lib/help";

const items = faqItems(10);
const ids = items.map((i) => i.id);

describe("the FAQ", () => {
  it("gives every answer its own address", () => {
    expect(new Set(ids).size).toBe(ids.length);
    for (const id of ids) expect(id).toMatch(/^[a-z]+(-[a-z]+)*$/);
  });

  it("has an answer for every question it shows on the home page", () => {
    for (const id of TOP_QUESTIONS) expect(ids).toContain(id);
  });

  it("explains each of the four choices for a device", () => {
    const choices = items.find((i) => i.id === "device-choices")!.a;
    for (const word of ["Blocking", "Connection", "Servers", "Location"]) expect(choices).toContain(word);
  });

  it("covers what each device option means", () => {
    for (const id of ["shield", "family", "blocked-network", "double-vpn", "location", "kill-switch", "split-tunnelling", "new-setup"]) {
      expect(ids).toContain(id);
    }
  });

  it("says how many devices a plan covers once prices are known", () => {
    const devices = (n: number | null) => faqGroups(n).flatMap((g) => g.items).find((i) => i.id === "devices")!.a;
    expect(devices(10)).toContain("up to 10 devices");
    expect(devices(null)).toContain("several");
  });
});

describe("the tips", () => {
  const topics = Object.keys(HELP) as HelpTopic[];

  it("each lead to a real FAQ answer", () => {
    for (const t of topics) expect(ids).toContain(HELP[t].faq);
  });

  it("stay short enough to read at a glance", () => {
    for (const t of topics) {
      expect(HELP[t].tip.length).toBeLessThanOrEqual(260);
      expect(HELP[t].tip.split(/(?<=[.!?])\s/).length).toBeLessThanOrEqual(3);
    }
  });

  it("use the site's plain style: no long dashes anywhere", () => {
    const all = [...topics.map((t) => HELP[t].tip), ...items.flatMap((i) => [i.q, i.a])].join("\n");
    expect(all).not.toMatch(/[\u2013\u2014]/);
  });
});

describe("FAQ addresses", () => {
  it("open the whole list, or one answer", () => {
    expect(faqTopic("/faq")).toBeNull();
    expect(faqTopic("/faq/double-vpn")).toBe("double-vpn");
    expect(faqTopic("/terms")).toBeUndefined();
    expect(faqTopic("/faqs")).toBeUndefined();
  });
});
