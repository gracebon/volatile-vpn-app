// The installable app, on the page's side. In built versions it registers the
// service worker, says when a newer version is ready (it loads only when the
// person chooses, never in the middle of what they're doing), and remembers
// the browser's offer to install the app.
import { useEffect, useState } from "react";

interface InstallPrompt extends Event {
  prompt(): Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
}

let waiting: ServiceWorker | null = null;
let installPrompt: InstallPrompt | null = null;
let reloadWhenReady = false;
const listeners = new Set<() => void>();
const changed = () => listeners.forEach((l) => l());

/** Starts the service worker in a built app. Development and tests run without one. */
export function registerServiceWorker(): void {
  if (typeof window === "undefined") return;
  // The browser offers installing once; keep the offer for the Install button.
  window.addEventListener("beforeinstallprompt", (event) => {
    event.preventDefault();
    installPrompt = event as InstallPrompt;
    changed();
  });
  window.addEventListener("appinstalled", () => {
    installPrompt = null;
    changed();
  });
  if (!import.meta.env.PROD || !("serviceWorker" in navigator)) return;
  navigator.serviceWorker.addEventListener("controllerchange", () => {
    if (reloadWhenReady) window.location.reload();
  });
  window.addEventListener("load", () => {
    navigator.serviceWorker
      .register("/sw.js")
      .then((registration) => {
        const noticeWhenInstalled = (worker: ServiceWorker | null) => {
          worker?.addEventListener("statechange", () => {
            // A newer version is ready, and an older one is running this page.
            if (worker.state === "installed" && navigator.serviceWorker.controller) {
              waiting = worker;
              changed();
            }
          });
        };
        if (registration.waiting && navigator.serviceWorker.controller) {
          waiting = registration.waiting;
          changed();
        }
        registration.addEventListener("updatefound", () => noticeWhenInstalled(registration.installing));
      })
      .catch(() => {
        // The app works without it, just not offline.
      });
  });
}

/** Loads the newer version now. */
export function applyUpdate(): void {
  if (!waiting) return window.location.reload();
  reloadWhenReady = true;
  waiting.postMessage("skip-waiting");
}

/** Whether this page is the installed app, not a browser tab. */
export function isInstalled(): boolean {
  if (typeof window === "undefined") return false; // rendered at build time
  return (
    window.matchMedia("(display-mode: standalone)").matches ||
    (navigator as Navigator & { standalone?: boolean }).standalone === true
  );
}

/** iPhone and iPad browsers install from the Share menu: there's no prompt to show. */
export function installsFromShareMenu(): boolean {
  const ua = navigator.userAgent;
  return /iPad|iPhone|iPod/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1);
}

export type InstallWay = "installed" | "prompt" | "share-menu" | "browser-menu";

export function installWay(): InstallWay {
  if (isInstalled()) return "installed";
  if (installPrompt) return "prompt";
  return installsFromShareMenu() ? "share-menu" : "browser-menu";
}

/** Shows the browser's own install dialog, where it offered one. */
export async function install(): Promise<void> {
  const prompt = installPrompt;
  if (!prompt) return;
  installPrompt = null;
  await prompt.prompt();
  await prompt.userChoice.catch(() => undefined);
  changed();
}

/** Re-renders when a new version is ready or the install offer changes. */
export function usePwa(): { updateReady: boolean; way: InstallWay } {
  const [, tick] = useState(0);
  useEffect(() => {
    const listener = () => tick((n) => n + 1);
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  }, []);
  return { updateReady: waiting !== null, way: installWay() };
}
