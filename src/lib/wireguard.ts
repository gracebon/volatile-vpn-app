// The device's WireGuard identity and its tunnel config. The private key is
// generated here (WebCrypto X25519) and never leaves the device: the panel
// only ever receives the public key, and the config is rendered locally. So
// is its DNS line: our account servers never learn which filter a device uses.
import { base64, fromBase64, fromBase64url } from "./bytes";

/** 32 bytes of base64; the 43rd character carries two zero padding bits (as validate.ts checks). */
export const WG_KEY = /^[A-Za-z0-9+/]{42}[AEIMQUYcgkosw048]=$/;

const OCTET = "(25[0-5]|2[0-4]\\d|1\\d\\d|[1-9]?\\d)";
const IPV4 = new RegExp(`^(${OCTET}\\.){3}${OCTET}$`);
const CIDR4 = new RegExp(`^(${OCTET}\\.){3}${OCTET}/([1-9]|[12]\\d|3[0-2])$`);

// RFC 8410: the PKCS#8 wrapping of a raw X25519 private key.
const PKCS8_X25519 = Uint8Array.of(0x30, 0x2e, 0x02, 0x01, 0x00, 0x30, 0x05, 0x06, 0x03, 0x2b, 0x65, 0x6e, 0x04, 0x22, 0x04, 0x20);

export interface KeyPair {
  privateKey: string;
  publicKey: string;
}

/** RFC 7748 clamping, which `wg genkey` applies too. X25519 clamps anyway, so the public key is unchanged. */
function clamp(scalar: Uint8Array): Uint8Array {
  scalar[0] &= 248;
  scalar[31] &= 127;
  scalar[31] |= 64;
  return scalar;
}

/** The public key of a base64 WireGuard private key (what `wg pubkey` prints). */
export async function publicKeyOf(privateKey: string): Promise<string> {
  const raw = fromBase64(privateKey);
  if (!raw || raw.length !== 32) throw new Error("not a WireGuard private key");
  const pkcs8 = new Uint8Array(PKCS8_X25519.length + 32);
  pkcs8.set(PKCS8_X25519);
  pkcs8.set(raw, PKCS8_X25519.length);
  const key = await crypto.subtle.importKey("pkcs8", pkcs8, { name: "X25519" }, true, ["deriveBits"]);
  const x = (await crypto.subtle.exportKey("jwk", key)).x;
  const pub = x ? fromBase64url(x) : null;
  if (!pub || pub.length !== 32) throw new Error("this browser did not return the public key");
  return base64(pub);
}

/** A fresh device identity, as `wg genkey | tee private | wg pubkey` would make it. */
export async function generateKeyPair(): Promise<KeyPair> {
  const pair = (await crypto.subtle.generateKey({ name: "X25519" }, true, ["deriveBits"])) as CryptoKeyPair;
  const d = (await crypto.subtle.exportKey("jwk", pair.privateKey)).d;
  const scalar = d ? fromBase64url(d) : null;
  if (!scalar || scalar.length !== 32) throw new Error("this browser did not export the private key");
  const privateKey = base64(clamp(scalar));
  const publicKey = base64(new Uint8Array(await crypto.subtle.exportKey("raw", pair.publicKey)));
  // Belt and braces: the pair must agree before the public half is registered.
  if (publicKey !== (await publicKeyOf(privateKey)) || !WG_KEY.test(publicKey)) {
    throw new Error("the generated key pair is inconsistent");
  }
  return { privateKey, publicKey };
}

/** Whether this browser's WebCrypto can make WireGuard keys. */
export async function supportsX25519(): Promise<boolean> {
  try {
    await crypto.subtle.generateKey({ name: "X25519" }, false, ["deriveBits"]);
    return true;
  } catch {
    return false;
  }
}

/** What the panel reports for a ready WireGuard exit, re-validated field by field. */
export interface WireGuardSettings {
  endpoint: string;
  server_public_key: string;
  preshared_key: string;
  address: string;
  dns: string;
  /** Double VPN: the tunnel crosses two of our servers, so its packets must be smaller. */
  mtu?: number;
}

/** An MTU we would ever send: a route through two servers uses 1340. */
export function isTunnelMtu(v: unknown): v is number {
  return typeof v === "number" && Number.isInteger(v) && v >= 1280 && v <= 1420;
}

/**
 * Rebuilds the tunnel settings from the panel's answer, refusing anything
 * that is not exactly the expected shape. The config file is rendered from
 * these fields alone and never from the panel's own template, so a
 * compromised panel cannot slip extra lines (a PostUp command, say) into a
 * file that wg-quick runs as root.
 */
export function parseWireGuardSettings(raw: unknown): WireGuardSettings | null {
  if (typeof raw !== "object" || raw === null) return null;
  const wg = raw as Record<string, unknown>;
  const { endpoint_host: host, port, server_public_key, preshared_key, address, dns, mtu } = wg;
  if (
    typeof host !== "string" || !IPV4.test(host) ||
    typeof port !== "number" || !Number.isInteger(port) || port < 1 || port > 65535 ||
    typeof server_public_key !== "string" || !WG_KEY.test(server_public_key) ||
    typeof preshared_key !== "string" || !WG_KEY.test(preshared_key) ||
    typeof address !== "string" || !CIDR4.test(address) ||
    typeof dns !== "string" || !IPV4.test(dns) ||
    (mtu !== undefined && mtu !== null && !isTunnelMtu(mtu))
  ) {
    return null;
  }
  return { endpoint: `${host}:${port}`, server_public_key, preshared_key, address, dns, ...(isTunnelMtu(mtu) && { mtu }) };
}

/** What a saved setup must still match on its server, from the account's device list. */
export interface ServerSettings {
  endpoint: string;
  server_public_key: string;
  address: string;
}

/** The device list's WireGuard part, refused unless it is exactly the expected shape. */
export function parseServerSettings(raw: unknown): ServerSettings | null {
  if (typeof raw !== "object" || raw === null) return null;
  const { endpoint_host: host, port, server_public_key, address } = raw as Record<string, unknown>;
  if (
    typeof host !== "string" || !IPV4.test(host) ||
    typeof port !== "number" || !Number.isInteger(port) || port < 1 || port > 65535 ||
    typeof server_public_key !== "string" || !WG_KEY.test(server_public_key) ||
    typeof address !== "string" || !CIDR4.test(address)
  ) {
    return null;
  }
  return { endpoint: `${host}:${port}`, server_public_key, address };
}

/**
 * What a device's DNS blocks, chosen in its setup. Each choice is an address
 * that every one of our servers answers the same way, so a saved setup keeps
 * it on any server. Shield answers like the server's own resolver, except
 * that ad, tracker and malware names don't exist; the Family filter also
 * leaves out adult and gambling sites. Without a choice, the DNS line is the
 * server's own resolver, which blocks nothing.
 */
export const DNS_FILTERS = { shield: "10.53.0.2", family: "10.53.0.3" } as const;
export type DnsFilter = keyof typeof DNS_FILTERS;

export function isDnsFilter(v: unknown): v is DnsFilter {
  return typeof v === "string" && Object.hasOwn(DNS_FILTERS, v);
}

/**
 * The same wg-quick file the panel's template describes, with this device's
 * private key in place, its DNS line on the filter it chose, if any, and the
 * smaller MTU a Double VPN route needs.
 */
export function renderConfig(privateKey: string, s: WireGuardSettings, filter?: DnsFilter): string {
  if (!WG_KEY.test(privateKey)) throw new Error("not a WireGuard private key");
  if (filter !== undefined && !isDnsFilter(filter)) throw new Error("not a DNS filter");
  if (s.mtu !== undefined && !isTunnelMtu(s.mtu)) throw new Error("not a tunnel MTU");
  return [
    "[Interface]",
    `PrivateKey = ${privateKey}`,
    `Address = ${s.address}`,
    `DNS = ${filter ? DNS_FILTERS[filter] : s.dns}`,
    ...(s.mtu ? [`MTU = ${s.mtu}`] : []),
    "",
    "[Peer]",
    `PublicKey = ${s.server_public_key}`,
    `PresharedKey = ${s.preshared_key}`,
    `Endpoint = ${s.endpoint}`,
    // ::/0 too: IPv6 enters the tunnel and is refused there, never leaks.
    "AllowedIPs = 0.0.0.0/0, ::/0",
    "PersistentKeepalive = 25",
    "",
  ].join("\n");
}

/**
 * The download's name. WireGuard apps name the tunnel after the file, and
 * wg-quick uses it as the interface name: at most 15 of [a-zA-Z0-9_=+.-].
 */
export function configFileName(country: string, n = 1): string {
  const base = `volatile-${country.toLowerCase().replace(/[^a-z]/g, "")}`;
  return `${n > 1 ? `${base}-${n}`.slice(0, 15) : base}.conf`;
}
