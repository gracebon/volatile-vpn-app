import type { Plugin } from "vite";
import { MOCK_ENDPOINTS } from "./src/lib/config.ts";

/** The Supabase origin(s) a build may talk to: the mock's, or the configured project's. */
export function originsFor(mode: string, env: Record<string, string>): string[] {
  const urls = mode === "mock" ? [MOCK_ENDPOINTS.supabaseUrl] : [env.VITE_SUPABASE_URL, env.VITE_PANEL_URL];
  return [...new Set(urls.filter(Boolean).map((u) => new URL(u).origin))];
}

// The built app gets a strict Content-Security-Policy: its own scripts and
// styles only, and network access only to the Supabase origin(s) it was built
// for. The dev server skips it (its client needs inline scripts and a socket).
export function contentSecurityPolicy(origins: string[]): Plugin {
  const policy = [
    "default-src 'none'",
    "script-src 'self'",
    "style-src 'self'",
    "img-src 'self'",
    // Fonts are files of this site too: no font service sees a visitor.
    "font-src 'self'",
    // The installable app: its manifest and its service worker, both from this site.
    "manifest-src 'self'",
    "worker-src 'self'",
    `connect-src ${origins.join(" ")}`,
    "base-uri 'none'",
    "form-action 'none'",
    "object-src 'none'",
  ].join("; ");
  return {
    name: "vvpn-csp",
    apply: "build",
    transformIndexHtml: () => [
      { tag: "meta", attrs: { "http-equiv": "Content-Security-Policy", content: policy }, injectTo: "head-prepend" },
    ],
  };
}
