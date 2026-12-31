// Restores a dark theme chosen on this device before the first paint, so it
// never flashes light. Light is the default. A file rather than an inline
// script, which the app's Content-Security-Policy would block.
try {
  if (localStorage.getItem("vvpn.theme") === "dark") document.documentElement.dataset.theme = "dark";
} catch (e) {
  // Storage is blocked: stay light.
}
