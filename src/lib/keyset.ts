// The panel's public voucher keyset (GET /voucher-redeem/keys) and its parser. Kept apart from
// voucher.ts, which needs the blind-signature library: every page reads the keyset (the landing
// page lists the Dedicated IP countries), but only the pages that make vouchers need the library,
// so it downloads with them and not with the site.
import { fromBase64url } from "./bytes";

const KID = /^[a-z0-9-]{3,40}$/;
const PRODUCT = /^[a-z0-9_]{1,32}$/;
const DAY = /^\d{4}-\d{2}-\d{2}$/;
const COUNTRY = /^[A-Z]{2}$/;

/** One entry of the panel's public keyset (GET /voucher-redeem/keys). */
export interface PublicKeySpec {
  kid: string;
  product: string;
  days: number;
  issue_until: string;
  redeem_until: string;
  public_jwk: { kty: "RSA"; n: string; e: string };
}

export interface Keyset {
  keys: PublicKeySpec[];
  countries: string[];
  /** The version of the terms of service in force, which activating an exit accepts. */
  terms_version: number | null;
}

export class VoucherError extends Error {
  constructor(
    readonly code: "malformed_keyset" | "no_issuing_key" | "bad_signature",
    message: string,
  ) {
    super(message);
  }
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function parseKeySpec(raw: unknown): PublicKeySpec | null {
  if (!isObject(raw) || !isObject(raw.public_jwk)) return null;
  const { kid, product, days, issue_until, redeem_until } = raw;
  const { kty, n, e } = raw.public_jwk;
  const modulus = typeof n === "string" ? fromBase64url(n) : null;
  if (
    typeof kid !== "string" || !KID.test(kid) ||
    typeof product !== "string" || !PRODUCT.test(product) ||
    typeof days !== "number" || !Number.isInteger(days) || days < 1 ||
    typeof issue_until !== "string" || !DAY.test(issue_until) ||
    typeof redeem_until !== "string" || !DAY.test(redeem_until) ||
    kty !== "RSA" || typeof e !== "string" || !fromBase64url(e) ||
    // The panel refuses keys under RSA-2048; so does the device.
    typeof n !== "string" || !modulus || modulus.length < 256
  ) {
    return null;
  }
  return { kid, product, days, issue_until, redeem_until, public_jwk: { kty, n, e } };
}

/**
 * Validates the panel's keyset. A malformed key is dropped rather than
 * trusted; the countries are what the panel can build in, nothing else.
 */
export function parseKeyset(body: unknown): Keyset {
  if (!isObject(body) || !Array.isArray(body.keys) || !Array.isArray(body.countries)) {
    throw new VoucherError("malformed_keyset", "the panel's keyset is malformed");
  }
  const keys = body.keys.map(parseKeySpec).filter((k): k is PublicKeySpec => k !== null);
  const countries = [
    ...new Set(body.countries.filter((c): c is string => typeof c === "string" && COUNTRY.test(c))),
  ];
  const terms = body.terms_version;
  const terms_version = typeof terms === "number" && Number.isInteger(terms) && terms > 0 ? terms : null;
  return { keys, countries, terms_version };
}
