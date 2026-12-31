import { useState } from "react";
import { TermsLinks } from "../pages/Legal";
import { accessToken, describeError, useApp } from "../services";
import { Icon } from "./Icon";
import { Card, Notice } from "./ui";

/**
 * The box nothing is pre-ticked in: "I agree to the Terms of Service and the
 * Acceptable Use Policy", with where to read how data is handled. The privacy
 * policy is a notice, not something to agree to, so it sits beside the box.
 */
export function TermsCheckbox({ checked, onChange }: { checked: boolean; onChange: (checked: boolean) => void }) {
  return (
    <label className="check terms-check">
      <input type="checkbox" required checked={checked} onChange={(e) => onChange(e.target.checked)} />
      <span>
        I agree to <TermsLinks />. Our{" "}
        <a href="#/privacy" target="_blank" rel="noopener">
          Privacy Policy
        </a>{" "}
        explains what we keep and why.
      </span>
    </label>
  );
}

/** What auth.signUp() carries so the new account has accepted the terms in force (none if this app is out of date). */
export function useSignUpTerms(): { data?: { terms: object } } {
  const { terms } = useApp();
  const acceptance = terms.data?.acceptance;
  return acceptance ? { data: { terms: acceptance } } : {};
}

/**
 * In place of a dashboard page, until the signed-in customer has accepted
 * the terms in force: new ones, or an account made before there were any.
 * The server refuses orders, Dedicated IP vouchers and connections until
 * then, so this is where the customer finds out why.
 */
export function TermsGate() {
  const { api, auth, terms, termsStatus } = useApp();
  const [agreed, setAgreed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const acceptance = terms.data?.acceptance;

  async function accept() {
    if (!acceptance) return;
    setBusy(true);
    setError(null);
    try {
      await api.legalAccept(await accessToken(auth), acceptance);
      termsStatus.refresh();
    } catch (e) {
      setError(describeError(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card
      className="terms-gate"
      title="Please accept our terms to continue"
      description="You'll need to accept them before you buy, connect a device or activate a Dedicated IP."
    >
      {terms.data && !acceptance ? (
        <div className="stack">
          <Notice tone="warning">Our terms have just changed. Reload the page to read the new version.</Notice>
          <div className="actions">
            <button type="button" className="btn btn-primary" onClick={() => window.location.reload()}>
              <Icon name="refresh" size={18} /> Reload
            </button>
          </div>
        </div>
      ) : (
        <form
          className="form"
          onSubmit={(e) => {
            e.preventDefault();
            void accept();
          }}
        >
          <TermsCheckbox checked={agreed} onChange={setAgreed} />
          {(error || terms.error) && <Notice tone="danger">{error ?? terms.error}</Notice>}
          <div className="actions">
            <button type="submit" className="btn btn-primary" disabled={!agreed || !acceptance || busy}>
              {busy ? "Saving…" : "Agree and continue"}
            </button>
          </div>
        </form>
      )}
    </Card>
  );
}
