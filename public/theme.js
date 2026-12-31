// Restores a dark theme chosen on this device before the first paint, so it
// never flashes light. Light is the default. A file rather than an inline
// script, which the app's Content-Security-Policy would block.
// The browser's own bars take the same colour (the theme-color tag in index.html).
try {
  if (localStorage.getItem("vvpn.theme") === "dark") {
    document.documentElement.dataset.theme = "dark";
    document.querySelector('meta[name="theme-color"]')?.setAttribute("content", "#0b0b0d");
  }
} catch (e) {
  // Storage is blocked: stay light.
}
