// The checkout basket, kept so a guest who leaves (to confirm their email, say)
// comes back to the same order. Only the choice is stored, as product ids:
// never an amount, which only the server sets.
import type { Order } from "./pricing";

const KEY = "vvpn.cart";
/** No plan chosen yet: checkout shows the price list's default. */
export const DEFAULT_ORDER: Order = { plan: "", addons: [] };
const ID = /^[a-z0-9_]{1,40}$/;

export function readCart(raw: string | null): Order {
  try {
    const value = raw ? JSON.parse(raw) : null;
    if (typeof value !== "object" || value === null) return DEFAULT_ORDER;
    const addons: unknown[] = Array.isArray(value.addons) ? value.addons : [];
    return {
      plan: typeof value.plan === "string" && ID.test(value.plan) ? value.plan : DEFAULT_ORDER.plan,
      addons: [...new Set(addons.filter((a): a is string => typeof a === "string" && ID.test(a)))].slice(0, 4),
    };
  } catch {
    return DEFAULT_ORDER;
  }
}

export function loadCart(): Order {
  try {
    return readCart(localStorage.getItem(KEY));
  } catch {
    return DEFAULT_ORDER;
  }
}

export function saveCart(order: Order): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(order));
  } catch {
    // Not kept: the order still works for this visit.
  }
}

export function clearCart(): void {
  try {
    localStorage.removeItem(KEY);
    sessionStorage.removeItem(ATTEMPT_KEY);
  } catch {
    // Nothing to clear.
  }
}

// One checkout attempt per basket: paying twice, or again after a lost reply,
// sends the same key, and the server answers with the order it already made.
const ATTEMPT_KEY = "vvpn.checkout";

/** The idempotency key for this basket, the same until the basket changes or the order is done. */
export function attemptKey(items: string[], storage: Pick<Storage, "getItem" | "setItem"> | null = sessionOrNull()): string {
  const basket = [...items].sort().join(",");
  try {
    const saved = JSON.parse(storage?.getItem(ATTEMPT_KEY) ?? "null");
    if (saved?.basket === basket && typeof saved.key === "string" && /^[0-9a-f-]{36}$/.test(saved.key)) return saved.key;
  } catch {
    // A new key below.
  }
  const key = crypto.randomUUID();
  try {
    storage?.setItem(ATTEMPT_KEY, JSON.stringify({ basket, key }));
  } catch {
    // Not kept: a retry after reloading the page makes a new order.
  }
  return key;
}

function sessionOrNull(): Storage | null {
  try {
    return sessionStorage;
  } catch {
    return null;
  }
}
