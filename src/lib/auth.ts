// Supabase Auth, used for one thing: proving who spends a credit at
// voucher-issue. auth-js alone (not all of supabase-js) keeps the bundle
// small and makes it impossible to reach the panel through functions.invoke.
import { AuthClient, type GoTrueClient } from "@supabase/auth-js";
import type { Endpoints } from "./api";

/** storageKey: where the session lives, so separate clients keep separate sessions. */
export function createAuth(endpoints: Endpoints, storageKey = "vvpn.auth"): GoTrueClient {
  return new AuthClient({
    url: `${endpoints.supabaseUrl}/auth/v1`,
    // The headers supabase-js sends: they name the project, not the user.
    headers: { apikey: endpoints.publishableKey, Authorization: `Bearer ${endpoints.publishableKey}` },
    storageKey,
    persistSession: true,
    autoRefreshToken: true,
    // Email confirmation links land back here with the session in the URL fragment.
    detectSessionInUrl: true,
    flowType: "implicit",
  });
}
