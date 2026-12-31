// Accounts without an email, the app's half: the server draws the key. An
// account key is 24 digits, shown once when the
// account is made. Its first 8 name the account, whose address in Auth is
// <those digits>@account.invalid (a domain that never takes mail); the other 16
// are its password. Nobody can recover a lost key: there is no address to send
// anything to.

export const KEY_DOMAIN = "account.invalid";
const KEY_DIGITS = 24;
const ID_DIGITS = 8;

/** A key as typed or pasted (spaces, dashes and all), as its 24 digits; null if it isn't one. */
export function normalizeKey(input: string): string | null {
  const digits = input.replace(/[\s-]/g, "");
  return /^\d+$/.test(digits) && digits.length === KEY_DIGITS ? digits : null;
}

/** "4821 3907 5512 6640 7319 2085": groups of four, easier to copy by hand. */
export const formatKey = (key: string): string => key.replace(/\D/g, "").replace(/(\d{4})(?=\d)/g, "$1 ");

/** What Auth signs a key account in with. */
export function keyCredentials(input: string): { email: string; password: string } | null {
  const key = normalizeKey(input);
  return key ? { email: `${key.slice(0, ID_DIGITS)}@${KEY_DOMAIN}`, password: key.slice(ID_DIGITS) } : null;
}

export const isKeyAccount = (email: string | null | undefined): boolean =>
  !!email && email.toLowerCase().endsWith(`@${KEY_DOMAIN}`);

/** A key account's number, "4821 3907"; null for an email account. */
export function accountNumber(email: string | null | undefined): string | null {
  if (!email || !isKeyAccount(email)) return null;
  const id = email.split("@")[0];
  return /^\d{8}$/.test(id) ? `${id.slice(0, 4)} ${id.slice(4)}` : null;
}

/** How to name an account to a person: its email, or "Account 4821 3907". */
export function accountLabel(email: string | null | undefined): string {
  const number = accountNumber(email);
  return number ? `Account ${number}` : email ?? "";
}

/** Whether a key typed again (to close the account, say) is this account's. */
export function keyMatches(input: string, email: string | null | undefined): boolean {
  const creds = keyCredentials(input);
  return !!creds && !!email && creds.email === email.toLowerCase();
}

/**
 * Solves the account-key function's puzzle: a nonce whose SHA-256 with the challenge
 * starts with `bits` zero bits, as the server checks it. About a
 * second while sign-ups are quiet; it gets dearer only in a flood.
 */
export async function solvePuzzle(challenge: string, bits: number): Promise<string> {
  const encoder = new TextEncoder();
  for (let nonce = 0; ; nonce++) {
    const hash = new Uint8Array(await crypto.subtle.digest("SHA-256", encoder.encode(`${challenge}:${nonce}`)));
    let zeros = 0;
    for (const b of hash) {
      if (b === 0) {
        zeros += 8;
        continue;
      }
      zeros += Math.clz32(b) - 24;
      break;
    }
    if (zeros >= bits) return String(nonce);
  }
}

