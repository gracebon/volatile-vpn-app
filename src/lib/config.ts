import type { Endpoints } from "./api.ts";

/** Mock mode, for development: the app talks to a local stand-in for our server. */
export const MOCK_ENDPOINTS: Endpoints = {
  supabaseUrl: "http://127.0.0.1:59321",
  publishableKey: "mock-publishable-key",
  panelUrl: "http://127.0.0.1:59321/functions/v1/voucher-redeem",
};

function baseUrl(raw: string | undefined, name: string): string {
  let url: URL;
  try {
    url = new URL(raw ?? "");
  } catch {
    throw new Error(`${name} is not set to a URL (see apps/web/.env.example)`);
  }
  const local = url.hostname === "127.0.0.1" || url.hostname === "localhost" || url.hostname === "[::1]";
  if (url.protocol !== "https:" && !(local && url.protocol === "http:")) {
    throw new Error(`${name} must use https (plain http only for a local stack)`);
  }
  return url.href.replace(/\/+$/, "");
}

/** The site's own address until it moves to a domain of its own (VITE_SITE_URL). */
export const DEFAULT_SITE_URL = "https://volatile-vpn.pages.dev";

/**
 * The site's own address, for what other sites read from the page: the link preview and the
 * canonical address. A build setting, so moving to a new domain changes no file. No trailing slash.
 */
export function readSiteUrl(env: Record<string, string | boolean | undefined>): string {
  const raw = typeof env.VITE_SITE_URL === "string" ? env.VITE_SITE_URL.trim() : "";
  const site = baseUrl(raw || DEFAULT_SITE_URL, "VITE_SITE_URL");
  if (/[?#]/.test(site)) throw new Error("VITE_SITE_URL must be the site's address alone, with no ? or #");
  return site;
}

/** Reads the build-time settings (VITE_*); throws a readable message when they are missing. */
export function readEndpoints(env: Record<string, string | boolean | undefined>): Endpoints {
  const str = (key: string) => (typeof env[key] === "string" ? (env[key] as string).trim() : undefined) || undefined;
  const supabaseUrl = baseUrl(str("VITE_SUPABASE_URL"), "VITE_SUPABASE_URL");
  const publishableKey = str("VITE_SUPABASE_PUBLISHABLE_KEY");
  if (!publishableKey) throw new Error("VITE_SUPABASE_PUBLISHABLE_KEY is not set (see apps/web/.env.example)");
  const panel = str("VITE_PANEL_URL");
  return {
    supabaseUrl,
    publishableKey,
    panelUrl: panel ? baseUrl(panel, "VITE_PANEL_URL") : `${supabaseUrl}/functions/v1/voucher-redeem`,
  };
}
