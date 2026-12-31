// Supabase Auth, used for one thing: proving who spends a credit at
// voucher-issue. auth-js alone (not all of supabase-js) keeps the bundle
// small and makes it impossible to reach the panel through functions.invoke.
import { AuthClient, type GoTrueClient } from "@supabase/auth-js";
import type { Endpoints } from "./api";

export type AuthOptions = {
  /** Where the session lives, so separate clients keep separate sessions. */
  storageKey?: string;
  /** Takes the session an email link brings back. Only the customer's own client does. */
  fromEmailLinks?: boolean;
  /** Kept across page loads and refreshed. Off for a session that should last one task. */
  persist?: boolean;
};

export function createAuth(endpoints: Endpoints, options: AuthOptions = {}): GoTrueClient {
  const { storageKey = "vvpn.auth", fromEmailLinks = false, persist = true } = options;
  return new AuthClient({
    url: `${endpoints.supabaseUrl}/auth/v1`,
    // The headers supabase-js sends: they name the project, not the user.
    headers: { apikey: endpoints.publishableKey, Authorization: `Bearer ${endpoints.publishableKey}` },
    storageKey,
    persistSession: persist,
    autoRefreshToken: persist,
    // PKCE: an email link brings back a one-time code, and only the browser that asked
    // for the email holds the secret that turns it into a session. A session put in an
    // address (#access_token=...) is never taken, so nobody can sign someone else into an
    // account by sending them a link, or slip their own session into the admin console.
    detectSessionInUrl: fromEmailLinks,
    flowType: "pkce",
  });
}

/**
 * A session put in the page address (#access_token=...) is never taken: the console and the
 * buying account don't read the address, and PKCE refuses it. It's wiped from the address
 * bar and history instead of lingering there, before any client starts.
 */
export function dropSessionFromAddress(): void {
  try {
    if (/(^|[#&])(access_token|refresh_token)=/.test(window.location.hash)) {
      window.history.replaceState(null, "", `${window.location.pathname}${window.location.search}#/`);
    }
  } catch {
    // No window (tests): nothing to wipe.
  }
}

