// The app's singletons, the hooks that read them, and the hash router.
import type { GoTrueClient as AuthClient, Session } from "@supabase/auth-js";
import { createContext, useCallback, useContext, useEffect, useState, useSyncExternalStore } from "react";
import {
  type AccountDevice,
  type Api,
  ApiError,
  type BillingAccount,
  createApi,
  type Endpoints,
  type LegalStatus,
  type VpnLocation,
} from "./lib/api";
import { acceptanceOf, type TermsAcceptance } from "./legal";
import { createAuth, dropSessionFromAddress } from "./lib/auth";
import { forgetSavedBuyerSession } from "./lib/planVouchers";
import { MOCK_ENDPOINTS, readEndpoints } from "./lib/config";
import type { PaymentOptions } from "./lib/payments";
import { type Catalog, catalogRows, parseCatalog } from "./lib/pricing";
import type { Keyset, Voucher } from "./lib/voucher";
import { createWalletStore, newId, type Wallet } from "./lib/wallet";

export type Services =
  | { ok: true; mock: boolean; endpoints: Endpoints; api: Api; auth: AuthClient; buyerAuth: AuthClient }
  | { ok: false; error: string };

function setup(): Services {
  try {
    const mock = import.meta.env.MODE === "mock";
    const endpoints = mock ? MOCK_ENDPOINTS : readEndpoints(import.meta.env);
    // The buying account for plan vouchers has a client of its own, so paying apart from
    // the customer's account never signs them out of it. Its session lives in memory for
    // one task at a time and never comes from an email link (lib/planVouchers.ts).
    forgetSavedBuyerSession();
    dropSessionFromAddress();
    return {
      ok: true,
      mock,
      endpoints,
      api: createApi(endpoints),
      auth: createAuth(endpoints, { fromEmailLinks: true }),
      buyerAuth: createAuth(endpoints, { storageKey: "vvpn.buyer.auth", persist: false }),
    };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : String(e) };
  }
}

export const services = setup();

function localStorageOrNull(): Storage | null {
  try {
    const probe = "vvpn.probe";
    window.localStorage.setItem(probe, probe);
    window.localStorage.removeItem(probe);
    return window.localStorage;
  } catch {
    return null;
  }
}

export const wallet = createWalletStore(localStorageOrNull());

/** Keeps a voucher just made on this device, with when it was made (redeeming soon after is easier to link). */
export function keepVoucher(voucher: Voucher): void {
  wallet.update((w) => ({ ...w, vouchers: [...w.vouchers, { ...voucher, id: newId(), obtained_at: Date.now() }] }));
}
// No window while the landing page is rendered at build time (vite.prerender.ts).
if (typeof window !== "undefined") {
  window.addEventListener("storage", (e) => {
    if (e.key === wallet.storageKey) wallet.reload();
  });
}

export function useWallet(): Wallet {
  return useSyncExternalStore(wallet.subscribe, wallet.get, wallet.get);
}

// ------------------------------------------------------------------ routing ---

/** "#/app/devices" -> "/app/devices". Auth callbacks (#access_token=...) read as "/". */
function currentPath(): string {
  // The landing page, while it's rendered at build time (vite.prerender.ts).
  if (typeof window === "undefined") return "/";
  const hash = window.location.hash.replace(/^#/, "");
  return hash.startsWith("/") ? hash.replace(/\/+$/, "") || "/" : "/";
}

export function navigate(path: string, options: { replace?: boolean } = {}): void {
  if (options.replace) {
    window.history.replaceState(window.history.state, "", `#${path}`);
    window.dispatchEvent(new HashChangeEvent("hashchange"));
  } else {
    window.location.hash = path;
  }
  window.scrollTo({ top: 0 });
}

// Where to go back to after signing in: the page a guest was on.
const RETURN_KEY = "vvpn.return";

export function rememberReturn(path: string): void {
  try {
    sessionStorage.setItem(RETURN_KEY, path);
  } catch {
    // Not remembered: they land on the dashboard instead.
  }
}

export function takeReturn(): string | null {
  try {
    const path = sessionStorage.getItem(RETURN_KEY);
    sessionStorage.removeItem(RETURN_KEY);
    return path && path.startsWith("/app") ? path : null;
  } catch {
    return null;
  }
}

export function usePath(): string {
  const [path, setPath] = useState(currentPath);
  useEffect(() => {
    const onHash = () => setPath(currentPath());
    window.addEventListener("hashchange", onHash);
    return () => window.removeEventListener("hashchange", onHash);
  }, []);
  return path;
}

// --------------------------------------------------------------------- auth ---

export interface SessionState {
  session: Session | null;
  ready: boolean;
  /** Arrived through a password-reset link: the next step is choosing a new password. */
  recovering: boolean;
}

export function useSession(auth: AuthClient): SessionState {
  const [state, setState] = useState<SessionState>({ session: null, ready: false, recovering: false });
  useEffect(() => {
    let live = true;
    auth.getSession().then(({ data }) => live && setState((s) => ({ ...s, session: data.session, ready: true })));
    // Only set state in here: auth-js warns against calling it back from this callback.
    const { data } = auth.onAuthStateChange((event, session) => {
      if (!live) return;
      setState((s) => ({
        session,
        ready: true,
        recovering: event === "PASSWORD_RECOVERY" ? true : event === "SIGNED_OUT" ? false : s.recovering,
      }));
    });
    return () => {
      live = false;
      data.subscription.unsubscribe();
    };
  }, [auth]);
  return state;
}

/** The current access token, refreshed by auth-js when it has expired. */
export async function accessToken(auth: AuthClient): Promise<string> {
  const token = (await auth.getSession()).data.session?.access_token;
  if (!token) throw new ApiError(401, "unauthorized", "sign in first");
  return token;
}

// ------------------------------------------------------------------ fetches ---

export interface Loaded<T> {
  data: T | null;
  error: string | null;
  loading: boolean;
  refresh: () => void;
}

function useLoad<T>(load: (() => Promise<T>) | null): Loaded<T> {
  const [state, setState] = useState<Omit<Loaded<T>, "refresh">>({ data: null, error: null, loading: !!load });
  const [generation, setGeneration] = useState(0);
  useEffect(() => {
    if (!load) return;
    let live = true;
    setState((s) => ({ ...s, loading: true }));
    load().then(
      (data) => live && setState({ data, error: null, loading: false }),
      (e) => live && setState((s) => ({ ...s, error: describeError(e), loading: false })),
    );
    return () => {
      live = false;
    };
  }, [load, generation]);
  const refresh = useCallback(() => setGeneration((g) => g + 1), []);
  return { ...state, refresh };
}

/** The Dedicated IP panel's public keyset and countries, fetched anonymously. */
export function useKeyset(api: Api): Loaded<Keyset> {
  const load = useCallback(() => api.keyset(), [api]);
  return useLoad(load);
}

/** The shared VPN's live locations; only signed-in customers may list them. */
export function useLocations(api: Api, auth: AuthClient, signedIn: boolean): Loaded<VpnLocation[]> {
  const load = useCallback(async () => api.locations(await accessToken(auth)), [api, auth]);
  return useLoad(signedIn ? load : null);
}

/** Every device on the signed-in customer's account, with its server and that server's state. */
export function useDeviceList(api: Api, auth: AuthClient, signedIn: boolean): Loaded<AccountDevice[]> {
  const load = useCallback(async () => api.devices(await accessToken(auth)), [api, auth]);
  return useLoad(signedIn ? load : null);
}

// The last price list seen, shown at once on the next visit while a fresh one
// loads. Only for display: checkout re-checks the total on the server.
const PRICES_KEY = "vvpn.prices";

function cachedPrices(): Catalog | null {
  try {
    return parseCatalog(JSON.parse(localStorage.getItem(PRICES_KEY) ?? "null"));
  } catch {
    return null;
  }
}

/** The price list from Supabase (billing_prices()); anyone may read it. */
export function usePrices(api: Api): Loaded<Catalog> {
  const load = useCallback(async () => {
    const catalog = await api.prices();
    try {
      localStorage.setItem(PRICES_KEY, JSON.stringify(catalogRows(catalog)));
    } catch {
      // Not cached: the next visit waits for the list.
    }
    return catalog;
  }, [api]);
  const loaded = useLoad(load);
  // Read after the first render: that render must match the landing page's build-time copy
  // (prices loading) for the browser to keep it (main.tsx hydrates); the saved list shows a moment later.
  const [cached, setCached] = useState<Catalog | null>(null);
  useEffect(() => setCached(cachedPrices()), []);
  return loaded.data || !cached ? loaded : { ...loaded, data: cached };
}

/** The ways to pay offered to this visitor; staff may see them before customers do. */
export function usePaymentOptions(api: Api, auth: AuthClient, userId: string | null): Loaded<PaymentOptions> {
  const load = useCallback(
    async () => ({ user: userId, options: await api.paymentOptions(userId ? await accessToken(auth) : null) }),
    [api, auth, userId],
  );
  const loaded = useLoad(load);
  return { ...loaded, data: loaded.data && loaded.data.user === userId ? loaded.data.options : null };
}

/** The signed-in customer's plan and credits, from billing_account(). Never another account's. */
export function useAccount(api: Api, auth: AuthClient, userId: string | null): Loaded<BillingAccount> {
  const load = useCallback(
    async () => ({ user: userId, account: await api.account(await accessToken(auth)) }),
    [api, auth, userId],
  );
  const loaded = useLoad(userId ? load : null);
  return { ...loaded, data: loaded.data && loaded.data.user === userId ? loaded.data.account : null };
}

/**
 * The terms in force, read anonymously, and what accepting them sends: null
 * when this copy of the app shows other texts (it is out of date).
 */
export function useTerms(api: Api): Loaded<{ version: number; acceptance: TermsAcceptance | null }> {
  const load = useCallback(async () => {
    const current = await api.legalCurrent();
    return { version: current.version, acceptance: await acceptanceOf(current) };
  }, [api]);
  return useLoad(load);
}

/** Whether the signed-in customer has accepted the terms in force. Never another account's. */
export function useTermsStatus(api: Api, auth: AuthClient, userId: string | null): Loaded<LegalStatus> {
  const load = useCallback(
    async () => ({ user: userId, status: await api.legalStatus(await accessToken(auth)) }),
    [api, auth, userId],
  );
  const loaded = useLoad(userId ? load : null);
  return { ...loaded, data: loaded.data && loaded.data.user === userId ? loaded.data.status : null };
}

// ------------------------------------------------------------- app context ---

/** Whether the customer's plan is running, from billing_account() or the last answer from `connect`. */
export type Plan = "unknown" | "active" | "none";

export interface AppState {
  api: Api;
  auth: AuthClient;
  /** The anonymous account plan vouchers are bought with: never the customer's own. */
  buyerAuth: AuthClient;
  mock: boolean;
  session: Session | null;
  keys: Loaded<Keyset>;
  locations: Loaded<VpnLocation[]>;
  /** Every device on the signed-in customer's account, as its servers see it. */
  devices: Loaded<AccountDevice[]>;
  /** What is for sale; readable without an account. */
  prices: Loaded<Catalog>;
  /** The signed-in customer's plan (end date, devices) and credits. */
  account: Loaded<BillingAccount>;
  /** The terms in force, and what accepting them sends (null: this app is out of date). */
  terms: Loaded<{ version: number; acceptance: TermsAcceptance | null }>;
  /** Whether the signed-in customer has accepted them. */
  termsStatus: Loaded<LegalStatus>;
  plan: Plan;
  setPlan: (plan: Plan) => void;
  /** Dedicated IP credits left; undefined until a voucher reveals it. */
  credits: number | null | undefined;
  setCredits: (left: number | null) => void;
}

export const AppContext = createContext<AppState | null>(null);

export function useApp(): AppState {
  const app = useContext(AppContext);
  if (!app) throw new Error("useApp outside AppContext");
  return app;
}

// ------------------------------------------------------------------- errors ---

/** An error whose message is written for customers and can be shown as is. */
export class FriendlyError extends Error {}

/** A sentence a customer can act on. Codes and internal messages stay out of sight. */
export function describeError(e: unknown): string {
  if (e instanceof FriendlyError) return e.message;
  if (e instanceof ApiError) {
    if (e.code === "network_error") return "We couldn't reach our servers. Check your internet connection and try again.";
    if (e.code === "price_changed") return "Our prices changed while you were checking out. Please check the new total.";
    if (e.code === "unknown_item") return "Part of your order is no longer for sale, so we've updated it. Please check your order before you pay.";
    if (e.code === "too_many_orders") return "You have several unpaid orders already. Please pay one, or try again tomorrow.";
    if (e.code === "refund_window_closed") return "Refunds can be asked for within 14 days of paying, and that time has passed.";
    if (e.code === "terms_required") return "Please accept our Terms of Service first.";
    if (e.code === "terms_changed") return "Our terms have just changed. Please reload the page to read them.";
    if (e.code === "not_paid") return "Only a paid order can be refunded.";
    if (e.code === "refund_open") return "A refund you asked for is still in progress. You can close your account once it's settled.";
    if (e.status === 401) return "Your session has expired. Please sign in again.";
    if (e.status === 429) return "Too many attempts. Please wait a minute and try again.";
    if (e.status >= 500 || e.code === "malformed_response") {
      return "Something went wrong on our side. Please try again in a few minutes.";
    }
  }
  return "Something went wrong. Please try again.";
}
