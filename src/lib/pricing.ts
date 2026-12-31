// The price list and how an order adds up, for display only.
//
// Prices come from the server (billing_prices()), so they change without a
// new app. Nothing here decides what is charged:
// checkout sends product ids and the total the customer saw, and the server
// prices the order from its own table, refusing it if the totals differ.
// Amounts are minor units (cents), VAT included.

export interface Product {
  id: string;
  kind: "plan" | "addon" | "voucher";
  /** A plan's term ("1 year") or an add-on's name. */
  name: string;
  /** What it includes, one line each. */
  features: string[];
  /** A plan's term, or how long an add-on lasts. */
  months: number;
  amount: number;
  currency: string;
  /** Plans: how many devices it covers. */
  maxDevices: number | null;
  /** Add-ons: the credits (30 days each) that one purchase gives. */
  voucherCount: number | null;
}

export interface Catalog {
  /** In the server's display order. */
  plans: Product[];
  /**
   * Sold on top of a plan, and every one on sale is offered. A new Dedicated IP
   * (another length or place) needs no new code. Another kind of add-on does:
   * after payment every add-on line is taken for Dedicated IP credits
   * (lib/dedicatedIp.ts), and an order holds 5 items at most.
   */
  addons: Product[];
  /** Plan vouchers: a month of the plan each, bought apart from the account that uses them. */
  vouchers: Product[];
  currency: string;
}

const ID = /^[a-z0-9_]{1,40}$/;

function product(raw: unknown): Product | null {
  if (typeof raw !== "object" || raw === null) return null;
  const r = raw as Record<string, unknown>;
  const whole = (v: unknown, min: number, max: number) =>
    typeof v === "number" && Number.isInteger(v) && v >= min && v <= max ? v : null;
  const kind = r.kind === "plan" || r.kind === "addon" || r.kind === "voucher" ? r.kind : null;
  const months = whole(r.months, 1, 36);
  const amount = whole(r.amount, 1, 10_000_000);
  if (
    !kind || months === null || amount === null ||
    typeof r.id !== "string" || !ID.test(r.id) ||
    typeof r.name !== "string" || r.name.length < 1 || r.name.length > 60 ||
    typeof r.currency !== "string" || !/^[A-Z]{3}$/.test(r.currency)
  ) {
    return null;
  }
  const features = Array.isArray(r.features)
    ? r.features.filter((f): f is string => typeof f === "string" && f.length > 0 && f.length <= 140).slice(0, 12)
    : [];
  const maxDevices = whole(r.max_devices, 1, 100);
  const voucherCount = whole(r.voucher_count, 1, 36);
  if (kind === "plan" && maxDevices === null) return null;
  if ((kind === "addon" || kind === "voucher") && voucherCount === null) return null;
  return { id: r.id, kind, name: r.name, features, months, amount, currency: r.currency, maxDevices, voucherCount };
}

/** billing_prices() rows -> the catalog. Rows that don't parse are left out, never guessed at. */
export function parseCatalog(raw: unknown): Catalog {
  const rows = Array.isArray(raw) ? raw.map(product).filter((p): p is Product => p !== null) : [];
  const plans = rows.filter((p) => p.kind === "plan");
  if (plans.length === 0) throw new Error("the price list has no plan");
  // One currency per page: anything priced otherwise is left out.
  const currency = plans[0].currency;
  return {
    plans: plans.filter((p) => p.currency === currency),
    addons: rows.filter((p) => p.kind === "addon" && p.currency === currency),
    vouchers: rows.filter((p) => p.kind === "voucher" && p.currency === currency),
    currency,
  };
}

/** The catalog as billing_prices() rows again, for caching and re-parsing. */
export function catalogRows(catalog: Catalog): unknown[] {
  return [...catalog.plans, ...catalog.addons, ...catalog.vouchers].map((p) => ({
    id: p.id,
    kind: p.kind,
    name: p.name,
    features: p.features,
    months: p.months,
    amount: p.amount,
    currency: p.currency,
    max_devices: p.maxDevices,
    voucher_count: p.voucherCount,
  }));
}

/** "Keep my current plan": add-ons only, for a customer whose plan is running. */
export const NO_PLAN = "none";

export interface Order {
  /** A plan's product id, or NO_PLAN. */
  plan: string;
  /** The add-ons ticked, by product id. */
  addons: string[];
}

/** The plan picked by default: a year if there is one (the usual best value), else the longest. */
export function defaultPlan(catalog: Catalog): Product {
  return catalog.plans.find((p) => p.months === 12) ?? catalog.plans.reduce((a, b) => (b.months > a.months ? b : a));
}

export function planById(catalog: Catalog, id: string): Product {
  return catalog.plans.find((p) => p.id === id) ?? defaultPlan(catalog);
}

/** The add-on suggested with a plan: the one for the same term, else the shortest. */
export function addonFor(catalog: Catalog, plan: Product | null): Product | null {
  if (catalog.addons.length === 0) return null;
  return catalog.addons.find((a) => a.months === plan?.months) ??
    catalog.addons.reduce((a, b) => (b.months < a.months ? b : a));
}

/** The plan an order buys, or null for add-ons only. */
function orderPlan(catalog: Catalog, order: Order): Product | null {
  return order.plan === NO_PLAN ? null : planById(catalog, order.plan);
}

/** The add-ons an order buys, in the price list's order; any no longer for sale are left out. */
export function orderAddons(catalog: Catalog, order: Order): Product[] {
  return catalog.addons.filter((a) => order.addons.includes(a.id));
}

/** The product ids checkout sends: never an amount. */
export function orderItems(catalog: Catalog, order: Order): string[] {
  return [orderPlan(catalog, order)?.id, ...orderAddons(catalog, order).map((a) => a.id)]
    .filter((id): id is string => !!id);
}

/** The order with an add-on ticked or not. */
export function withAddon(order: Order, id: string, ticked: boolean): Order {
  const addons = order.addons.filter((a) => a !== id);
  return { ...order, addons: ticked ? [...addons, id] : addons };
}

/**
 * "Add it to a plan": the add-on ticked, and the plan already in the basket
 * kept. With none chosen yet, a running plan is kept (or, with none, checkout
 * offers its default).
 */
export function addingAddon(order: Order, id: string): Order {
  return withAddon(order.plan ? order : { ...order, plan: NO_PLAN }, id, true);
}

/** How long an add-on purchase lasts: "for 30 days". */
export function addonPeriod(addon: Product): string {
  const periods = addon.voucherCount ?? 1;
  return periods === 1 ? "for 30 days" : `for ${periods} periods of 30 days`;
}

export interface Line {
  label: string;
  detail: string;
  amount: number;
}

export interface Quote {
  lines: Line[];
  /** Due today. */
  total: number;
  /** What the plan saves against buying the same months one at a time, if anything. */
  savings: number;
  currency: string;
}

/**
 * "for a month", "for a year", "for 2 years", "for 6 months": what one payment
 * buys. Plans never renew on their own, so prices never say "every".
 */
export function forTerm(months: number): string {
  if (months === 1) return "for a month";
  if (months % 12 === 0) return months === 12 ? "for a year" : `for ${months / 12} years`;
  return `for ${months} months`;
}

/** "1 month", "1 year", "2 years", "6 months": how long something lasts. */
export function term(months: number): string {
  if (months % 12 === 0) return months === 12 ? "1 year" : `${months / 12} years`;
  return months === 1 ? "1 month" : `${months} months`;
}

/** Per-month price, rounded to the cent. */
export function perMonth(p: Product): number {
  return Math.round(p.amount / p.months);
}

function monthlyPlan(catalog: Catalog): Product | undefined {
  return catalog.plans.find((p) => p.months === 1);
}

/** How much cheaper a plan is than the monthly one over the same months, as a whole percentage. */
export function savingPercent(catalog: Catalog, p: Product): number {
  const monthly = monthlyPlan(catalog);
  const full = monthly ? monthly.amount * p.months : 0;
  return full > p.amount ? Math.round(((full - p.amount) / full) * 100) : 0;
}

export function quote(catalog: Catalog, order: Order): Quote {
  const plan = orderPlan(catalog, order);
  const lines: Line[] = plan
    ? [{ label: `Volatile VPN, ${plan.name}`, detail: "Paid once, never renews on its own", amount: plan.amount }]
    : [];
  for (const addon of orderAddons(catalog, order)) {
    const periods = addon.voucherCount ?? 1;
    lines.push({
      label: addon.name,
      detail: periods === 1 ? "30 days, paid once" : `${periods} periods of 30 days, paid once`,
      amount: addon.amount,
    });
  }
  const monthly = monthlyPlan(catalog);
  return {
    lines,
    total: lines.reduce((sum, l) => sum + l.amount, 0),
    savings: monthly && plan ? Math.max(0, monthly.amount * plan.months - plan.amount) : 0,
    currency: catalog.currency,
  };
}

/** The lowest monthly equivalent of any plan, for "from ... a month". */
export function fromPerMonth(catalog: Catalog): number {
  return Math.min(...catalog.plans.map(perMonth));
}

/**
 * A price for people: "$47.88". The short symbol in every language, so a price
 * never reads "US$" (the terms say prices are in US dollars).
 */
export function money(cents: number, currency = "USD", locale?: string): string {
  return new Intl.NumberFormat(locale, { style: "currency", currency, currencyDisplay: "narrowSymbol" }).format(cents / 100);
}
