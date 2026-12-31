import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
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

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
