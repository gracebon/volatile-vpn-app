import { useEffect, useState } from "react";
import { Logo } from "../components/Logo";
import { ThemeToggle } from "../components/ThemeToggle";
import { AUP, CHECK, PRIVACY, TERMS, TRANSPARENCY } from "../legal";
import { Markdown } from "../lib/markdown";

export type LegalDoc = "terms" | "acceptable-use" | "privacy" | "transparency" | "check";

const DOCS: Record<LegalDoc, { title: string; text: string }> = {
  terms: { title: "Terms of Service", text: TERMS },
  "acceptable-use": { title: "Acceptable Use Policy", text: AUP },
  privacy: { title: "Privacy Policy", text: PRIVACY },
  transparency: { title: "Transparency report", text: TRANSPARENCY },
  check: { title: "Check it yourself", text: CHECK },
};

/** A public page (terms, use policy, privacy policy, transparency report or how to check us), for anyone, signed in or not. */
export function LegalPage({ doc }: { doc: LegalDoc }) {
  return (
    <div className="legal-page">
      <PublicHeader />
      <main className="container narrow legal">
        <nav className="legal-tabs" aria-label="Policies and proof">
          {(Object.keys(DOCS) as LegalDoc[]).map((d) => (
            <a key={d} href={`#/${d}`} aria-current={doc === d ? "page" : undefined}>
              {DOCS[d].title}
            </a>
          ))}
        </nav>
        <article className="legal-doc">
          <Markdown text={DOCS[doc].text} />
        </article>
      </main>
      <SiteFooter />
    </div>
  );
}

/** The header of the public pages that aren't the home page: the logo home, and the theme. */
export function PublicHeader() {
  return (
    <header className="site-header">
      <div className="container site-header-inner">
        <a href="#/" className="site-logo" aria-label="Volatile VPN home">
          <Logo height={46} />
        </a>
        <div className="site-actions">
          <ThemeToggle />
        </div>
      </div>
    </header>
  );
}

/** The footer every public page shares: the legal links live here. */
export function SiteFooter() {
  return (
    <footer className="site-footer">
      <div className="container site-footer-inner">
        <Logo height={32} />
        <nav className="site-footer-links" aria-label="Policies and proof">
          <a href="#/terms">Terms of Service</a>
          <a href="#/acceptable-use">Acceptable Use Policy</a>
          <a href="#/privacy">Privacy Policy</a>
          <a href="#/transparency">Transparency report</a>
          <a href="#/check">Check it yourself</a>
          <a href="#/faq">FAQ</a>
        </nav>
        <p>© <ThisYear />Ekweforge Technologies Limited</p>
      </div>
    </footer>
  );
}

/** "the Terms of Service and the Acceptable Use Policy", as links that open beside the form. */
export function TermsLinks() {
  return (
    <>
      the{" "}
      <a href="#/terms" target="_blank" rel="noopener">
        Terms of Service
      </a>{" "}
      and the{" "}
      <a href="#/acceptable-use" target="_blank" rel="noopener">
        Acceptable Use Policy
      </a>
    </>
  );
}

/**
 * The year, added once the page is running: the build-time copy of the landing page
 * (vite.prerender.ts) has none, so every build of the same code is byte for byte the
 * same, and the first render in the browser matches it so hydration keeps it.
 */
function ThisYear() {
  const [year, setYear] = useState("");
  useEffect(() => setYear(`${new Date().getFullYear()} `), []);
  return <>{year}</>;
}
