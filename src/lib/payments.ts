// Online payment, the app's half: the ways to pay that billing_payment_options()
// offers, the local amount of a total (the database's own figure, worked out
// exactly), which browsers see the bank transfer, and the way back from the
// payment page.

export type Network = "trc20" | "bep20";
export const NETWORKS: Record<Network, string> = { trc20: "TRON (TRC-20)", bep20: "BNB Smart Chain (BEP-20)" };

export interface BankOption {
  currency: string;
  /** How many units of the currency one US dollar is, as a decimal string. */
  perUsd: string;
  /** Amounts are rounded up to a multiple of this. */
  roundTo: string;
  /** Where it is offered: browsers in these time zones, or with a language of these regions. Both empty: all. */
  timeZones: string[];
  regions: string[];
}

export type PaymentOptions =
  | { open: false }
  | { open: true; bank: BankOption | null; usdt: { networks: Network[] } | null };

/** How the customer chose to pay. */
export type PayChoice = { method: "bank"; network: null } | { method: "usdt"; network: Network };

const DECIMAL = /^\d{1,9}(\.\d{1,9})?$/;
const isNetwork = (v: unknown): v is Network => v === "trc20" || v === "bep20";
const strings = (v: unknown, pattern: RegExp): string[] =>
  Array.isArray(v) ? v.filter((x): x is string => typeof x === "string" && pattern.test(x)) : [];

export function parsePaymentOptions(raw: unknown): PaymentOptions {
  const r = (typeof raw === "object" && raw !== null ? raw : {}) as Record<string, unknown>;
  if (r.open !== true) return { open: false };
  const b = (typeof r.bank === "object" && r.bank !== null ? r.bank : null) as Record<string, unknown> | null;
  const bank = b && typeof b.currency === "string" && /^[A-Z]{3}$/.test(b.currency) &&
      typeof b.per_usd === "string" && DECIMAL.test(b.per_usd) && Number(b.per_usd) > 0 &&
      typeof b.round_to === "string" && DECIMAL.test(b.round_to) && Number(b.round_to) > 0
    ? {
      currency: b.currency,
      perUsd: b.per_usd,
      roundTo: b.round_to,
      timeZones: strings(b.time_zones, /^[A-Za-z0-9_+/-]{1,64}$/),
      regions: strings(b.regions, /^[A-Z]{2}$/),
    }
    : null;
  const u = (typeof r.usdt === "object" && r.usdt !== null ? r.usdt : null) as Record<string, unknown> | null;
  const networks = Array.isArray(u?.networks) ? u.networks.filter(isNetwork) : [];
  return { open: true, bank, usdt: networks.length ? { networks } : null };
}

/** A decimal string as an integer and a power of ten: "1612.37" -> 161237n / 10^2. */
function rational(text: string): { n: bigint; scale: number } {
  const [whole, fraction = ""] = text.split(".");
  return { n: BigInt(whole + fraction), scale: fraction.length };
}

/**
 * A total in US cents in the local currency, rounded up to a multiple of
 * roundTo: exactly what the server works out, in integers, so the
 * amount shown is the amount asked.
 */
export function localAmount(totalCents: number, perUsd: string, roundTo: string): string {
  const p = rational(perUsd);
  const r = rational(roundTo);
  // units = ceil(total * perUsd / 100 / roundTo), as one fraction num / den.
  const num = BigInt(totalCents) * p.n * 10n ** BigInt(r.scale);
  const den = 100n * 10n ** BigInt(p.scale) * r.n;
  const units = (num + den - 1n) / den;
  // amount = units * roundTo, written as a decimal without trailing zeros.
  const scaled = (units * r.n).toString().padStart(r.scale + 1, "0");
  const whole = scaled.slice(0, scaled.length - r.scale);
  const fraction = scaled.slice(scaled.length - r.scale).replace(/0+$/, "");
  return fraction ? `${whole}.${fraction}` : whole;
}

/** Where this browser is, as far as it says: its time zone and its languages' regions. Nothing leaves the browser. */
export function browserPlace(): { timeZone: string | null; regions: string[] } {
  let timeZone: string | null = null;
  try {
    timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone ?? null;
  } catch {
    // No time zone: languages alone decide.
  }
  const regions = (navigator.languages?.length ? navigator.languages : [navigator.language]).flatMap((tag) => {
    try {
      const region = new Intl.Locale(tag).region;
      return region ? [region.toUpperCase()] : [];
    } catch {
      return [];
    }
  });
  return { timeZone, regions };
}

/** Whether checkout offers the bank transfer to this browser. */
export function bankOffered(bank: BankOption, place: { timeZone: string | null; regions: string[] }): boolean {
  if (bank.timeZones.length === 0 && bank.regions.length === 0) return true;
  return (place.timeZone !== null && bank.timeZones.includes(place.timeZone)) ||
    place.regions.some((r) => bank.regions.includes(r));
}

/** The ways this browser can pay, in the order shown: the bank transfer first where it's offered. */
export function choicesFor(options: PaymentOptions, place = browserPlace()): PayChoice[] {
  if (!options.open) return [];
  return [
    ...(options.bank && bankOffered(options.bank, place) ? [{ method: "bank", network: null } as const] : []),
    ...(options.usdt?.networks ?? []).map((network) => ({ method: "usdt", network }) as const),
  ];
}

export const choiceKey = (c: PayChoice): string => (c.method === "bank" ? "bank" : `usdt:${c.network}`);

/** An amount in a currency, for people: "37,069 XTS" style figures come from Intl. */
export function localMoney(amount: string, currency: string, locale?: string): string {
  try {
    return new Intl.NumberFormat(locale, {
      style: "currency",
      currency,
      currencyDisplay: "narrowSymbol",
      maximumFractionDigits: 2,
    }).format(Number(amount));
  } catch {
    return `${amount} ${currency}`;
  }
}

export const usdtMoney = (amount: string): string => `${amount} USDT`;

/** The order a payment page sent the customer back for: ?paid=<order id>, whatever Paymonetra added after it. */
export function paidOrderFrom(search: string): string | null {
  const match = /[?&]paid=([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})/i.exec(search);
  return match ? match[1].toLowerCase() : null;
}
