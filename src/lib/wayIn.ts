// A Dedicated IP's way in. Connecting to a Dedicated IP directly shows the
// customer's internet provider the very address websites see, so by default
// its setup comes in through a shared server instead: each shared server
// forwards one port to the Dedicated IP, still encrypted for it. Only the
// setup's endpoint changes; the server can't read the traffic.

/** A shared server a Dedicated IP's device can come in through. */
export interface WayIn {
  id: string;
  country_code: string;
  city: string | null;
  host: string;
}

/** The Dedicated IP's port on every shared server, and the servers to use, best first. */
export interface Relay {
  port: number;
  entries: WayIn[];
}

/** "direct", a shared server's id, or nothing: the best shared server, whichever it is. */
export type WayInChoice = string | undefined;

export const DIRECT = "direct";
const NODE_ID = /^[a-z0-9][a-z0-9-]{0,62}$/;
const IPV4 = /^\d{1,3}(\.\d{1,3}){3}$/;
const COUNTRY = /^[A-Z]{2}$/;

export function isWayInChoice(v: unknown): v is string {
  return typeof v === "string" && (v === DIRECT || NODE_ID.test(v));
}

/** The relay as the server sends it, or null if there is none or it is malformed. */
export function parseRelay(raw: unknown): Relay | null {
  if (typeof raw !== "object" || raw === null) return null;
  const r = raw as Record<string, unknown>;
  if (typeof r.port !== "number" || !Number.isInteger(r.port) || r.port < 53001 || r.port > 53999) return null;
  if (!Array.isArray(r.entries)) return null;
  const entries: WayIn[] = [];
  for (const e of r.entries.slice(0, 32)) {
    if (typeof e !== "object" || e === null) continue;
    const x = e as Record<string, unknown>;
    if (
      typeof x.id === "string" && NODE_ID.test(x.id) && typeof x.country_code === "string" &&
      COUNTRY.test(x.country_code) && typeof x.host === "string" && IPV4.test(x.host) &&
      (x.city === null || x.city === undefined || (typeof x.city === "string" && x.city.length <= 80))
    ) {
      entries.push({ id: x.id, country_code: x.country_code, city: typeof x.city === "string" ? x.city : null, host: x.host });
    }
  }
  return entries.length > 0 ? { port: r.port, entries } : null;
}

/**
 * Where a Dedicated IP's setup connects: through the chosen shared server
 * (or the best one), or directly when asked to or when no shared server can
 * take it. `via` is the shared server, or null for direct.
 */
export function exitRoute(direct: string, relay: Relay | undefined, choice: WayInChoice): { endpoint: string; via: WayIn | null } {
  if (choice === DIRECT || !relay || relay.entries.length === 0) return { endpoint: direct, via: null };
  const via = relay.entries.find((e) => e.id === choice) ?? relay.entries[0];
  return { endpoint: `${via.host}:${relay.port}`, via };
}
