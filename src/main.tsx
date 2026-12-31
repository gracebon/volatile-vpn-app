import { StrictMode } from "react";
import { createRoot, hydrateRoot } from "react-dom/client";
import { App } from "./App";
import { paidOrderFrom } from "./lib/payments";
import { registerServiceWorker } from "./lib/pwa";
import "./styles.css";

// Back from a payment page (?paid=<order id>, plus whatever the payment
// provider added): show that order's payment, at a clean address.
const paid = paidOrderFrom(window.location.search);
if (paid) window.history.replaceState(null, "", `${window.location.pathname}#/app/payment/${paid}`);

// The installable app: works offline and offers updates (built versions only).
registerServiceWorker();

// index.html carries the landing page as the build rendered it (vite.prerender.ts).
// On the landing route the app adopts that markup (hydrates) instead of drawing it
// again, so the first paint is the real one; on any other route it starts afresh.
const root = document.getElementById("root")!;
const tree = (
  <StrictMode>
    <App />
  </StrictMode>
);
const onLanding = !window.location.hash || /^#\/?$/.test(window.location.hash);
if (root.hasAttribute("data-prerendered") && onLanding) {
  hydrateRoot(root, tree);
} else {
  root.removeAttribute("data-prerendered");
  root.textContent = "";
  createRoot(root).render(tree);
}
