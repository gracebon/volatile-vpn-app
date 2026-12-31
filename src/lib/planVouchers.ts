// Plan vouchers, the app's half. A plan bought
// this way is paid from a separate buying account, an account key this app
// makes and keeps on this device, never the customer's own. The payment gives
// that account plan credits; each becomes a voucher the server signs blind;
// and the customer spends the vouchers on their own account. Nothing the
// server keeps links that account to the payment.
import type { GoTrueClient as AuthClient } from "@supabase/auth-js";
import { keyCredentials } from "./accountKey";
import type { Api } from "./api";
import {
  blindVoucher,
  finalizeVoucher,
  importPublicKey,
  issueRequest,
  issuingKey,
  type Keyset,
  type Voucher,
} from "./voucher";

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
 * A session for the buying account: the one kept here, or a new account key
 * made now. The customer accepted the terms on this page, so the buying
 * account carries that acceptance too.
 */
export async function buyerToken(api: Api, buyerAuth: AuthClient, terms: Acceptance | null): Promise<string> {
  let token = (await buyerAuth.getSession()).data.session?.access_token ?? null;
  if (!token) {
    let key = savedBuyerKey();
    if (!key) {
      key = await api.createAccountKey(terms);
      store()?.setItem(KEY, key);
    }
    const { data, error } = await buyerAuth.signInWithPassword(keyCredentials(key)!);
    if (error || !data.session) throw error ?? new Error("the buying account didn't sign in");
    token = data.session.access_token;
  }
  if (terms) {
    const status = await api.legalStatus(token);
    // accepted_at is for the version in force: null until this account accepts it.
    if (!status.accepted_at) await api.legalAccept(token, terms);
  }
  return token;
}

/** Turns the buying account's plan credits into vouchers on this device, one blind signature each. */
export async function collectVouchers(
  api: Api,
  token: string,
  keyset: Keyset,
  count: number,
  keep: (voucher: Voucher) => void,
): Promise<number> {
  const spec = issuingKey(keyset, PLAN_PRODUCT);
  if (!spec) throw new Error("no plan voucher key is issuing today");
  const publicKey = await importPublicKey(spec);
  let made = 0;
  while (made < count) {
    const blinded = await blindVoucher(spec, publicKey);
    const issued = await api.issue(token, issueRequest(blinded));
    keep(await finalizeVoucher(blinded, publicKey, issued.blind_sig));
    made++;
    if (issued.credits_left !== null && issued.credits_left <= 0) break;
  }
  return made;
}
