// The device's half of a Private IP voucher (RFC 9474, RSABSSA-SHA384-PSS-
// Randomized), ported from tests/voucher-client.ts. The voucher is created and
// blinded here, the issuer signs it blind, and it is unblinded here: billing
// never sees the voucher it signed, and the panel never sees who bought it.
//
//   token = prepare(msg) = 32 random bytes || "vvpn-voucher-v1:<kid>:<nonce>"
//
// Only the pages that make vouchers import this file, so the blind-signature library loads with
// them, not with the site. The keyset every page reads is in keyset.ts.
import { RSABSSA } from "@cloudflare/blindrsa-ts";
import { base64url, fromBase64url, own, randomBytes } from "./bytes";
import type { Api } from "./api";
import { type Keyset, type PublicKeySpec, VoucherError } from "./keyset";

export { type Keyset, parseKeyset, type PublicKeySpec, VoucherError } from "./keyset";

export const suite = RSABSSA.SHA384.PSS.Randomized();

const PREFIX = "vvpn-voucher-v1";

/** A finished voucher: what the panel redeems. Nothing in it names the buyer. */
export interface Voucher {
  kid: string;
  product: string;
  days: number;
  redeem_until: string;
  /** base64url of the prepared token */
  voucher: string;
  /** base64url of the unblinded signature */
  signature: string;
}

/** Today in UTC, the granularity of every date in the voucher flow. */
export const today = (): string => new Date().toISOString().slice(0, 10);

/**
 * The key to buy `product` under today: the first one still issuing, in the
 * panel's order (as tests/voucher-client.ts picks it). Every client applies
 * the same rule to the same public keyset, so all buyers of an epoch share
 * one key, and that crowd is each buyer's anonymity set.
 */
export function issuingKey(keyset: Keyset, product: string, day = today()): PublicKeySpec | null {
  // The one that stops issuing first, so everyone buying this quarter shares one key (their anonymity set).
  const issuing = keyset.keys.filter((k) => k.product === product && day <= k.issue_until);
  return issuing.sort((a, b) => a.issue_until.localeCompare(b.issue_until))[0] ?? null;
}

/** The products on sale today, one issuing key each. */
export function issuingKeys(keyset: Keyset, day = today()): PublicKeySpec[] {
  const products = [...new Set(keyset.keys.map((k) => k.product))];
  return products.map((p) => issuingKey(keyset, p, day)).filter((k): k is PublicKeySpec => k !== null);
}

/** Whether the panel still accepts vouchers signed under `kid` (null: it no longer publishes the key). */
export function redeemable(keyset: Keyset, kid: string, day = today()): boolean | null {
  const key = keyset.keys.find((k) => k.kid === kid);
  return key ? day <= key.redeem_until : null;
}

export function importPublicKey(spec: PublicKeySpec): Promise<CryptoKey> {
  const { n, e } = spec.public_jwk;
  return crypto.subtle.importKey(
    "jwk",
    { kty: "RSA", n, e, alg: "PS384", key_ops: ["verify"], ext: true },
    { name: "RSA-PSS", hash: "SHA-384" },
    true, // blind() reads the modulus back out of the key
    ["verify"],
  );
}

/** The message a client prepares and blinds for key `kid` (nonce: 32 random bytes). */
export function voucherMessage(kid: string, nonce: Uint8Array): Uint8Array<ArrayBuffer> {
  return new TextEncoder().encode(`${PREFIX}:${kid}:${base64url(nonce)}`);
}

/** A voucher in flight: everything needed to unblind the issuer's answer. Never leaves the device. */
export interface BlindedVoucher {
  spec: PublicKeySpec;
  prepared: Uint8Array;
  blindedMsg: Uint8Array;
  inv: Uint8Array;
}

/** Creates a fresh voucher and blinds it: the issuer will sign without seeing it. */
export async function blindVoucher(spec: PublicKeySpec, publicKey: CryptoKey): Promise<BlindedVoucher> {
  const prepared = suite.prepare(voucherMessage(spec.kid, randomBytes(32)));
  const { blindedMsg, inv } = await suite.blind(publicKey, prepared);
  return { spec, prepared, blindedMsg, inv };
}

/** The body of POST /functions/v1/voucher-issue. */
export function issueRequest(blinded: BlindedVoucher): { kid: string; blinded_msg: string } {
  return { kid: blinded.spec.kid, blinded_msg: base64url(blinded.blindedMsg) };
}

/**
 * Unblinds the issuer's signature. finalize() also verifies it against the
 * published key, so an issuer signing with an unpublished key (to tag one
 * buyer) is caught here, before the voucher is ever used.
 */
export async function finalizeVoucher(
  blinded: BlindedVoucher,
  publicKey: CryptoKey,
  blindSig: string,
): Promise<Voucher> {
  const sig = fromBase64url(blindSig);
  if (!sig || sig.length !== blinded.blindedMsg.length) {
    throw new VoucherError("bad_signature", "the issuer's answer is not a signature for this key");
  }
  let signature: Uint8Array;
  try {
    signature = await suite.finalize(publicKey, blinded.prepared, sig, blinded.inv);
  } catch {
    throw new VoucherError("bad_signature", "the issuer's signature does not verify against the published key");
  }
  // The same check the panel runs at redemption, on a copy WebCrypto accepts.
  if (!(await suite.verify(publicKey, own(signature), own(blinded.prepared)))) {
    throw new VoucherError("bad_signature", "the unblinded voucher does not verify");
  }
  const { kid, product, days, redeem_until } = blinded.spec;
  return { kid, product, days, redeem_until, voucher: base64url(blinded.prepared), signature: base64url(signature) };
}

/** The kid inside a prepared token, as the panel parses it; null if it isn't one. */
export function voucherKid(voucher: string): string | null {
  const prepared = fromBase64url(voucher);
  if (!prepared || prepared.length <= 32) return null;
  try {
    const text = new TextDecoder("utf-8", { fatal: true }).decode(prepared.subarray(32));
    return new RegExp(`^${PREFIX}:([a-z0-9-]{3,40}):[A-Za-z0-9_-]{43}$`).exec(text)?.[1] ?? null;
  } catch {
    return null;
  }
}

export type Transport = "wireguard" | "openvpn-udp" | "openvpn-tcp";

/** The body of POST /voucher-redeem/redeem for a WireGuard exit. */
export interface RedeemRequest {
  kid: string;
  voucher: string;
  signature: string;
  country: string;
  transport: "wireguard";
  public_key: string;
  /** The terms of service version the person activating accepted. */
  terms_version: number;
}

/** The body of POST /voucher-redeem/renew: another voucher on an exit this device holds. */
export interface RenewRequest {
  kid: string;
  voucher: string;
  signature: string;
  /** The claim secret of the exit to renew: the same server and address, for the voucher's days more. */
  claim: string;
  /** The terms of service version the person renewing accepted. */
  terms_version: number;
}

export function renewRequest(voucher: Voucher, claim: string, termsVersion: number): RenewRequest {
  return { kid: voucher.kid, voucher: voucher.voucher, signature: voucher.signature, claim, terms_version: termsVersion };
}

export function redeemRequest(voucher: Voucher, country: string, devicePublicKey: string, termsVersion: number): RedeemRequest {
  return {
    kid: voucher.kid,
    voucher: voucher.voucher,
    signature: voucher.signature,
    country,
    transport: "wireguard",
    public_key: devicePublicKey,
    terms_version: termsVersion,
  };
}

/**
 * Turns `count` of the account's credits for `product` into vouchers on this
 * device, one blind signature each, handing each to `keep` as it's made. The
 * only call is voucher-issue, with the token of the account that holds the
 * credits; the voucher itself never leaves the device.
 */
export async function collectVouchers(
  api: Pick<Api, "issue">,
  token: string,
  keyset: Keyset,
  product: string,
  count: number,
  keep: (voucher: Voucher) => void,
): Promise<number> {
  const spec = issuingKey(keyset, product);
  if (!spec) throw new VoucherError("no_issuing_key", `no ${product} voucher key is issuing today`);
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
