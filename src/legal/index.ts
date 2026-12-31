// The Terms of Service and the Acceptable Use Policy, as the app shows them.
// They are accepted together, and the server knows each version only by the
// SHA-256 of these two texts (legal_current()), so what someone agrees to is
// exactly what they could read. Editing either text is publishing a new
// version, which everyone accepts before their next order or connection.
import AUP from "./acceptable-use.md?raw";
import TERMS from "./terms.md?raw";
// Notices, not agreements: nobody accepts these, so they aren't hashed, and
// they change without a new version (the privacy policy says how changes are
// announced). The transparency report is updated every three months.
import PRIVACY from "./privacy.md?raw";
import TRANSPARENCY from "./transparency.md?raw";
import CHECK from "./check.md?raw";
import type { LegalCurrent } from "../lib/api";

export { AUP, CHECK, PRIVACY, TERMS, TRANSPARENCY };

/** What "I agree" sends: the version in force, and the SHA-256 of the texts shown. */
export interface TermsAcceptance {
  version: number;
  terms_sha256: string;
  aup_sha256: string;
}

async function sha256Hex(text: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

let hashes: Promise<{ terms: string; aup: string }> | null = null;

/** The SHA-256 of the two texts this app shows. */
export function shownHashes(): Promise<{ terms: string; aup: string }> {
  hashes ??= Promise.all([sha256Hex(TERMS), sha256Hex(AUP)]).then(([terms, aup]) => ({ terms, aup }));
  return hashes;
}

/**
 * The acceptance of the version in force, when these are its texts. null when
 * they aren't: this copy of the app is older (or newer) than the server's.
 */
export async function acceptanceOf(current: LegalCurrent): Promise<TermsAcceptance | null> {
  const shown = await shownHashes();
  if (shown.terms !== current.terms_sha256 || shown.aup !== current.aup_sha256) return null;
  return { version: current.version, terms_sha256: shown.terms, aup_sha256: shown.aup };
}
