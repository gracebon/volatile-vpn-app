// Plan vouchers, the app's half. A plan bought
// this way is paid from a separate buying account, an account key this app
// makes and keeps on this device, never the customer's own. The payment gives
// that account plan credits; each becomes a voucher the server signs blind;
// and the customer spends the vouchers on their own account. Nothing the
// server keeps links that account to the payment.
import type { GoTrueClient as AuthClient } from "@supabase/auth-js";
import { keyCredentials } from "./accountKey";
import type { Api } from "./api";

/** What a plan voucher buys: one month of the plan. */
export const PLAN_PRODUCT = "plan_1m";
export const isPlanVoucher = (v: { product: string }): boolean => v.product === PLAN_PRODUCT;
export const isDedicatedIpVoucher = (v: { product: string }): boolean => v.product.startsWith("private_ip");

/** Spending soon after collecting, from the same network, makes the two easier to match. */
export const WAIT_MS = 3 * 3600 * 1000;

const KEY = "vvpn.buyer.key";
const ORDERS = "vvpn.buyer.orders";
const store = (): Storage | null => {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
};

/** The buying account's key, kept here: its orders are where a refund is asked for. */
export const savedBuyerKey = (): string | null => store()?.getItem(KEY) ?? null;

/** Orders paid from the buying account, so the way back from a payment page knows whose they are. */
export function buyerOrders(): string[] {
  try {
    const list = JSON.parse(store()?.getItem(ORDERS) ?? "[]");
    return Array.isArray(list) ? list.filter((x): x is string => typeof x === "string" && /^[0-9a-f-]{36}$/.test(x)) : [];
  } catch {
    return [];
  }
}

export function rememberBuyerOrder(id: string): void {
  store()?.setItem(ORDERS, JSON.stringify([...new Set([id, ...buyerOrders()])].slice(0, 50)));
}

type Acceptance = { version: number; terms_sha256: string; aup_sha256: string };

/**
 * Signs the buying account in with this device's key: the only way it ever signs in.
 * Null when this device has no buying key and `create` is false. The customer accepted
 * the terms on this page, so the buying account carries that acceptance too.
 */
async function signInBuyer(api: Api, buyerAuth: AuthClient, create: boolean, terms: Acceptance | null): Promise<string | null> {
  let key = savedBuyerKey();
  if (!key) {
    if (!create) return null;
    key = await api.createAccountKey(terms);
    store()?.setItem(KEY, key);
  }
  const credentials = keyCredentials(key);
  if (!credentials) throw new Error("this device's buying key is damaged");
  const { data, error } = await buyerAuth.signInWithPassword(credentials);
  if (error || !data.session) throw error ?? new Error("the buying account didn't sign in");
  // Paying apart only holds if this is the account the key names, never the customer's own.
  if (data.user?.email?.toLowerCase() !== credentials.email) {
    await buyerAuth.signOut({ scope: "local" }).catch(() => undefined);
    throw new Error("the buying account didn't sign in");
  }
  const token = data.session.access_token;
  if (terms) {
    const status = await api.legalStatus(token);
    // accepted_at is for the version in force: null until this account accepts it.
    if (!status.accepted_at) await api.legalAccept(token, terms);
  }
  return token;
}

let buyerTurn: Promise<unknown> = Promise.resolve();

/**
 * Runs one task as the buying account (buying, checking orders, collecting, asking for a
 * refund), then signs it out everywhere, which deletes its sessions on the server. Its
 * session never outlives the task and is never refreshed next to the customer's, so the
 * two accounts aren't signed in side by side for anyone to pair. Tasks run one at a time,
 * so one task's sign-out never cuts another short. Null when this device has no buying
 * key and `create` is false.
 */
export function withBuyer<T>(
  api: Api,
  buyerAuth: AuthClient,
  options: { create?: boolean; terms?: Acceptance | null },
  task: (token: string) => Promise<T>,
): Promise<T | null> {
  const run = buyerTurn.then(async () => {
    const token = await signInBuyer(api, buyerAuth, options.create ?? false, options.terms ?? null);
    if (!token) return null;
    try {
      return await task(token);
    } finally {
      await buyerAuth.signOut({ scope: "global" }).catch(() => undefined);
    }
  });
  buyerTurn = run.catch(() => undefined);
  return run;
}

/**
 * Earlier versions kept the buying account signed in on this device, refreshed next to
 * the customer's own session. That saved session is dropped here; the next task signs it
 * out on the server too (scope "global").
 */
export function forgetSavedBuyerSession(): void {
  try {
    store()?.removeItem("vvpn.buyer.auth");
  } catch {
    // Storage blocked: nothing was kept either.
  }
}
