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
// The landing page's build-time copy is in index.html for every route: on any
// other route it stays hidden until the app replaces it (styles.css).
if (location.hash && !/^#\/?$/.test(location.hash)) document.documentElement.classList.add("not-landing");
