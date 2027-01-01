import { describe, expect, it } from "vitest";
import { DIRECT, exitRoute, isWayInChoice, parseRelay } from "../src/lib/wayIn";

const FRA = { id: "fra-1", country_code: "DE", city: "Frankfurt", host: "203.0.113.10" };
const AMS = { id: "ams-1", country_code: "NL", city: "Amsterdam", host: "203.0.113.20" };
const relay = { port: 53017, entries: [FRA, AMS] };

describe("a Dedicated IP's way in", () => {
  it("comes in through the best shared server by default, on the Dedicated IP's relay port", () => {
    expect(exitRoute("198.51.100.50:51820", relay, undefined)).toEqual({ endpoint: "203.0.113.10:53017", via: FRA });
  });

  it("uses the shared server chosen, and the best one if that one is gone", () => {
    expect(exitRoute("198.51.100.50:51820", relay, "ams-1").endpoint).toBe("203.0.113.20:53017");
    expect(exitRoute("198.51.100.50:51820", relay, "lon-1").via).toEqual(FRA);
  });

  it("connects directly when asked to, or when no shared server can take it", () => {
    expect(exitRoute("198.51.100.50:51820", relay, DIRECT)).toEqual({ endpoint: "198.51.100.50:51820", via: null });
    expect(exitRoute("198.51.100.50:51820", undefined, undefined)).toEqual({ endpoint: "198.51.100.50:51820", via: null });
    expect(exitRoute("198.51.100.50:51820", { port: 53017, entries: [] }, undefined).via).toBeNull();
  });

  it("reads only well-formed relays: a port in range and servers with IPv4 addresses", () => {
    expect(parseRelay({ port: 53017, entries: [FRA, { ...AMS, city: null }] })).toEqual({
      port: 53017,
      entries: [FRA, { ...AMS, city: null }],
    });
    expect(parseRelay({ port: 52017, entries: [FRA] })).toBeNull();
    expect(parseRelay({ port: 53017.5, entries: [FRA] })).toBeNull();
    expect(parseRelay({ port: 53017, entries: [] })).toBeNull();
    expect(parseRelay({ port: 53017, entries: [{ ...FRA, host: "fra.example.net" }, { ...AMS, id: "AMS 1" }] })).toBeNull();
    expect(parseRelay({ port: 53017, entries: [{ ...FRA, host: "fra.example.net" }, AMS] })?.entries).toEqual([AMS]);
    expect(parseRelay(null)).toBeNull();
  });

  it("keeps only choices it knows", () => {
    expect([DIRECT, "fra-1", "", "FRA", "x".repeat(64), 7].map(isWayInChoice)).toEqual([true, true, false, false, false, false]);
  });
});
