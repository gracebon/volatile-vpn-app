import { describe, expect, it } from "vitest";
import { bankOffered, type BankOption, choicesFor, localAmount, paidOrderFrom, parsePaymentOptions } from "../src/lib/payments";

describe("localAmount: the browser's figure is the database's", () => {
  // The same cases the server's own tests check, so both sides agree to the unit.
  it.each([
    [699, "1612.37", "1", "11271"],
    [4788, "1600", "1", "76608"],
    [4788, "1600", "10", "76610"],
    [699, "1612.37", "0.5", "11270.5"],
    [1299, "0.92", "0.01", "11.96"],
    [7176, "1612.37", "100", "115800"],
    // 22.99 at 1612.37: the order of the database suite's bank transfer.
    [2299, "1612.37", "1", "37069"],
  ])("%i cents at %s, rounded up to %s: %s", (total, perUsd, roundTo, expected) => {
    expect(localAmount(total, perUsd, roundTo)).toBe(expected);
  });

  it("never rounds a figure floating point would push over a whole unit", () => {
    // 0.1 + 0.2 style traps: 1000 cents at 0.3 is exactly 3, not 3.0000000000000004 rounded up to 4.
    expect(localAmount(1000, "0.3", "1")).toBe("3");
    expect(localAmount(700, "1.1", "0.01")).toBe("7.7");
  });
});

describe("which browsers see the bank transfer", () => {
  const bank: BankOption = { currency: "XTS", perUsd: "1500", roundTo: "1", timeZones: ["Etc/Test"], regions: ["XT"] };

  it("those in a listed time zone, or with a language of a listed region", () => {
    expect(bankOffered(bank, { timeZone: "Etc/Test", regions: [] })).toBe(true);
    expect(bankOffered(bank, { timeZone: "Europe/Paris", regions: ["FR", "XT"] })).toBe(true);
    expect(bankOffered(bank, { timeZone: "Europe/Paris", regions: ["FR"] })).toBe(false);
    expect(bankOffered(bank, { timeZone: null, regions: [] })).toBe(false);
  });

  it("every browser when neither list is set", () => {
    expect(bankOffered({ ...bank, timeZones: [], regions: [] }, { timeZone: null, regions: [] })).toBe(true);
  });

  it("the bank transfer comes first where it's offered, then USDT on each network", () => {
    const options = parsePaymentOptions({
      open: true,
      bank: { currency: "XTS", per_usd: "1500", round_to: "1", time_zones: ["Etc/Test"], regions: [] },
      usdt: { networks: ["trc20", "bep20"] },
    });
    expect(choicesFor(options, { timeZone: "Etc/Test", regions: [] })).toEqual([
      { method: "bank", network: null },
      { method: "usdt", network: "trc20" },
      { method: "usdt", network: "bep20" },
    ]);
    expect(choicesFor(options, { timeZone: "Europe/Paris", regions: [] }).map((c) => c.method)).toEqual(["usdt", "usdt"]);
    expect(choicesFor({ open: false })).toEqual([]);
  });
});

describe("parsePaymentOptions", () => {
  it("closed unless the server says open, and drops what it can't use", () => {
    expect(parsePaymentOptions(null)).toEqual({ open: false });
    expect(parsePaymentOptions({ open: "yes" })).toEqual({ open: false });
    expect(parsePaymentOptions({ open: true, bank: { currency: "xts", per_usd: "1500", round_to: "1" }, usdt: { networks: ["erc20"] } }))
      .toEqual({ open: true, bank: null, usdt: null });
    expect(parsePaymentOptions({ open: true, bank: { currency: "XTS", per_usd: "-1", round_to: "1" }, usdt: null }).open).toBe(true);
  });
});

describe("back from the payment page", () => {
  const id = "0b0e2f4c-5d6e-4f70-8a9b-0c1d2e3f4a5b";
  it("finds the order however the provider added its own query", () => {
    expect(paidOrderFrom(`?paid=${id}`)).toBe(id);
    expect(paidOrderFrom(`?paid=${id}&reference=S1`)).toBe(id);
    expect(paidOrderFrom(`?paid=${id.toUpperCase()}?reference=S1`)).toBe(id);
    expect(paidOrderFrom("?reference=S1")).toBeNull();
    expect(paidOrderFrom("?paid=not-an-order")).toBeNull();
  });
});

describe("payment page addresses", () => {
  it("the app follows https pages, and plain http only on this machine", async () => {
    const { createApi } = await import("../src/lib/api");
    const answer = (url: string) => async () =>
      new Response(JSON.stringify({ payment: { url, method: "usdt", network: "trc20", currency: "USDT", amount: "6.99", amount_to_pay: "6.99" } }),
        { status: 200, headers: { "content-type": "application/json" } });
    const endpoints = { supabaseUrl: "https://project.example.test", publishableKey: "k", voucherUrl: "https://project.example.test/functions/v1/voucher-redeem" };
    const pay = (url: string) => createApi(endpoints as never, answer(url) as never).pay("t", "o", { method: "usdt", network: "trc20" });
    await expect(pay("https://pay.example.test/S1")).resolves.toMatchObject({ url: "https://pay.example.test/S1" });
    await expect(pay("http://127.0.0.1:59321/mock-pay/S1")).resolves.toMatchObject({ url: "http://127.0.0.1:59321/mock-pay/S1" });
    await expect(pay("http://pay.example.test/S1")).rejects.toMatchObject({ code: "malformed_response" });
    await expect(pay("javascript:alert(1)")).rejects.toMatchObject({ code: "malformed_response" });
  });
});
