// Dedicated IP vouchers collected for an order as soon as it's paid
// (pages/app/Pay.tsx, OrderDone). It's the same blind voucher the Dedicated IP
// page's button makes, made on this device right away: one step less for the
// customer, and nothing new for us to see.
import type { BillingOrder } from "./api";
import type { Product } from "./pricing";

export const DIP_PRODUCT = "private_ip_30d";

/**
 * How many vouchers to collect for a paid order now: what its Dedicated IP
 * lines bought, up to the credits the account still holds. None while every
 * Dedicated IP is taken: a voucher counts as used once taken, so the credit
 * stays in the account, where it can still be refunded.
 */
export function vouchersForOrder(
  order: Pick<BillingOrder, "status" | "lines">,
  addons: Pick<Product, "id" | "voucherCount">[],
  credits: number,
  soldOut: boolean,
): number {
  if (order.status !== "paid" || soldOut) return 0;
  const bought = order.lines
    .filter((l) => l.kind === "addon")
    .reduce((n, l) => n + (addons.find((p) => p.id === l.product_id)?.voucherCount ?? 1), 0);
  return Math.max(0, Math.min(bought, credits));
}

// Orders this device has collected vouchers for, so a reload never collects twice.
const COLLECTED = "vvpn.collected.orders";
const store = (): Storage | null => {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
};
function collected(): string[] {
  try {
    const list = JSON.parse(store()?.getItem(COLLECTED) ?? "[]");
    return Array.isArray(list) ? list.filter((x): x is string => typeof x === "string") : [];
  } catch {
    return [];
  }
}
export const wasCollected = (orderId: string): boolean => collected().includes(orderId);
export function markCollected(orderId: string): void {
  store()?.setItem(COLLECTED, JSON.stringify([orderId, ...collected().filter((x) => x !== orderId)].slice(0, 50)));
}
export function unmarkCollected(orderId: string): void {
  store()?.setItem(COLLECTED, JSON.stringify(collected().filter((x) => x !== orderId)));
}

// One collection per order while this page is open, however often it mounts
// (React's StrictMode mounts twice). A finished one stays, so a return to the
// page shows its result; a failed one is dropped, so it can be tried again.
const runs = new Map<string, Promise<number>>();
export const collecting = (orderId: string): boolean => runs.has(orderId);
export function collectOnce(orderId: string, collect: () => Promise<number>): Promise<number> {
  let run = runs.get(orderId);
  if (!run) {
    run = collect();
    runs.set(orderId, run);
    run.catch(() => runs.delete(orderId));
  }
  return run;
}
