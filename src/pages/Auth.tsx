import { type FormEvent, type ReactNode, useState } from "react";
import { Icon } from "../components/Icon";
import { Logo } from "../components/Logo";
import { ThemeToggle } from "../components/ThemeToggle";
import { KeySignIn, KeySignUp, MethodSwitch } from "../components/AccountKey";
import { type AuthMode, authMessage, returnUrl } from "../components/AuthForm";
import { TermsCheckbox, useSignUpTerms } from "../components/Terms";
import { Field, Notice, PasswordInput } from "../components/ui";
import { navigate, useApp } from "../services";

type Mode = AuthMode;

const COPY: Record<Mode, { title: string; subtitle: string; submit: string }> = {
  signin: { title: "Welcome back", subtitle: "Sign in to manage your devices and plan.", submit: "Sign in" },
  signup: { title: "Create your account", subtitle: "One account for all your devices.", submit: "Create account" },
  forgot: { title: "Reset your password", subtitle: "We'll email you a link to choose a new one.", submit: "Send reset link" },
  reset: { title: "Choose a new password", subtitle: "You'll use it the next time you sign in.", submit: "Save new password" },
};

export function AuthPage({ mode }: { mode: Mode }) {
  const { auth } = useApp();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sent, setSent] = useState<null | "confirm" | "reset">(null);
  const [agreed, setAgreed] = useState(false);
  const [method, setMethod] = useState<"email" | "key">("email");
  const signUpTerms = useSignUpTerms();
  const copy = COPY[mode];
  // Signing up or in can use an account key instead of an email.
  const byKey = method === "key" && (mode === "signin" || mode === "signup");

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      // Once signed in, the app sends people back to where they were (see App).
      if (mode === "signin") {
        const { error } = await auth.signInWithPassword({ email, password });
        if (error) throw error;
      } else if (mode === "signup") {
        if (!agreed) throw new Error("terms");
        const { data, error } = await auth.signUp({ email, password, options: { emailRedirectTo: returnUrl(), ...signUpTerms } });
        if (error) throw error;
        // With email confirmation on, there is no session until the link is followed.
        if (!data.session) setSent("confirm");
      } else if (mode === "forgot") {
        const { error } = await auth.resetPasswordForEmail(email, { redirectTo: returnUrl() });
        if (error) throw error;
        setSent("reset");
      } else {
        const { error } = await auth.updateUser({ password });
        if (error) throw error;
        navigate("/app", { replace: true });
      }
    } catch (err) {
      setError(err instanceof Error && err.message === "terms" ? "Please accept the Terms of Service and the Acceptable Use Policy to create your account." : authMessage(err, mode));
    } finally {
      setBusy(false);
    }
  }

  return (
    <AuthLayout>
      {sent ? (
        <div className="auth-sent">
          <span className="auth-sent-icon">
            <Icon name="check" size={26} />
          </span>
          <h1 className="auth-title">Check your email</h1>
          <p className="auth-subtitle">
            {sent === "confirm"
              ? <>We sent a link to <strong>{email}</strong>. Open it on this device to activate your account.</>
              : <>If there's an account for <strong>{email}</strong>, a reset link is on its way.</>}
          </p>
          <a className="btn btn-secondary btn-block" href="#/signin">
            Back to sign in
          </a>
        </div>
      ) : (
        <>
          <h1 className="auth-title">{copy.title}</h1>
          <p className="auth-subtitle">{copy.subtitle}</p>
          {byKey ? (mode === "signin" ? <KeySignIn /> : <KeySignUp />) : (
          <form className="form" onSubmit={submit}>
            {mode !== "reset" && (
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
            )}
            {mode !== "forgot" && (
              <Field
                label={mode === "reset" ? "New password" : "Password"}
                hint={mode === "signin" ? undefined : "At least 6 characters."}
              >
                {(id) => (
                  <PasswordInput
                    id={id}
                    value={password}
                    onChange={setPassword}
                    autoComplete={mode === "signin" ? "current-password" : "new-password"}
                  />
                )}
              </Field>
            )}
            {mode === "signin" && (
              <a className="form-link" href="#/forgot">
                Forgot your password?
              </a>
            )}
            {mode === "signup" && <TermsCheckbox checked={agreed} onChange={setAgreed} />}
            {error && <Notice tone="danger">{error}</Notice>}
            <button type="submit" className="btn btn-primary btn-block btn-lg" disabled={busy}>
              {busy ? "Please wait…" : copy.submit}
            </button>
          </form>
          )}
          {(mode === "signin" || mode === "signup") && <MethodSwitch method={method} onChange={setMethod} />}
          {mode === "forgot" && (
            <p className="muted small">
              Signed up with an account key instead of an email? It can't be reset or recovered: only the key you saved
              opens the account.
            </p>
          )}
          <p className="auth-switch">
            {mode === "signin" && <>New to Volatile VPN? <a href="#/signup">Create an account</a></>}
            {mode === "signup" && <>Already have an account? <a href="#/signin">Sign in</a></>}
            {mode === "forgot" && <>Remembered it? <a href="#/signin">Sign in</a></>}
          </p>
        </>
      )}
    </AuthLayout>
  );
}

function AuthLayout({ children }: { children: ReactNode }) {
  return (
    <div className="auth">
      <aside className="auth-aside" aria-hidden="true">
        <div className="auth-aside-inner">
          <Logo height={48} tone="dark" />
          <div>
            <p className="auth-aside-title">Manage your VPN in one place</p>
            <ul className="auth-aside-list">
              <li>
                <Icon name="devices" size={18} /> Add and remove your devices
              </li>
              <li>
                <Icon name="globe" size={18} /> Choose where you connect from
              </li>
              <li>
                <Icon name="star" size={18} /> Get a dedicated IP when you need one
              </li>
            </ul>
          </div>
          <p className="auth-aside-foot">Servers that run from memory only, and keys that stay on your device.</p>
        </div>
      </aside>
      <div className="auth-main">
        <header className="auth-top">
          <a href="#/" className="auth-back">
            <Icon name="arrowLeft" size={18} /> Home
          </a>
          <ThemeToggle />
        </header>
        <div className="auth-card">{children}</div>
      </div>
    </div>
  );
}
