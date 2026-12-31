import { describe, expect, it } from "vitest";
import { accountLabel, accountNumber, formatKey, isKeyAccount, keyCredentials, keyMatches, normalizeKey } from "../src/lib/accountKey";

const KEY = "482139075512664073192085";

describe("account keys", () => {
  it("take the 24 digits however they're typed or pasted, and nothing else", () => {
    expect(normalizeKey("4821 3907 5512 6640 7319 2085")).toBe(KEY);
    expect(normalizeKey("4821-3907-5512-6640-7319-2085\n")).toBe(KEY);
    expect(normalizeKey("4821 3907 5512 6640 7319 208")).toBeNull();
    expect(normalizeKey("4821 3907 5512 6640 7319 208a")).toBeNull();
    expect(formatKey(KEY)).toBe("4821 3907 5512 6640 7319 2085");
  });

  it("sign in as <8 digits>@account.invalid, with the other 16 as the password (as the server makes them)", () => {
    expect(keyCredentials(formatKey(KEY))).toEqual({ email: "48213907@account.invalid", password: "5512664073192085" });
    expect(keyCredentials("12345")).toBeNull();
  });

  it("name a key account by its number, and an email account by its email", () => {
    expect(isKeyAccount("48213907@account.invalid")).toBe(true);
    expect(isKeyAccount("someone@example.org")).toBe(false);
    expect(accountNumber("48213907@account.invalid")).toBe("4821 3907");
    expect(accountLabel("48213907@account.invalid")).toBe("Account 4821 3907");
    expect(accountLabel("someone@example.org")).toBe("someone@example.org");
  });

  it("confirm a key typed again only against its own account", () => {
    expect(keyMatches(formatKey(KEY), "48213907@account.invalid")).toBe(true);
    expect(keyMatches(formatKey(KEY), "48213908@account.invalid")).toBe(false);
    expect(keyMatches("not a key", "48213907@account.invalid")).toBe(false);
  });
});

describe("the sign-up puzzle", () => {
  it("finds a nonce whose hash starts with the zero bits asked for", async () => {
    const { solvePuzzle } = await import("../src/lib/accountKey");
    const challenge = "ab".repeat(32);
    const nonce = await solvePuzzle(challenge, 10);
    const hash = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`${challenge}:${nonce}`)));
    expect(hash[0]).toBe(0);
    expect(hash[1] >> 6).toBe(0);
  });
});
