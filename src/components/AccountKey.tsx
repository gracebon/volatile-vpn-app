import { type FormEvent, useState } from "react";
import { formatKey, keyCredentials } from "../lib/accountKey";
import { ApiError } from "../lib/api";
import { download } from "../lib/format";
import { describeError, useApp } from "../services";
import { Icon } from "./Icon";
import { TermsCheckbox, useSignUpTerms } from "./Terms";
import { CopyButton, Field, Notice, PasswordInput } from "./ui";

/** Why signing in with a key failed, in words a customer can act on. */
function keyMessage(e: unknown): string {
  const code = typeof e === "object" && e !== null && "code" in e ? String((e as { code?: unknown }).code) : "";
  if (code === "invalid_credentials") return "That key doesn't open an account. Check the 24 digits and try again.";
  if (code === "over_request_rate_limit") return "Too many attempts. Please wait a few minutes and try again.";
  if (e instanceof Error && e.name === "AuthRetryableFetchError") {
    return "We couldn't reach our servers. Check your internet connection and try again.";
  }
  return "We couldn't sign you in. Please try again.";
}

const keyFile = (key: string) =>
  `Volatile VPN account key\n\n${formatKey(key)}\n\n` +
  "This key is the only way into your account. Keep it somewhere safe and private.\n" +
  "Nobody can recover it if it's lost, not even us.\n";

/**
 * Create an account with no email. The server makes the key and shows it here
 * once; the account is only signed in after the customer says it's saved, so
 * the page around this (which moves on at sign-in) can't hide it too soon.
 */
export function KeySignUp() {
  const { api, auth } = useApp();
  const signUpTerms = useSignUpTerms();
  const [agreed, setAgreed] = useState(false);
  const [key, setKey] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function create() {
    if (!agreed) {
      setError("Please accept the Terms of Service and the Acceptable Use Policy to create your account.");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      setKey(await api.createAccountKey(signUpTerms.data?.terms ?? null));
    } catch (e) {
      setError(
        e instanceof ApiError && e.code === "too_many_new_accounts"
          ? "Many accounts were made just now. Please try again in a few minutes."
          : describeError(e),
      );
    } finally {
      setBusy(false);
    }
  }

  async function enter(e: FormEvent) {
    e.preventDefault();
    const creds = key ? keyCredentials(key) : null;
    if (!creds || !saved) return;
    setBusy(true);
    setError(null);
    const { error } = await auth.signInWithPassword(creds);
    if (error) {
      setError(keyMessage(error));
      setBusy(false);
    }
    // Signed in: the page around this carries on.
  }

  if (!key) {
    return (
      <div className="form">
        <p className="muted small">
          No email needed. We make you an account key: 24 digits that are the only way into your account. Nothing ties
          it to you, and nobody can recover it, so you'll save it on the next step.
        </p>
        <TermsCheckbox checked={agreed} onChange={setAgreed} />
        {error && <Notice tone="danger">{error}</Notice>}
        <button type="button" className="btn btn-primary btn-block" disabled={busy} onClick={() => void create()}>
          {busy ? "Please wait…" : "Create my account key"}
        </button>
      </div>
    );
  }
  return (
    <form className="form" onSubmit={enter}>
      <div className="key-box">
        <span className="key-label">Your account key</span>
        {/* Two rows of three groups: balanced on any width, and easy to read aloud or copy by hand. */}
        <code className="key-value">
          <span>{formatKey(key).slice(0, 14)}</span>
          <span>{formatKey(key).slice(15)}</span>
        </code>
        <div className="actions">
          <CopyButton text={formatKey(key)} />
          <button type="button" className="btn btn-secondary btn-sm" onClick={() => download("volatile-vpn-account-key.txt", keyFile(key))}>
            <Icon name="download" size={16} /> Download
          </button>
        </div>
      </div>
      <Notice tone="warning" title="Save it now">
        This key is the only way into your account. We can't show it again or recover it, so keep it in a password manager
        or somewhere private.
      </Notice>
      <label className="check">
        <input type="checkbox" checked={saved} onChange={(e) => setSaved(e.target.checked)} />
        <span>I've saved my account key</span>
      </label>
      {error && <Notice tone="danger">{error}</Notice>}
      <button type="submit" className="btn btn-primary btn-block" disabled={busy || !saved}>
        {busy ? "Please wait…" : "Continue"}
      </button>
    </form>
  );
}

/** Sign in with an account key. */
export function KeySignIn() {
  const { auth } = useApp();
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(e: FormEvent) {
    e.preventDefault();
    const creds = keyCredentials(input);
    if (!creds) {
      setError("An account key is 24 digits. Check it and try again.");
      return;
    }
    setBusy(true);
    setError(null);
    const { error } = await auth.signInWithPassword(creds);
    if (error) setError(keyMessage(error));
    setBusy(false);
  }

  return (
    <form className="form" onSubmit={submit}>
      <Field label="Account key" hint="The 24 digits you saved. Spaces don't matter.">
        {(id) => <PasswordInput id={id} value={input} onChange={setInput} autoComplete="current-password" />}
      </Field>
      {error && <Notice tone="danger">{error}</Notice>}
      <button type="submit" className="btn btn-primary btn-block" disabled={busy}>
        {busy ? "Please wait…" : "Sign in"}
      </button>
    </form>
  );
}

/** The switch between signing up or in with an email, or with an account key. */
export function MethodSwitch({ method, onChange }: { method: "email" | "key"; onChange: (m: "email" | "key") => void }) {
  return (
    <button type="button" className="link-button method-switch" onClick={() => onChange(method === "email" ? "key" : "email")}>
      {method === "email" ? "No email? Use an account key instead" : "Use an email and password instead"}
    </button>
  );
}
