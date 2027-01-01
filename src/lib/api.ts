// The app's servers, as seen from the browser:
//   Supabase Auth           account sign-up and sign-in (auth-js, see auth.ts)
//   connect, vpn_locations  the VPN itself: a signed-in subscriber's devices and locations
//   voucher-issue           the Dedicated IP add-on: a credit for a blind signature
//   voucher-redeem (panel)  anonymous: keyset, redemption, exit status
//   billing_*, checkout     prices (anyone), orders and refunds (the account)
//   support_*               the support chat (guests by a key kept in this browser, or the account)
import { type Network, type PayChoice, type PaymentOptions, parsePaymentOptions } from "./payments";
import { type Catalog, parseCatalog } from "./pricing";
import { type Keyset, parseKeyset } from "./keyset";
import type { RedeemRequest, RenewRequest, Transport } from "./voucher";
import { type OpenVpnServer, type OpenVpnSettings, parseOpenVpnServer, parseOpenVpnSession } from "./openvpn";
import { solvePuzzle } from "./accountKey";
import { parseRelay, type Relay } from "./wayIn";
import { parseServerSettings, parseWireGuardSettings, type ServerSettings, type WireGuardSettings } from "./wireguard";

export interface Endpoints {
  /** https://<project-ref>.supabase.co */
  supabaseUrl: string;
  /** The project's publishable key; sent to Auth and voucher-issue, never to the panel. */
  publishableKey: string;
  /** .../functions/v1/voucher-redeem, possibly in a Supabase project of its own. */
  panelUrl: string;
}

/** A refusal from the server ({error, message}), or status 0 when it could not be reached. */
export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

// "suspended": shut down by staff for breaking the use policy (an abuse report).
export const EXIT_STATUSES = ["pending", "provisioning", "ready", "failed", "expired", "suspended"] as const;
export type ExitStatus = (typeof EXIT_STATUSES)[number];

/** What a claim holder sees: status always, tunnel settings once ready. */
export interface ExitView {
  status: ExitStatus;
  country_code: string;
  transport: Transport;
  valid_until: string;
  wireguard: WireGuardSettings | null;
  /** The shared servers its device can come in through, once ready; null when none can. */
  relay: Relay | null;
}

export interface IssueResponse {
  kid: string;
  blind_sig: string;
  /** Credits left after this one; the API has no other way to read the balance. */
  credits_left: number | null;
}

export interface RedeemResponse {
  claim: string;
  exit: ExitView;
}

/** One row of vpn_locations(): a city with live shared servers. */
export interface VpnLocation {
  country_code: string;
  city: string | null;
  nodes: number;
  /** 0 (idle) to 1 (full); can exceed 1 under CPU pressure. */
  load: number;
  /** Whether a Double VPN route can end here right now. */
  double_vpn: boolean;
}

/** A shared server's place, as the app shows it. */
export interface ServerPlace {
  id: string;
  country_code: string;
  city: string | null;
}

/** POST /functions/v1/connect: a device's session on a shared server, with exactly one of its two settings. */
export interface DeviceSession {
  expires_at: string;
  renewed: boolean;
  /** For Double VPN, the exit: where the device appears to be. */
  node: ServerPlace;
  /** Double VPN: the server the device comes in through; null on one server. */
  entry: ServerPlace | null;
  wireguard?: WireGuardSettings;
  /** Blocked-network mode; on a new token, with the secret this device must keep. */
  openvpn?: OpenVpnSettings;
}

/** GET /functions/v1/connect: one of the account's devices, as its servers see it. */
export interface AccountDevice {
  device_id: string;
  protocol: "wireguard" | "openvpn";
  /** When its setup ends: the end of the plan. */
  expires_at: string;
  node: { id: string; country_code: string; city: string | null; online: boolean };
  /** Double VPN: the server it comes in through, and whether it's answering; null on one server. */
  entry: (ServerPlace & { online: boolean }) | null;
  /** What a saved WireGuard setup must still match; null for OpenVPN. */
  wireguard: ServerSettings | null;
  /** What a saved blocked-network setup must still match; null for WireGuard. */
  openvpn: OpenVpnServer | null;
}

export type ConnectRequest =
  /** `double_vpn`: a route through two servers in different countries; left out, the device keeps what it has. */
  | { device_id: string; protocol: "wireguard"; public_key: string; country?: string; double_vpn?: boolean }
  /** Without `renew`, the server mints a token and shows its secret once; with it, the same token renews. */
  | { device_id: string; protocol: "openvpn"; renew?: { username: string; password: string }; country?: string };

/** legal_current(): the version of the terms in force, and the SHA-256 of its two texts. */
export interface LegalCurrent {
  version: number;
  terms_sha256: string;
  aup_sha256: string;
  published_at: string;
}

/** legal_status(): the version in force, and when this account accepted it (null: not yet). */
export interface LegalStatus extends LegalCurrent {
  accepted_at: string | null;
}

function parseLegal(raw: unknown): LegalStatus {
  const r = (raw ?? {}) as Record<string, unknown>;
  const sha = (v: unknown) => (typeof v === "string" && /^[0-9a-f]{64}$/.test(v) ? v : null);
  const terms = sha(r.terms_sha256);
  const aup = sha(r.aup_sha256);
  if (typeof r.version !== "number" || !Number.isInteger(r.version) || !terms || !aup) malformed("terms");
  return {
    version: r.version,
    terms_sha256: terms,
    aup_sha256: aup,
    published_at: typeof r.published_at === "string" ? r.published_at : "",
    accepted_at: typeof r.accepted_at === "string" ? r.accepted_at : null,
  };
}

export const ORDER_STATUSES = ["pending", "paid", "cancelled", "refunded"] as const;
export type OrderStatus = (typeof ORDER_STATUSES)[number];

/** An order as its customer sees it; amounts in minor units. */
export interface BillingOrder {
  id: string;
  status: OrderStatus;
  currency: string;
  total: number;
  lines: { product_id: string; kind: "plan" | "addon" | "voucher"; name: string; months: number; amount: number }[];
  created_at: string;
  paid_at: string | null;
  /** Paid orders: the end of the money-back guarantee. */
  refundable_until: string | null;
  refund_requested_at: string | null;
  refunded_at: string | null;
  refund_amount: number | null;
  /** How its payment stands: the page that paid it, else one that received money, else the latest open one. */
  payment: OrderPayment | null;
}

/** A payment page of an order: what it asks for, in its own currency, and what has arrived. */
export interface OrderPayment {
  method: "bank" | "usdt";
  network: Network | null;
  currency: string;
  amount: string;
  received: string;
  status: "open" | "paid";
  /** The page to go back to, while it's open. */
  url: string | null;
}

/** POST checkout/pay: the page that takes the payment. */
export interface PaymentPage {
  url: string;
  method: "bank" | "usdt";
  network: Network | null;
  currency: string;
  amount: string;
  /** What the page asks the payer to send: a transfer can carry a few hundredths more. */
  amount_to_pay: string;
}

/** billing_account(): the signed-in customer's plan and Dedicated IP credits. */
export interface BillingAccount {
  plan: { valid_until: string; max_devices: number } | null;
  credits: Record<string, number>;
  pending_orders: number;
}

export interface CheckoutRequest {
  /** Product ids only: the server sets every amount. */
  items: string[];
  /** One per checkout attempt, so a retry never makes a second order. */
  idempotency_key: string;
  /** The total shown; the server refuses the order (price_changed) if its own differs. */
  expected_total: number;
}

export interface CheckoutResult {
  order: BillingOrder;
  /** Always null: the app opens the payment page with pay(). */
  payment: { url: string } | null;
}

/** One message in the support chat. */
export interface ChatMessage {
  id: number;
  author: "customer" | "staff";
  body: string;
  created_at: string;
}

export interface ChatState {
  /** null: no conversation yet. */
  status: "open" | "closed" | null;
  /** Replies the customer hasn't seen. */
  unread: number;
  messages: ChatMessage[];
}

export function parseChatMessage(raw: unknown): ChatMessage | null {
  if (typeof raw !== "object" || raw === null) return null;
  const r = raw as Record<string, unknown>;
  const created = typeof r.created_at === "string" && !Number.isNaN(Date.parse(r.created_at)) ? r.created_at : null;
  if (
    typeof r.id !== "number" || !Number.isInteger(r.id) || (r.author !== "customer" && r.author !== "staff") ||
    typeof r.body !== "string" || r.body.length > 2000 || !created
  ) {
    return null;
  }
  return { id: r.id, author: r.author, body: r.body, created_at: created };
}

const CLAIM = /^[A-Za-z0-9_-]{43}$/;

function malformed(what: string): never {
  throw new ApiError(0, "malformed_response", `the server's ${what} is malformed`);
}

export function parseExitView(raw: unknown): ExitView {
  if (typeof raw !== "object" || raw === null) malformed("exit status");
  const r = raw as Record<string, unknown>;
  const status = EXIT_STATUSES.find((s) => s === r.status);
  const transport = (["wireguard", "openvpn-udp", "openvpn-tcp"] as const).find((t) => t === r.transport);
  if (
    !status || !transport ||
    typeof r.country_code !== "string" || !/^[A-Z]{2}$/.test(r.country_code) ||
    typeof r.valid_until !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(r.valid_until)
  ) {
    malformed("exit status");
  }
  let wireguard: WireGuardSettings | null = null;
  if (status === "ready" && transport === "wireguard") {
    wireguard = parseWireGuardSettings(r.wireguard);
    if (!wireguard) malformed("tunnel settings");
  }
  const relay = status === "ready" ? parseRelay(r.relay) : null;
  return { status, country_code: r.country_code, transport, valid_until: r.valid_until, wireguard, relay };
}

const isoTime = (v: unknown): string | null =>
  typeof v === "string" && !Number.isNaN(Date.parse(v)) ? new Date(v).toISOString() : null;
const whole = (v: unknown): number | null => (typeof v === "number" && Number.isInteger(v) && v >= 0 ? v : null);
const amountText = (v: unknown): string | null => (typeof v === "string" && /^\d{1,12}(\.\d{1,8})?$/.test(v) ? v : null);
// A payment page: https, or plain http on this machine (the dev mock's pretend page).
const https = (v: unknown): string | null =>
  typeof v === "string" && (/^https:\/\/\S+$/.test(v) || /^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?\/\S*$/.test(v)) ? v : null;

function parsePayment(raw: unknown): OrderPayment | null {
  if (typeof raw !== "object" || raw === null) return null;
  const p = raw as Record<string, unknown>;
  const amount = amountText(p.amount);
  const received = amountText(p.received);
  if (
    (p.method !== "bank" && p.method !== "usdt") || (p.status !== "open" && p.status !== "paid") ||
    typeof p.currency !== "string" || !/^[A-Z]{3,4}$/.test(p.currency) || !amount || !received
  ) {
    return null;
  }
  return {
    method: p.method,
    network: p.network === "trc20" || p.network === "bep20" ? p.network : null,
    currency: p.currency,
    amount,
    received,
    status: p.status,
    url: https(p.url),
  };
}

export function parseOrder(raw: unknown): BillingOrder {
  if (typeof raw !== "object" || raw === null) malformed("order");
  const r = raw as Record<string, unknown>;
  const status = ORDER_STATUSES.find((s) => s === r.status);
  const total = whole(r.total);
  const created = isoTime(r.created_at);
  if (
    !status || total === null || !created || !Array.isArray(r.lines) ||
    typeof r.id !== "string" || !/^[0-9a-f-]{36}$/.test(r.id) ||
    typeof r.currency !== "string" || !/^[A-Z]{3}$/.test(r.currency)
  ) {
    malformed("order");
  }
  const lines = r.lines.flatMap((row): BillingOrder["lines"] => {
    const l = (row ?? {}) as Record<string, unknown>;
    const amount = whole(l.amount);
    const months = whole(l.months);
    if (typeof l.product_id !== "string" || typeof l.name !== "string" || amount === null || months === null) return [];
    const kind = l.kind === "addon" || l.kind === "voucher" ? l.kind : "plan";
    return [{ product_id: l.product_id, kind, name: l.name, months, amount }];
  });
  return {
    id: r.id,
    status,
    currency: r.currency,
    total,
    lines,
    created_at: created,
    paid_at: isoTime(r.paid_at),
    refundable_until: isoTime(r.refundable_until),
    refund_requested_at: isoTime(r.refund_requested_at),
    refunded_at: isoTime(r.refunded_at),
    refund_amount: whole(r.refund_amount),
    payment: parsePayment(r.payment),
  };
}

export function parseAccount(raw: unknown): BillingAccount {
  if (typeof raw !== "object" || raw === null) malformed("account");
  const r = raw as Record<string, unknown>;
  const p = (r.plan ?? null) as Record<string, unknown> | null;
  const until = p ? isoTime(p.valid_until) : null;
  const devices = p ? whole(p.max_devices) : null;
  const credits: Record<string, number> = {};
  if (typeof r.credits === "object" && r.credits !== null) {
    for (const [product, left] of Object.entries(r.credits)) {
      const n = whole(left);
      if (n !== null) credits[product] = n;
    }
  }
  return {
    plan: until && devices ? { valid_until: until, max_devices: devices } : null,
    credits,
    pending_orders: whole(r.pending_orders) ?? 0,
  };
}

export function parseLocations(raw: unknown): VpnLocation[] {
  if (!Array.isArray(raw)) malformed("location list");
  return raw.flatMap((row): VpnLocation[] => {
    if (typeof row !== "object" || row === null) return [];
    const r = row as Record<string, unknown>;
    if (typeof r.country_code !== "string" || !/^[A-Z]{2}$/.test(r.country_code)) return [];
    return [{
      country_code: r.country_code,
      city: typeof r.city === "string" && r.city.length <= 80 ? r.city : null,
      nodes: typeof r.nodes === "number" && Number.isInteger(r.nodes) && r.nodes > 0 ? r.nodes : 1,
      load: typeof r.load === "number" && Number.isFinite(r.load) && r.load >= 0 ? r.load : 0,
      double_vpn: r.double_vpn === true,
    }];
  });
}

/** A server's place in an answer, or null unless it is exactly the expected shape. */
function readPlace(raw: unknown): ServerPlace | null {
  if (typeof raw !== "object" || raw === null) return null;
  const p = raw as Record<string, unknown>;
  if (typeof p.id !== "string" || typeof p.country_code !== "string" || !/^[A-Z]{2}$/.test(p.country_code)) return null;
  return { id: p.id, country_code: p.country_code, city: typeof p.city === "string" ? p.city : null };
}

/**
 * A connect answer. An OpenVPN renewal carries no secret, so the token the
 * device presented is passed in as `held` and kept.
 */
export function parseDeviceSession(raw: unknown, held?: { username: string; password: string }): DeviceSession {
  if (typeof raw !== "object" || raw === null) malformed("connection");
  const r = raw as Record<string, unknown>;
  const session = (r.session ?? {}) as Record<string, unknown>;
  const node = (r.node ?? {}) as Record<string, unknown>;
  const openvpn = session.protocol === "openvpn";
  const settings = openvpn ? parseOpenVpnSession(r.openvpn, held) : parseWireGuardSettings(r.wireguard);
  const expires = typeof session.expires_at === "string" ? Date.parse(session.expires_at) : NaN;
  if (
    !settings || Number.isNaN(expires) ||
    typeof node.id !== "string" || typeof node.country_code !== "string" || !/^[A-Z]{2}$/.test(node.country_code)
  ) {
    malformed("connection");
  }
  // A Double VPN answer names the entry it comes in through; WireGuard only.
  const entry = !openvpn && session.double_vpn === true ? readPlace(r.entry) : null;
  if (!openvpn && session.double_vpn === true && !entry) malformed("connection");
  return {
    expires_at: new Date(expires).toISOString(),
    renewed: session.renewed === true,
    node: { id: node.id, country_code: node.country_code, city: typeof node.city === "string" ? node.city : null },
    entry,
    ...(openvpn ? { openvpn: settings as OpenVpnSettings } : { wireguard: settings as WireGuardSettings }),
  };
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** The account's device list; an entry that isn't exactly the expected shape is left out. */
export function parseDevices(raw: unknown): AccountDevice[] {
  const list = typeof raw === "object" && raw !== null ? (raw as Record<string, unknown>).devices : undefined;
  if (!Array.isArray(list)) malformed("device list");
  return list.flatMap((item): AccountDevice[] => {
    if (typeof item !== "object" || item === null) return [];
    const d = item as Record<string, unknown>;
    const node = (d.node ?? {}) as Record<string, unknown>;
    const protocol = d.protocol === "wireguard" || d.protocol === "openvpn" ? d.protocol : null;
    const wireguard = protocol === "wireguard" ? parseServerSettings(d.wireguard) : null;
    const openvpn = protocol === "openvpn" ? parseOpenVpnServer(d.openvpn) : null;
    const expires = typeof d.expires_at === "string" ? Date.parse(d.expires_at) : NaN;
    if (
      typeof d.device_id !== "string" || !UUID.test(d.device_id) || !protocol || Number.isNaN(expires) ||
      typeof node.id !== "string" || typeof node.country_code !== "string" || !/^[A-Z]{2}$/.test(node.country_code) ||
      (protocol === "wireguard" && !wireguard) || (protocol === "openvpn" && !openvpn)
    ) {
      return [];
    }
    const entry = protocol === "wireguard" && d.double_vpn === true ? readPlace(d.entry) : null;
    return [{
      device_id: d.device_id,
      protocol,
      expires_at: new Date(expires).toISOString(),
      node: {
        id: node.id,
        country_code: node.country_code,
        city: typeof node.city === "string" ? node.city : null,
        online: node.online === true,
      },
      entry: entry && { ...entry, online: (d.entry as Record<string, unknown>).online === true },
      wireguard,
      openvpn,
    }];
  });
}

// The panel is anonymous by design. Its requests carry no Authorization, no
// apikey, no cookies and no Referer: nothing that could tie a redemption to an
// account. (supabase-js functions.invoke would attach the session token, which
// the panel refuses with 400 credential_not_allowed.)
const ANONYMOUS = { credentials: "omit", referrerPolicy: "no-referrer", mode: "cors" } satisfies RequestInit;

export function createApi(endpoints: Endpoints, fetchImpl: typeof fetch = (input, init) => fetch(input, init)) {
  async function call(url: string, init: RequestInit): Promise<unknown> {
    let res: Response;
    try {
      res = await fetchImpl(url, init);
    } catch {
      throw new ApiError(0, "network_error", "could not reach the server");
    }
    const body: unknown = await res.json().catch(() => null);
    if (!res.ok) {
      const b = (typeof body === "object" && body !== null ? body : {}) as Record<string, unknown>;
      throw new ApiError(
        res.status,
        // Edge Functions answer {error, message}; database functions (through
        // PostgREST) put the same machine code in `hint`.
        typeof b.error === "string" ? b.error : typeof b.hint === "string" && /^[a-z_]{1,40}$/.test(b.hint) ? b.hint : `http_${res.status}`,
        typeof b.message === "string" ? b.message : res.statusText || "request failed",
      );
    }
    return body;
  }

  const panel = (route: string) => `${endpoints.panelUrl}/${route}`;
  // The VPN's own calls carry the subscriber's session: they are about the account, by design.
  const signedIn = (accessToken: string, method: string, body?: unknown): RequestInit => ({
    method,
    credentials: "omit",
    referrerPolicy: "no-referrer",
    cache: "no-store",
    headers: {
      authorization: `Bearer ${accessToken}`,
      apikey: endpoints.publishableKey,
      ...(body !== undefined && { "content-type": "application/json" }),
    },
    ...(body !== undefined && { body: JSON.stringify(body) }),
  });
  // Public reads (the price list): the project key, but no session.
  const publicPost = (body: unknown): RequestInit => ({
    method: "POST",
    credentials: "omit",
    referrerPolicy: "no-referrer",
    cache: "no-store",
    headers: { apikey: endpoints.publishableKey, "content-type": "application/json" },
    body: JSON.stringify(body),
  });
  const rpc = (name: string) => `${endpoints.supabaseUrl}/rest/v1/rpc/${name}`;
  const anonymousPost = (body: unknown): RequestInit => ({
    ...ANONYMOUS,
    method: "POST",
    cache: "no-store",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });

  return {
    /**
     * GET /keys: the public keyset every client blinds against, and the countries exits can be built in.
     * The panel lets browsers reuse it for 5 minutes; `fresh` asks the panel again, for a decision that
     * hangs on whether a place is free right now.
     */
    async keyset(options: { fresh?: boolean } = {}): Promise<Keyset> {
      return parseKeyset(await call(panel("keys"), { ...ANONYMOUS, method: "GET", ...(options.fresh && { cache: "no-cache" }) }));
    },

    /** POST voucher-issue: spends one credit on a blind signature. The only call that carries an identity. */
    async issue(accessToken: string, body: { kid: string; blinded_msg: string }): Promise<IssueResponse> {
      const raw = await call(`${endpoints.supabaseUrl}/functions/v1/voucher-issue`, {
        method: "POST",
        credentials: "omit",
        referrerPolicy: "no-referrer",
        cache: "no-store",
        headers: {
          authorization: `Bearer ${accessToken}`,
          apikey: endpoints.publishableKey,
          "content-type": "application/json",
        },
        body: JSON.stringify(body),
      });
      const r = (raw ?? {}) as Record<string, unknown>;
      if (typeof r.kid !== "string" || typeof r.blind_sig !== "string") malformed("signature");
      const left = r.credits_left;
      return {
        kid: r.kid,
        blind_sig: r.blind_sig,
        credits_left: typeof left === "number" && Number.isInteger(left) && left >= 0 ? left : null,
      };
    },

    /** POST /redeem: voucher + device public key -> the claim secret, shown once. */
    async redeem(body: RedeemRequest): Promise<RedeemResponse> {
      const raw = await call(panel("redeem"), anonymousPost(body));
      const r = (raw ?? {}) as Record<string, unknown>;
      if (typeof r.claim !== "string" || !CLAIM.test(r.claim)) malformed("claim");
      return { claim: r.claim, exit: parseExitView(r.exit) };
    },

    /** POST /status: the claim secret -> status, and the tunnel settings once ready. */
    async status(claim: string): Promise<ExitView> {
      return parseExitView(await call(panel("status"), anonymousPost({ claim })));
    },

    /** POST /renew: another voucher on an exit this device holds -> the same exit, its term moved on. */
    async renew(body: RenewRequest): Promise<ExitView> {
      const raw = await call(panel("renew"), anonymousPost(body));
      return parseExitView(((raw ?? {}) as Record<string, unknown>).exit);
    },

    /** POST /rest/v1/rpc/vpn_locations: live shared locations (signed-in users only). */
    async locations(accessToken: string): Promise<VpnLocation[]> {
      return parseLocations(await call(`${endpoints.supabaseUrl}/rest/v1/rpc/vpn_locations`, signedIn(accessToken, "POST", {})));
    },

    /** GET connect: every device on the account, with its server and that server's state. */
    async devices(accessToken: string): Promise<AccountDevice[]> {
      return parseDevices(await call(`${endpoints.supabaseUrl}/functions/v1/connect`, signedIn(accessToken, "GET")));
    },

    /** POST connect: a new session for this device (until the plan ends), or a renewal when the key is the same. */
    async connect(accessToken: string, body: ConnectRequest): Promise<DeviceSession> {
      const held = body.protocol === "openvpn" ? body.renew : undefined;
      return parseDeviceSession(await call(`${endpoints.supabaseUrl}/functions/v1/connect`, signedIn(accessToken, "POST", body)), held);
    },

    /** DELETE connect: ends the device's session; its server drops it within a sync. */
    async disconnect(accessToken: string, deviceId: string): Promise<void> {
      await call(`${endpoints.supabaseUrl}/functions/v1/connect`, signedIn(accessToken, "DELETE", { device_id: deviceId }));
    },

    /**
     * DELETE /functions/v1/account: closes the signed-in account for good. The
     * token must come from a sign-in in the last 10 minutes (401
     * reauthentication_needed otherwise); a staff account is refused (409).
     */
    async deleteAccount(accessToken: string): Promise<void> {
      await call(`${endpoints.supabaseUrl}/functions/v1/account`, signedIn(accessToken, "DELETE"));
    },

    /** POST billing_prices: what is for sale, at today's prices. Anyone may read it. */
    async prices(): Promise<Catalog> {
      try {
        return parseCatalog(await call(rpc("billing_prices"), publicPost({})));
      } catch (e) {
        if (e instanceof ApiError) throw e;
        malformed("price list");
      }
    },

    /** POST legal_current: the terms in force. Anyone may read it. */
    async legalCurrent(): Promise<LegalCurrent> {
      const { accepted_at: _, ...current } = parseLegal(await call(rpc("legal_current"), publicPost({})));
      return current;
    },

    /** POST legal_status: the terms in force, and whether this account has accepted them. */
    async legalStatus(accessToken: string): Promise<LegalStatus> {
      return parseLegal(await call(rpc("legal_status"), signedIn(accessToken, "POST", {})));
    },

    /** POST legal_accept: "I agree" to the version in force, naming the texts shown. */
    async legalAccept(accessToken: string, a: { version: number; terms_sha256: string; aup_sha256: string }): Promise<LegalStatus> {
      return parseLegal(await call(rpc("legal_accept"), signedIn(accessToken, "POST", {
        p_version: a.version,
        p_terms_sha256: a.terms_sha256,
        p_aup_sha256: a.aup_sha256,
      })));
    },

    /** POST billing_account: this account's plan and Dedicated IP credits. */
    async account(accessToken: string): Promise<BillingAccount> {
      return parseAccount(await call(rpc("billing_account"), signedIn(accessToken, "POST", {})));
    },

    /** POST billing_my_orders: this account's latest orders, newest first. */
    async orders(accessToken: string): Promise<BillingOrder[]> {
      const raw = await call(rpc("billing_my_orders"), signedIn(accessToken, "POST", {}));
      if (!Array.isArray(raw)) malformed("order list");
      return raw.map(parseOrder);
    },

    /** POST billing_request_refund: a refund of the unused part, asked for within 14 days of paying. */
    async requestRefund(accessToken: string, orderId: string, reason: string): Promise<BillingOrder> {
      return parseOrder(await call(rpc("billing_request_refund"),
        signedIn(accessToken, "POST", { p_order_id: orderId, p_reason: reason || null })));
    },

    /** POST support_send: a message to us, as the signed-in customer or as a guest holding `key`. */
    async supportSend(accessToken: string | null, key: string | null, body: string): Promise<ChatMessage> {
      const args = { p_key: key, p_body: body };
      const raw = await call(rpc("support_send"), accessToken ? signedIn(accessToken, "POST", args) : publicPost(args));
      return parseChatMessage(raw) ?? malformed("message");
    },

    /** POST support_messages: the messages after `after`; `read` marks replies as seen. */
    async supportMessages(accessToken: string | null, key: string | null, after: number, read: boolean): Promise<ChatState> {
      const args = { p_key: key, p_after: after, p_read: read };
      const raw = (await call(rpc("support_messages"), accessToken ? signedIn(accessToken, "POST", args) : publicPost(args)) ??
        {}) as Record<string, unknown>;
      const messages = Array.isArray(raw.messages) ? raw.messages.map(parseChatMessage) : null;
      if (!messages || messages.some((m) => m === null)) malformed("chat");
      return {
        status: raw.status === "open" || raw.status === "closed" ? raw.status : null,
        unread: typeof raw.unread === "number" && Number.isInteger(raw.unread) && raw.unread >= 0 ? raw.unread : 0,
        messages: messages as ChatMessage[],
      };
    },

    /** POST plan-voucher: spends plan vouchers on this account, a month each; all or none. */
    async redeemPlanVouchers(accessToken: string, vouchers: { kid: string; voucher: string; signature: string }[]): Promise<{
      months_added: number;
      plan: { valid_until: string; max_devices: number };
    }> {
      const raw = (await call(`${endpoints.supabaseUrl}/functions/v1/plan-voucher`, signedIn(accessToken, "POST", {
        vouchers: vouchers.map(({ kid, voucher, signature }) => ({ kid, voucher, signature })),
      })) ?? {}) as Record<string, unknown>;
      const plan = (raw.plan ?? {}) as Record<string, unknown>;
      if (!Number.isInteger(raw.months_added) || typeof plan.valid_until !== "string" || !Number.isInteger(plan.max_devices)) {
        malformed("plan");
      }
      return { months_added: raw.months_added as number, plan: { valid_until: plan.valid_until, max_devices: plan.max_devices as number } };
    },

    /** POST account-key: a new account with no email, and its 24-digit key, shown this once. */
    async createAccountKey(terms: object | null): Promise<string> {
      const url = `${endpoints.supabaseUrl}/functions/v1/account-key`;
      // A single-use puzzle first, so nobody can flood sign-ups without an email.
      const puzzle = (await call(url, publicPost({})) ?? {}) as Record<string, unknown>;
      if (typeof puzzle.challenge !== "string" || typeof puzzle.bits !== "number") malformed("account key puzzle");
      const nonce = await solvePuzzle(puzzle.challenge, puzzle.bits);
      const raw = (await call(url, publicPost({ challenge: puzzle.challenge, nonce, ...(terms ? { terms } : {}) })) ??
        {}) as Record<string, unknown>;
      if (typeof raw.key !== "string" || !/^\d{24}$/.test(raw.key)) malformed("account key");
      return raw.key;
    },

    /** POST billing_payment_options: the ways to pay offered to this visitor (signed in or not). */
    async paymentOptions(accessToken: string | null): Promise<PaymentOptions> {
      return parsePaymentOptions(
        await call(rpc("billing_payment_options"), accessToken ? signedIn(accessToken, "POST", {}) : publicPost({})),
      );
    },

    /** POST checkout/pay: the page where the customer pays their order one way. Never an amount: the server sets it. */
    async pay(accessToken: string, orderId: string, choice: PayChoice): Promise<PaymentPage> {
      const raw = (await call(`${endpoints.supabaseUrl}/functions/v1/checkout/pay`,
        signedIn(accessToken, "POST", { order_id: orderId, method: choice.method, network: choice.network })) ??
        {}) as Record<string, unknown>;
      const p = (raw.payment ?? {}) as Record<string, unknown>;
      const url = https(p.url);
      const amount = amountText(p.amount);
      if (!url || (p.method !== "bank" && p.method !== "usdt") || typeof p.currency !== "string" || !amount) {
        malformed("payment");
      }
      return {
        url,
        method: p.method,
        network: p.network === "trc20" || p.network === "bep20" ? p.network : null,
        currency: p.currency,
        amount,
        amount_to_pay: amountText(p.amount_to_pay) ?? amount,
      };
    },

    /** POST checkout: turns the basket into an order that the server prices itself. */
    async checkout(accessToken: string, body: CheckoutRequest): Promise<CheckoutResult> {
      const raw = (await call(`${endpoints.supabaseUrl}/functions/v1/checkout`, signedIn(accessToken, "POST", body)) ??
        {}) as Record<string, unknown>;
      const payment = (raw.payment ?? null) as Record<string, unknown> | null;
      const url = typeof payment?.url === "string" && /^https:\/\//.test(payment.url) ? payment.url : null;
      return { order: parseOrder(raw.order), payment: url ? { url } : null };
    },
  };
}

export type Api = ReturnType<typeof createApi>;
