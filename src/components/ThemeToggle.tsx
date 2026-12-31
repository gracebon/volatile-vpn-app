import { useEffect, useState } from "react";
import { Icon } from "./Icon";

// Light by default. Choosing dark is remembered on this device, and
// public/theme.js applies it before the first paint.
export type Theme = "light" | "dark";
const KEY = "vvpn.theme";

export function currentTheme(): Theme {
  return document.documentElement.dataset.theme === "dark" ? "dark" : "light";
}

/** The browser's and the installed app's bars, in the page's background colour. */
const BAR_COLOUR: Record<Theme, string> = { light: "#f7f8fa", dark: "#0b0b0d" };

export function applyTheme(theme: Theme): void {
  if (theme === "dark") document.documentElement.dataset.theme = "dark";
  else delete document.documentElement.dataset.theme;
  document.querySelector('meta[name="theme-color"]')?.setAttribute("content", BAR_COLOUR[theme]);
  try {
    localStorage.setItem(KEY, theme);
  } catch {
    // Not remembered; it still applies to this visit.
  }
  window.dispatchEvent(new Event("vvpn-theme"));
}

/** The current theme, kept in step with every other switch on the page. */
export function useTheme(): Theme {
  const [theme, setTheme] = useState<Theme>(currentTheme);
  useEffect(() => {
    const sync = () => setTheme(currentTheme());
    window.addEventListener("vvpn-theme", sync);
    return () => window.removeEventListener("vvpn-theme", sync);
  }, []);
  return theme;
}

export function ThemeToggle() {
  const theme = useTheme();
  const next: Theme = theme === "dark" ? "light" : "dark";
  return (
    <button
      type="button"
      className="icon-btn"
      aria-label={`Switch to ${next} mode`}
      title={`Switch to ${next} mode`}
      onClick={() => applyTheme(next)}
    >
      <Icon name={theme === "dark" ? "sun" : "moon"} size={18} />
    </button>
  );
}
