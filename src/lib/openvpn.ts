// Blocked-network mode: a device's OpenVPN setup, for networks that block
// VPNs. It connects over TCP port 443, the port secure websites use, with the
// same quantum-resistant key exchange (X25519MLKEM768) as our WireGuard
// setups. The server signs in each device with a token: a username and a
// secret our server shows this device once, when it's made. Only this device
// keeps the secret; our servers keep its SHA-256. The .ovpn file is rendered
// here from checked fields alone, like the WireGuard file.
import { DNS_FILTERS, type DnsFilter, isDnsFilter } from "./wireguard";

/** What a blocked-network setup needs, as this device keeps it. */
export interface OpenVpnSettings {
  /** The server's address. */
  remote: string;
  /** Always 443: our servers give blocked-network devices nothing else. */
  port: number;
  /** The SHA-256 of the server's certificate, which the file pins. */
  server_fingerprint: string;
  /** The device's token: its id, and the secret only this device holds. */
  username: string;
  password: string;
}

/** What a saved setup must still match on its server, from the account's device list. */
export interface OpenVpnServer {
  remote: string;
  port: number;
  server_fingerprint: string;
}

const OCTET = "(25[0-5]|2[0-4]\\d|1\\d\\d|[1-9]?\\d)";
const IPV4 = new RegExp(`^(${OCTET}\\.){3}${OCTET}$`);
const HOSTNAME = /^(?=.{1,253}$)([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/i;
const FINGERPRINT = /^([0-9A-F]{2}:){31}[0-9A-F]{2}$/;
/** As our server mints them; renewals present the same pair. */
export const TOKEN_ID = /^[A-Za-z0-9_-]{8,128}$/;
export const TOKEN_SECRET = /^[A-Za-z0-9_-]{16,512}$/;

function server(raw: unknown, portField: "tcp_port"): OpenVpnServer | null {
  if (typeof raw !== "object" || raw === null) return null;
  const r = raw as Record<string, unknown>;
  const remote = r.remote;
  const port = r[portField];
  const fingerprint = typeof r.server_fingerprint === "string" ? r.server_fingerprint.toUpperCase() : null;
  if (
    typeof remote !== "string" || !(IPV4.test(remote) || HOSTNAME.test(remote)) ||
    port !== 443 || !fingerprint || !FINGERPRINT.test(fingerprint)
  ) {
    return null;
  }
  return { remote, port, server_fingerprint: fingerprint };
}

/**
 * A connect answer's OpenVPN part, refused unless it is exactly the expected
 * shape. The secret comes only when the token is new; on a renewal the
 * device presents the one it holds, passed in as `held`.
 */
export function parseOpenVpnSession(raw: unknown, held?: { username: string; password: string }): OpenVpnSettings | null {
  const s = server(raw, "tcp_port");
  if (!s) return null;
  const r = raw as Record<string, unknown>;
  const username = r.username;
  const password = typeof r.password === "string" ? r.password : held?.password;
  if (
    typeof username !== "string" || !TOKEN_ID.test(username) || typeof password !== "string" ||
    !TOKEN_SECRET.test(password) || (held && held.username !== username)
  ) {
    return null;
  }
  return { ...s, username, password };
}

/** A saved setup, as this device stored it; null unless it is exactly that shape. */
export function readOpenVpnSettings(raw: unknown): OpenVpnSettings | null {
  if (typeof raw !== "object" || raw === null) return null;
  const r = raw as Record<string, unknown>;
  if (typeof r.username !== "string" || typeof r.password !== "string") return null;
  return parseOpenVpnSession({ ...r, tcp_port: r.port }, { username: r.username, password: r.password });
}

/** The device list's OpenVPN part, refused unless it is exactly the expected shape. */
export function parseOpenVpnServer(raw: unknown): OpenVpnServer | null {
  return server(raw, "tcp_port");
}

/** Whether a saved setup still names this server. */
export function sameServer(a: OpenVpnServer, b: OpenVpnServer): boolean {
  return a.remote === b.remote && a.port === b.port && a.server_fingerprint === b.server_fingerprint;
}

/**
 * The .ovpn file. Every app we name for it reads these lines: OpenVPN Connect
 * (OpenVPN 3) and OpenVPN 2.7 or later. The server's certificate is pinned by
 * its fingerprint, as there's no certificate authority to trust; the token
 * sits inline, so the app signs in without asking. A DNS filter replaces the
 * server's DNS with its own address. Connect applies the DNS line itself;
 * OpenVPN 2 on Linux only with --dns-updown force, which setup asks for.
 */
export function renderOvpn(s: OpenVpnSettings, filter?: DnsFilter): string {
  const settings = parseOpenVpnSession({ ...s, tcp_port: s.port }, s);
  if (!settings) throw new Error("not an OpenVPN setup");
  if (filter !== undefined && !isDnsFilter(filter)) throw new Error("not a DNS filter");
  return [
    "# Volatile VPN: blocked-network mode, OpenVPN over TCP 443.",
    "client",
    "dev tun",
    "proto tcp-client",
    `remote ${settings.remote} ${settings.port}`,
    "nobind",
    "persist-tun",
    `peer-fingerprint ${settings.server_fingerprint}`,
    "tls-version-min 1.3",
    "tls-groups X25519MLKEM768",
    ...(filter ? ['pull-filter ignore "dhcp-option DNS"', `dhcp-option DNS ${DNS_FILTERS[filter]}`] : []),
    "verb 3",
    "<auth-user-pass>",
    settings.username,
    settings.password,
    "</auth-user-pass>",
    "",
  ].join("\n");
}

/** The download's name. OpenVPN apps name the connection after it. */
export function ovpnFileName(country: string, n = 1): string {
  const base = `volatile-${country.toLowerCase().replace(/[^a-z]/g, "")}-tcp`;
  return `${n > 1 ? `${base}-${n}` : base}.ovpn`;
}
