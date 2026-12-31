import { type FormEvent, useState } from "react";
import { useApp } from "../services";
import { KeySignIn, KeySignUp, MethodSwitch } from "./AccountKey";
import { Icon } from "./Icon";
import { TermsCheckbox, useSignUpTerms } from "./Terms";
import { Field, Notice, PasswordInput } from "./ui";

export type AuthMode = "signin" | "signup" | "forgot" | "reset";

/** Supabase Auth's error codes, in words a customer can act on. */
export function authMessage(e: unknown, mode: AuthMode): string {
  const code = typeof e === "object" && e !== null && "code" in e ? String((e as { code?: unknown }).code) : "";
  switch (code) {
    case "invalid_credentials":
      return "That email and password don't match. Please try again.";
    case "user_already_exists":
    case "email_exists":
      return "There's already an account with this email. Sign in instead.";
    case "weak_password":
      return "Please choose a stronger password, at least 6 characters long.";
    case "same_password":
      return "Your new password must be different from your current one.";
    case "email_not_confirmed":
      return "Please confirm your email first: check your inbox for our link.";
    case "email_address_invalid":
    case "validation_failed":
      return "Please enter a valid email address.";
    case "over_email_send_rate_limit":
    case "over_request_rate_limit":
      return "Too many attempts. Please wait a few minutes and try again.";
    case "signup_disabled":
      return "New accounts are paused right now. Please try again later.";
  }
  if (e instanceof Error && e.name === "AuthRetryableFetchError") {
    return "We couldn't reach our servers. Check your internet connection and try again.";
  }
  return {
    signin: "We couldn't sign you in. Please try again.",
    signup: "We couldn't create your account. Please try again.",
    forgot: "We couldn't send the reset email. Please try again.",
    reset: "We couldn't update your password. Please try again.",
  }[mode];
}

/** Where email links (confirmation, password reset) bring people back to. */
export const returnUrl = () => window.location.origin + window.location.pathname;

/**
 * Sign in or create an account, in place. Used wherever an action needs an
 * account, so a guest never loses their place: once there is a session the
 * page around this form simply carries on.
 */
export function AuthForm({ initialMode = "signin" }: { initialMode?: "signin" | "signup" }) {
  const { auth } = useApp();
  const [mode, setMode] = useState<"signin" | "signup">(initialMode);
  const [method, setMethod] = useState<"email" | "key">("email");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirmSent, setConfirmSent] = useState(false);
  const [agreed, setAgreed] = useState(false);
  const signUpTerms = useSignUpTerms();

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      if (mode === "signin") {
        const { error } = await auth.signInWithPassword({ email, password });
        if (error) throw error;
      } else {
        if (!agreed) throw new Error("terms");
        const { data, error } = await auth.signUp({ email, password, options: { emailRedirectTo: returnUrl(), ...signUpTerms } });
        if (error) throw error;
        // With email confirmation on, there is no session until the link is followed.
        if (!data.session) setConfirmSent(true);
      }
    } catch (err) {
      setError(err instanceof Error && err.message === "terms" ? "Please accept the Terms of Service and the Acceptable Use Policy to create your account." : authMessage(err, mode));
    } finally {
      setBusy(false);
    }
  }

  if (confirmSent) {
    return (
      <div className="auth-sent">
        <span className="auth-sent-icon">
          <Icon name="check" size={26} />
        </span>
        <h2 className="card-title">Check your email</h2>
        <p className="muted">
          We sent a link to <strong>{email}</strong>. Open it on this device to activate your account, and you'll pick up
          right here.
        </p>
      </div>
    );
  }

  const tabs = (
    <div className="segmented" role="tablist" aria-label="Account">
      <button type="button" role="tab" aria-selected={mode === "signin"} onClick={() => setMode("signin")}>
        Sign in
      </button>
      <button type="button" role="tab" aria-selected={mode === "signup"} onClick={() => setMode("signup")}>
        Create account
      </button>
    </div>
  );
  if (method === "key") {
    return (
      <div className="form">
        {tabs}
        {mode === "signin" ? <KeySignIn /> : <KeySignUp />}
        <MethodSwitch method={method} onChange={setMethod} />
      </div>
    );
  }

  return (
    <form className="form" onSubmit={submit}>
      {tabs}
      <Field label="Email">
        {(id) => (
          <input
            id={id}
            className="input"
            type="email"
            autoComplete="email"
            required
            value={email}
            onChange={(e) => setEmail(e.target.value)}
          />
        )}
      </Field>
      <Field label="Password" hint={mode === "signup" ? "At least 6 characters." : undefined}>
        {(id) => (
          <PasswordInput
            id={id}
            value={password}
            onChange={setPassword}
            autoComplete={mode === "signin" ? "current-password" : "new-password"}
          />
        )}
      </Field>
      {mode === "signin" && (
        <a className="form-link" href="#/forgot">
          Forgot your password?
        </a>
      )}
      {mode === "signup" && <TermsCheckbox checked={agreed} onChange={setAgreed} />}
      {error && <Notice tone="danger">{error}</Notice>}
      <button type="submit" className="btn btn-primary btn-block" disabled={busy}>
        {busy ? "Please wait…" : mode === "signin" ? "Sign in" : "Create account"}
      </button>
      <MethodSwitch method={method} onChange={setMethod} />
    </form>
  );
}
