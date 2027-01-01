// What lives on the device and nowhere else: unspent vouchers, and for each
// exit its claim secret and the device's WireGuard private key. The panel
// keeps only hashes, so losing this data loses the exits (no recovery, by
// design); hence the backup file.
//
// Every change is written to localStorage synchronously, before the network
// call it guards: a redemption is recorded as started (with its key pair)
// before the voucher is sent, so a lost answer can be retried with the same key.
import type { AccountDevice, DeviceSession, ExitStatus, ExitView } from "./api";
import { type OpenVpnSettings, readOpenVpnSettings, sameServer } from "./openvpn";
import type { Transport, Voucher } from "./voucher";
import { DIRECT, isWayInChoice, parseRelay, type Relay } from "./wayIn";
import { type DnsFilter, isDnsFilter, isTunnelMtu, WG_KEY, type WireGuardSettings } from "./wireguard";

export interface RedemptionAttempt {
  country: string;
  transport: Transport;
  private_key: string;
  public_key: string;
  started_at: number;
}

export interface StoredVoucher extends Voucher {
  id: string;
  /** When this device obtained it (local only): redeeming soon after is easier to link. */
  obtained_at: number;
  /** Set while a redemption is in flight or its answer was lost. */
  attempt?: RedemptionAttempt;
  /** The panel answered 409 voucher_spent to this device's own retry: the claim is lost. */
  spent_without_claim?: boolean;
}

export interface StoredExit {
  id: string;
  /** The only credential for the exit. Sent only to /status. */
  claim: string;
  country: string;
  transport: Transport;
  private_key: string;
  public_key: string;
  valid_until: string;
  redeemed_at: number;
  status: ExitStatus;
  /** Last ready settings seen; stale while the exit is rebuilt. */
  wireguard?: WireGuardSettings;
  /** A rebuild changed the settings since the config was last saved or scanned. */
  config_changed?: boolean;
  checked_at?: number;
  /** What its DNS blocks. Only the config's DNS line changes; the server answers each filter on its own address. */
  filter?: DnsFilter;
  /** The filter changed since the device last took its setup. */
  filter_changed?: boolean;
  /** Its settings were shown as a QR code or downloaded, so a change means setting it up again. */
  delivered?: boolean;
  /** The device it's on, as chosen for its kill switch and split tunnelling steps. */
  platform?: Platform;
  /** The shared servers it can be reached through, as last seen. */
  relay?: Relay;
  /** Its way in: "direct", a shared server, or unset for the best shared server. */
  way_in?: string;
  /** The endpoint of the setup the device last took, to tell when the way in changed. */
  delivered_endpoint?: string;
}

export const PLATFORMS = ["iphone", "android", "mac", "windows", "linux"] as const;
export type Platform = (typeof PLATFORMS)[number];

export function isPlatform(v: unknown): v is Platform {
  return typeof v === "string" && (PLATFORMS as readonly string[]).includes(v);
}

/**
 * A device on the shared VPN. A WireGuard device's private key exists only
 * here, and the server knows the public half; a blocked-network device's
 * token secret exists only here, and the server keeps its hash.
 */
export interface StoredDevice {
  /** The device_id sent to connect: one session per device. */
  id: string;
  name: string;
  platform: Platform;
  /** Blocked-network mode: OpenVPN over TCP 443. Absent for WireGuard. */
  protocol?: "openvpn";
  /** WireGuard only. */
  private_key?: string;
  public_key?: string;
  /** The country asked for; null lets the server pick the best location. With Double VPN, where it leaves from. */
  country: string | null;
  created_at: number;
  node_country?: string;
  node_city?: string | null;
  /** Double VPN (WireGuard only): it comes in through one server and leaves from another, in another country. */
  double_vpn?: true;
  /** Double VPN: the server it comes in through, as its last session named it. */
  entry_country?: string;
  entry_city?: string | null;
  wireguard?: WireGuardSettings;
  /** Blocked-network mode's server and token, once it's set up. */
  openvpn?: OpenVpnSettings;
  expires_at?: string;
  /** What its DNS blocks (its config's DNS line); absent for nothing. */
  filter?: DnsFilter;
  /** A new session or filter replaced the settings since the config was last saved or scanned. */
  config_changed?: boolean;
}

export interface Wallet {
  vouchers: StoredVoucher[];
  exits: StoredExit[];
  devices: StoredDevice[];
}

export const EMPTY: Wallet = { vouchers: [], exits: [], devices: [] };
const STORAGE_KEY = "vvpn.wallet.v1";
const BACKUP_FORMAT = "volatile-vpn-backup-v1";

export const newId = (): string => crypto.randomUUID();

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

const str = (v: unknown, re: RegExp): v is string => typeof v === "string" && re.test(v);
const B64URL = /^[A-Za-z0-9_-]+$/;
const DAY = /^\d{4}-\d{2}-\d{2}$/;
const CLAIM = /^[A-Za-z0-9_-]{43}$/;
const COUNTRY = /^[A-Z]{2}$/;
const TRANSPORT = /^(wireguard|openvpn-udp|openvpn-tcp)$/;
const ENDPOINT = /^\d{1,3}(\.\d{1,3}){3}:\d{1,5}$/;

function readVoucher(v: unknown): StoredVoucher | null {
  if (!isRecord(v)) return null;
  if (
    !str(v.kid, /^[a-z0-9-]{3,40}$/) || !str(v.product, /^[a-z0-9_]{1,32}$/) ||
    typeof v.days !== "number" || !str(v.redeem_until, DAY) ||
    !str(v.voucher, B64URL) || !str(v.signature, B64URL)
  ) {
    return null;
  }
  const a = v.attempt;
  const attempt = isRecord(a) && str(a.country, COUNTRY) && str(a.transport, TRANSPORT) &&
      str(a.private_key, WG_KEY) && str(a.public_key, WG_KEY)
    ? {
      country: a.country,
      transport: a.transport as Transport,
      private_key: a.private_key,
      public_key: a.public_key,
      started_at: typeof a.started_at === "number" ? a.started_at : 0,
    }
    : undefined;
  return {
    id: typeof v.id === "string" ? v.id : newId(),
    kid: v.kid,
    product: v.product,
    days: v.days,
    redeem_until: v.redeem_until,
    voucher: v.voucher,
    signature: v.signature,
    obtained_at: typeof v.obtained_at === "number" ? v.obtained_at : 0,
    ...(attempt && { attempt }),
    ...(v.spent_without_claim === true && { spent_without_claim: true }),
  };
}

function readExit(e: unknown): StoredExit | null {
  if (!isRecord(e)) return null;
  if (
    !str(e.claim, CLAIM) || !str(e.country, COUNTRY) || !str(e.transport, TRANSPORT) ||
    !str(e.private_key, WG_KEY) || !str(e.public_key, WG_KEY) || !str(e.valid_until, DAY)
  ) {
    return null;
  }
  const wireguard = readSettings(e.wireguard);
  const relay = parseRelay(e.relay);
  const status = str(e.status, /^(pending|provisioning|ready|failed|expired|suspended)$/) ? e.status as ExitStatus : "pending";
  return {
    id: typeof e.id === "string" ? e.id : newId(),
    claim: e.claim,
    country: e.country,
    transport: e.transport as Transport,
    private_key: e.private_key,
    public_key: e.public_key,
    valid_until: e.valid_until,
    redeemed_at: typeof e.redeemed_at === "number" ? e.redeemed_at : 0,
    status,
    ...(wireguard && { wireguard }),
    ...(e.config_changed === true && { config_changed: true }),
    ...(typeof e.checked_at === "number" && { checked_at: e.checked_at }),
    ...(isDnsFilter(e.filter) && { filter: e.filter }),
    ...(e.filter_changed === true && { filter_changed: true }),
    ...(e.delivered === true && { delivered: true }),
    ...(isPlatform(e.platform) && { platform: e.platform }),
    ...(relay && { relay }),
    ...(isWayInChoice(e.way_in) && { way_in: e.way_in }),
    ...(str(e.delivered_endpoint, ENDPOINT) && { delivered_endpoint: e.delivered_endpoint }),
  };
}

/** Folds a /status answer into a stored exit, flagging settings a rebuild replaced. */
export function applyStatus(e: StoredExit, view: ExitView, now = Date.now()): StoredExit {
  const next = view.wireguard;
  const old = e.wireguard;
  const changed = !!next && !!old &&
    (old.server_public_key !== next.server_public_key || old.preshared_key !== next.preshared_key ||
      old.endpoint !== next.endpoint);
  // A ready answer says which shared servers can take it now; while it's
  // rebuilt, the last ones seen stay.
  const { relay: _seen, ...rest } = e;
  const relay = view.status === "ready" ? view.relay ?? undefined : e.relay;
  // Saved before ways in existed: its device took the direct setup, which it keeps until the customer chooses.
  const legacy = e.delivered && e.delivered_endpoint === undefined && old
    ? { way_in: e.way_in ?? DIRECT, delivered_endpoint: old.endpoint }
    : {};
  return {
    ...rest,
    ...legacy,
    status: view.status,
    valid_until: view.valid_until,
    checked_at: now,
    ...(next && { wireguard: next }),
    ...(changed && { config_changed: true }),
    ...(relay && { relay }),
  };
}

function readSettings(wg: unknown): WireGuardSettings | undefined {
  return isRecord(wg) && str(wg.server_public_key, WG_KEY) && str(wg.preshared_key, WG_KEY) &&
      str(wg.endpoint, /^\d{1,3}(\.\d{1,3}){3}:\d{1,5}$/) && str(wg.address, /^[\d.]+\/\d{1,2}$/) &&
      str(wg.dns, /^[\d.]+$/)
    ? {
      endpoint: wg.endpoint,
      server_public_key: wg.server_public_key,
      preshared_key: wg.preshared_key,
      address: wg.address,
      dns: wg.dns,
      ...(isTunnelMtu(wg.mtu) && { mtu: wg.mtu }),
    }
    : undefined;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function readDevice(d: unknown): StoredDevice | null {
  if (!isRecord(d)) return null;
  const openvpn = d.protocol === "openvpn";
  if (
    !str(d.id, UUID) || typeof d.name !== "string" || d.name.length > 60 ||
    !PLATFORMS.includes(d.platform as Platform) ||
    (!openvpn && (!str(d.private_key, WG_KEY) || !str(d.public_key, WG_KEY)))
  ) {
    return null;
  }
  const wireguard = openvpn ? undefined : readSettings(d.wireguard);
  const ovpn = openvpn ? readOpenVpnSettings(d.openvpn) : null;
  return {
    id: d.id,
    name: d.name,
    platform: d.platform as Platform,
    ...(openvpn
      ? { protocol: "openvpn" as const, ...(ovpn && { openvpn: ovpn }) }
      : { private_key: d.private_key as string, public_key: d.public_key as string }),
    country: str(d.country, COUNTRY) ? d.country : null,
    created_at: typeof d.created_at === "number" ? d.created_at : 0,
    ...(str(d.node_country, COUNTRY) && { node_country: d.node_country }),
    ...(typeof d.node_city === "string" && { node_city: d.node_city }),
    ...(!openvpn && d.double_vpn === true && { double_vpn: true as const }),
    ...(!openvpn && d.double_vpn === true && str(d.entry_country, COUNTRY) && { entry_country: d.entry_country }),
    ...(!openvpn && d.double_vpn === true && typeof d.entry_city === "string" && { entry_city: d.entry_city }),
    ...(wireguard && { wireguard }),
    ...(typeof d.expires_at === "string" && !Number.isNaN(Date.parse(d.expires_at)) && { expires_at: d.expires_at }),
    ...(isDnsFilter(d.filter) && { filter: d.filter }),
    ...(d.config_changed === true && { config_changed: true }),
  };
}

/** Folds a connect answer into a stored device, flagging settings a new session replaced. */
export function applySession(d: StoredDevice, s: DeviceSession): StoredDevice {
  const place = { node_country: s.node.country_code, node_city: s.node.city, expires_at: s.expires_at };
  if (s.openvpn) {
    const old = d.openvpn;
    const next = s.openvpn;
    const changed = !!old && (!sameServer(old, next) || old.username !== next.username || old.password !== next.password);
    return { ...d, ...place, openvpn: next, ...(changed && { config_changed: true }) };
  }
  const old = d.wireguard;
  const next = s.wireguard;
  // Double VPN: where it comes in, as this session has it (another entry means another endpoint).
  const { entry_country: _country, entry_city: _city, ...rest } = d;
  const route = s.entry ? { entry_country: s.entry.country_code, entry_city: s.entry.city } : {};
  if (!next) return { ...rest, ...place, ...route };
  const changed = !!old &&
    (old.server_public_key !== next.server_public_key || old.preshared_key !== next.preshared_key ||
      old.endpoint !== next.endpoint || old.address !== next.address || old.mtu !== next.mtu);
  return { ...rest, ...place, ...route, wireguard: next, ...(changed && { config_changed: true }) };
}

/** Whether the device has a setup to scan or download: its first session came back. */
export function isSetUp(d: StoredDevice): boolean {
  return !!(d.wireguard || d.openvpn);
}

/** Parses a stored wallet or a backup; invalid entries are dropped, never repaired. */
/**
 * How a device set up in this browser stands with its server, from the
 * account's device list (null: the list couldn't be loaded).
 *   ok       its saved setup still matches its server
 *   changed  its server's key or address changed: the device needs the new setup
 *   offline  its server isn't answering
 *   ended    the server no longer has it: the plan ended, or it was removed elsewhere
 *   unknown  the setup never finished, or the list couldn't be loaded
 */
export type DeviceStatus = "ok" | "changed" | "offline" | "ended" | "unknown";

export function deviceStatus(d: StoredDevice, listed: AccountDevice[] | null): DeviceStatus {
  const saved = d.wireguard;
  if (!isSetUp(d) || !listed) return "unknown";
  const s = listed.find((x) => x.device_id === d.id);
  if (!s) return "ended";
  // A Double VPN route needs both of its servers.
  if (!s.node.online || (s.entry && !s.entry.online)) return "offline";
  if (d.openvpn) return s.openvpn && sameServer(s.openvpn, d.openvpn) ? "ok" : "changed";
  if (!saved) return "unknown";
  const wg = s.wireguard;
  if (
    !wg || wg.server_public_key !== saved.server_public_key || wg.endpoint !== saved.endpoint || wg.address !== saved.address
  ) {
    return "changed";
  }
  return "ok";
}

export function readWallet(raw: unknown): Wallet {
  if (!isRecord(raw)) return EMPTY;
  const vouchers = Array.isArray(raw.vouchers) ? raw.vouchers.map(readVoucher) : [];
  const exits = Array.isArray(raw.exits) ? raw.exits.map(readExit) : [];
  const devices = Array.isArray(raw.devices) ? raw.devices.map(readDevice) : [];
  return {
    vouchers: vouchers.filter((v): v is StoredVoucher => v !== null),
    exits: exits.filter((e): e is StoredExit => e !== null),
    devices: devices.filter((d): d is StoredDevice => d !== null),
  };
}

/**
 * Adds what `incoming` holds and `current` lacks. A voucher is known by its
 * signature, an exit by its claim, a device by its id.
 */
export function mergeWallets(current: Wallet, incoming: Wallet): { wallet: Wallet; added: number } {
  const signatures = new Set(current.vouchers.map((v) => v.signature));
  const claims = new Set(current.exits.map((e) => e.claim));
  const ids = new Set(current.devices.map((d) => d.id));
  const vouchers = incoming.vouchers.filter((v) => !signatures.has(v.signature));
  const exits = incoming.exits.filter((e) => !claims.has(e.claim));
  const devices = incoming.devices.filter((d) => !ids.has(d.id));
  return {
    wallet: {
      vouchers: [...current.vouchers, ...vouchers],
      exits: [...current.exits, ...exits],
      devices: [...current.devices, ...devices],
    },
    added: vouchers.length + exits.length + devices.length,
  };
}

export function backupJson(wallet: Wallet, now = new Date()): string {
  return JSON.stringify(
    {
      format: BACKUP_FORMAT,
      created_on: now.toISOString().slice(0, 10),
      warning: "Holds your devices' and Private IPs' private keys. Anyone with this file can use them.",
      ...wallet,
    },
    null,
    2,
  );
}

export function readBackup(text: string): Wallet {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new Error("This file is not a Volatile VPN backup.");
  }
  if (!isRecord(raw) || raw.format !== BACKUP_FORMAT) throw new Error("This file is not a Volatile VPN backup.");
  return readWallet(raw);
}

/**
 * A wallet kept in localStorage and shared by every tab. Falls back to memory
 * when the browser refuses storage, and says so (`persistent`).
 */
export function createWalletStore(storage: Storage | null) {
  const listeners = new Set<() => void>();
  let persistent = storage !== null;
  let wallet = load();

  function load(): Wallet {
    if (!storage) return EMPTY;
    try {
      const text = storage.getItem(STORAGE_KEY);
      return text ? readWallet(JSON.parse(text)) : EMPTY;
    } catch {
      return EMPTY;
    }
  }

  function notify() {
    for (const listener of listeners) listener();
  }

  return {
    get: (): Wallet => wallet,
    isPersistent: (): boolean => persistent,
    subscribe(listener: () => void): () => void {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    /** Applies a change and writes it through before returning. */
    update(change: (w: Wallet) => Wallet): Wallet {
      wallet = change(wallet);
      if (storage) {
        try {
          storage.setItem(STORAGE_KEY, JSON.stringify(wallet));
        } catch {
          persistent = false;
        }
      }
      notify();
      return wallet;
    },
    /** Another tab changed the wallet. */
    reload(): void {
      wallet = load();
      notify();
    },
    storageKey: STORAGE_KEY,
  };
}

export type WalletStore = ReturnType<typeof createWalletStore>;
