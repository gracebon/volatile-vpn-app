// The landing route, rendered to HTML at build time (vite.prerender.ts): the
// whole app as its first render draws it there (signed out, prices loading), so
// the browser shows real content before any script runs, and main.tsx hydrates
// it in place instead of drawing it again.
import { StrictMode } from "react";
import { renderToString } from "react-dom/server";
import { App } from "./App";

export function render(): string {
  return renderToString(<StrictMode><App /></StrictMode>);
}
