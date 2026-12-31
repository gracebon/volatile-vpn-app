import { OPEN_CHAT } from "../../components/SupportChat";
import { useExplained } from "../../components/Explained";
import { type FormEvent, useEffect, useMemo, useRef, useState } from "react";
import { Icon } from "../../components/Icon";
import { applyTheme, useTheme } from "../../components/ThemeToggle";
import { AuthForm } from "../../components/AuthForm";
import { InstallCard } from "../../components/InstallApp";
import { Badge, Card, CopyButton, Field, Notice, PageHeader, PasswordInput, Spinner } from "../../components/ui";
import { ApiError, type BillingOrder } from "../../lib/api";
import { dateOf, download, orderNumber, planEnd } from "../../lib/format";
import { money } from "../../lib/pricing";
import { backupJson, mergeWallets, readBackup } from "../../lib/wallet";
import { accountNumber, isKeyAccount, keyCredentials, keyMatches } from "../../lib/accountKey";
import { choicesFor, localMoney, usdtMoney } from "../../lib/payments";
import { accessToken, describeError, useApp, usePaymentOptions, useWallet, wallet } from "../../services";
import { PayPanel } from "./Pay";
import { TermsLinks } from "../Legal";

export function Account() {
  const { session, plan, auth, account } = useApp();
  const keyTip = useExplained("accountKey");
  // Survives the sign-out that follows closing the account, to say it's done.
  const [closed, setClosed] = useState(false);
  const acct = account.data;
  const theme = useTheme();
  const appearance = (
    <Card title="Appearance">
      <div className="segmented" role="radiogroup" aria-label="Theme">
        {(["light", "dark"] as const).map((t) => (
          <button key={t} type="button" role="radio" aria-checked={theme === t} onClick={() => applyTheme(t)}>
            <Icon name={t === "light" ? "sun" : "moon"} size={16} /> {t === "light" ? "Light" : "Dark"}
          </button>
        ))}
      </div>
    </Card>
  );
  if (!session) {
    return (
      <>
        <PageHeader title="Account" description="Sign in, or create an account, to manage your plan and devices." />
        {closed && (
          <Notice tone="success" title="Your account is closed">
            We've deleted your account, plan, devices and support chats. Thank you for trying Volatile VPN.
          </Notice>
        )}
        <div className="account-grid">
          <Card title="Your account">
            <AuthForm />
          </Card>
          <div className="stack">
            {appearance}
            <BackupCard />
          </div>
        </div>
      </>
    );
  }

  return (
    <>
      <PageHeader title="Account" description="Your profile, plan and the data kept on this device." />
      <div className="account-grid">
        <Card title="Profile">
          <dl className="facts">
            {isKeyAccount(session.user.email) ? (
              <div>
                <dt>
                  Account number
                  {keyTip.info}
                </dt>
                <dd>
                  {accountNumber(session.user.email)}
                  <small className="muted key-note">No email. Your saved account key is the only way in.</small>
                  {keyTip.panel}
                </dd>
              </div>
            ) : (
              <div>
                <dt>Email</dt>
                <dd>{session.user.email}</dd>
              </div>
            )}
            <div>
              <dt>Account ID</dt>
              <dd className="with-action">
                <code className="mono-wrap">{session.user.id}</code>
                <CopyButton text={session.user.id} />
              </dd>
            </div>
          </dl>
          <p className="muted small">If you contact us, include your account ID or an order number.</p>
        </Card>

        <Card
          title="Plan"
          aside={
            plan === "active" ? (
              <Badge tone="success" dot>
                Active
              </Badge>
            ) : plan === "none" ? (
              <Badge tone="warning">Not active</Badge>
            ) : (
              <Badge tone="brand">Early access</Badge>
            )
          }
        >
          {acct?.plan ? (
            <dl className="facts">
              <div>
                <dt>Active until</dt>
                <dd>{planEnd(acct.plan.valid_until)}</dd>
              </div>
              <div>
                <dt>Devices</dt>
                <dd>Up to {acct.plan.max_devices}</dd>
              </div>
              <div>
                <dt>Dedicated IPs ready to use</dt>
                <dd>{acct.credits.private_ip_30d ?? 0}</dd>
              </div>
            </dl>
          ) : (
            <ul className="check-list">
              <li>
                <Icon name="check" size={18} /> Every location, unlimited data
              </li>
              <li>
                <Icon name="check" size={18} /> Several devices on one plan
              </li>
              <li>
                <Icon name="check" size={18} /> Dedicated IP available as an add-on
              </li>
            </ul>
          )}
          {plan === "unknown" && !account.loading && (
            <p className="muted small">We'll confirm your plan the first time you add a device.</p>
          )}
          {plan === "none" && <p className="muted small">Your plan isn't active yet.</p>}
          <div className="actions">
            <a className={plan === "active" ? "btn btn-secondary" : "btn btn-primary"} href="#/app/checkout">
              {plan === "active" ? "Add more time" : "Choose a plan"}
            </a>
          </div>
        </Card>

        <OrdersCard />
        <TermsCard />

        {!isKeyAccount(session.user.email) && <PasswordCard />}
        <BackupCard />

        {appearance}

        <InstallCard />

        <Card title="Help" description="What every choice and term means, in plain words.">
          <div className="actions">
            <a className="btn btn-secondary" href="#/faq">
              <Icon name="info" size={18} /> Read the FAQ
            </a>
            <button type="button" className="btn btn-ghost" onClick={() => window.dispatchEvent(new Event(OPEN_CHAT))}>
              <Icon name="chat" size={18} /> Chat with us
            </button>
          </div>
        </Card>

        <Card title="Sign out" description="Your devices stay connected. Their keys stay on this device.">
          <div className="actions">
            <button type="button" className="btn btn-secondary" onClick={() => auth.signOut({ scope: "local" })}>
              <Icon name="logout" size={18} /> Sign out
            </button>
          </div>
        </Card>

        <CloseAccountCard onClosed={() => setClosed(true)} />
      </div>
    </>
  );
}

/**
 * Closing the account for good. What goes and what stays first, then the
 * password: a fresh sign-in, which the server insists on for this.
 */
function CloseAccountCard({ onClosed }: { onClosed: () => void }) {
  const { api, auth, session, account, devices } = useApp();
  const [open, setOpen] = useState(false);
  const [password, setPassword] = useState("");
  const [sure, setSure] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const acct = account.data;
  const daysLeft = acct?.plan
    ? Math.max(0, Math.ceil((Date.parse(acct.plan.valid_until) - Date.now()) / 86_400_000))
    : 0;
  const credits = acct?.credits.private_ip_30d ?? 0;

  const byKey = isKeyAccount(session?.user.email);

  async function close(e: FormEvent) {
    e.preventDefault();
    const email = session?.user.email;
    if (!email) return;
    // A key account confirms with its whole key: the 8 digits that name it and the 16 that open it.
    const creds = byKey ? (keyMatches(password, email) ? keyCredentials(password) : null) : { email, password };
    if (!creds) {
      setError("That isn't this account's key. Check the 24 digits and try again.");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const { error: signInError } = await auth.signInWithPassword(creds);
      if (signInError) throw signInError;
      await api.deleteAccount(await accessToken(auth));
      // This account's devices can't connect any more, so forget them here.
      // Dedicated IPs and vouchers aren't the account's: they stay.
      const mine = new Set((devices.data ?? []).map((d) => d.device_id));
      wallet.update((w) => ({ ...w, devices: w.devices.filter((d) => !mine.has(d.id)) }));
      onClosed();
      await auth.signOut({ scope: "local" });
    } catch (err) {
      setError(explainClose(err));
      setBusy(false);
    }
  }

  return (
    <Card title="Close your account" description="Deletes your account for good. This can't be undone.">
      <ul className="close-list">
        <li>
          Your plan ends at once, and every device on it stops connecting.
          {daysLeft > 0 &&
            ` Its ${daysLeft} ${daysLeft === 1 ? "day" : "days"} left aren't refunded: if you paid in the last 14 days, ask for a refund under Orders first.`}
        </li>
        {credits > 0 && (
          <li>
            Your {credits} unused Dedicated IP {credits === 1 ? "credit is" : "credits are"} lost.
          </li>
        )}
        <li>Your support chats are deleted.</li>
        <li>Orders stay as financial records, with nothing that links them to you.</li>
        <li>
          Dedicated IPs aren't tied to your account, so they keep running until they end, and this browser keeps
          their access.
        </li>
      </ul>
      {!open ? (
        <div className="actions">
          <button type="button" className="btn btn-ghost btn-danger-text" onClick={() => setOpen(true)}>
            <Icon name="trash" size={18} /> Close my account
          </button>
        </div>
      ) : (
        <form className="form" onSubmit={close}>
          <Field label={byKey ? "Your account key" : "Your password"} hint="To make sure it's you.">
            {(id) => <PasswordInput id={id} value={password} onChange={setPassword} autoComplete="current-password" />}
          </Field>
          <label className="check">
            <input type="checkbox" checked={sure} onChange={(e) => setSure(e.target.checked)} />
            I understand this deletes my account for good
          </label>
          {error && <Notice tone="danger">{error}</Notice>}
          <div className="actions">
            <button type="submit" className="btn btn-danger" disabled={busy || !sure || password.length === 0}>
              {busy ? "Closing your account…" : "Close my account"}
            </button>
            <button
              type="button"
              className="btn btn-ghost"
              disabled={busy}
              onClick={() => {
                setOpen(false);
                setPassword("");
                setSure(false);
                setError(null);
              }}
            >
              Cancel
            </button>
          </div>
        </form>
      )}
    </Card>
  );
}

function explainClose(err: unknown): string {
  if (err instanceof ApiError) {
    switch (err.code) {
      case "staff_account":
        return "A staff account can't be closed here. Ask another admin to remove it from the staff list first.";
      case "reauthentication_needed":
        return "We couldn't confirm it's you. Please enter your password and try again.";
      case "network_error":
        return "We couldn't reach our servers, so your account hasn't been closed. Please try again.";
    }
    return describeError(err);
  }
  const code = typeof err === "object" && err !== null && "code" in err ? String((err as { code?: unknown }).code) : "";
  if (code === "invalid_credentials") return "That password isn't right. Your account hasn't been closed.";
  return "We couldn't close your account. Please try again.";
}

/** Which terms this account accepted, and when: the record the server keeps. */
function TermsCard() {
  const { termsStatus } = useApp();
  const status = termsStatus.data;
  return (
    <Card title="Terms">
      <p className="muted">
        {status?.accepted_at
          ? <>You accepted version {status.version} of <TermsLinks /> on {dateOf(status.accepted_at)}.</>
          : <>Read <TermsLinks />.</>}
      </p>
    </Card>
  );
}

function PasswordCard() {
  const { auth } = useApp();
  const [password, setPassword] = useState("");
  const [state, setState] = useState<{ tone: "success" | "danger"; text: string } | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setState(null);
    try {
      const { error } = await auth.updateUser({ password });
      if (error) throw error;
      setPassword("");
      setState({ tone: "success", text: "Your password has been changed." });
    } catch (err) {
      const code = typeof err === "object" && err !== null && "code" in err ? String((err as { code?: unknown }).code) : "";
      setState({
        tone: "danger",
        text: code === "same_password"
          ? "Your new password must be different from your current one."
          : code === "weak_password"
          ? "Please choose a stronger password, at least 6 characters long."
          : code === "reauthentication_needed"
          ? "For your security, please sign out and sign in again before changing your password."
          : "We couldn't change your password. Please try again.",
      });
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card title="Password">
      <form className="form" onSubmit={submit}>
        <Field label="New password" hint="At least 6 characters.">
          {(id) => <PasswordInput id={id} value={password} onChange={setPassword} autoComplete="new-password" />}
        </Field>
        {state && <Notice tone={state.tone}>{state.text}</Notice>}
        <div className="actions">
          <button type="submit" className="btn btn-secondary" disabled={busy || password.length < 6}>
            {busy ? "Saving…" : "Change password"}
          </button>
        </div>
      </form>
    </Card>
  );
}

function BackupCard() {
  const tip = useExplained("backup");
  const w = useWallet();
  const input = useRef<HTMLInputElement>(null);
  const [result, setResult] = useState<{ tone: "success" | "danger"; text: string } | null>(null);
  const count = w.devices.length + w.exits.length + w.vouchers.length;

  async function restore(file: File) {
    try {
      const incoming = readBackup(await file.text());
      let added = 0;
      wallet.update((current) => {
        const merged = mergeWallets(current, incoming);
        added = merged.added;
        return merged.wallet;
      });
      setResult({
        tone: "success",
        text: added ? `Restored ${added} item${added === 1 ? "" : "s"}.` : "This device already has everything in that backup.",
      });
    } catch (e) {
      setResult({ tone: "danger", text: e instanceof Error ? e.message : "That file couldn't be read." });
    } finally {
      if (input.current) input.current.value = "";
    }
  }

  return (
    <Card
      title={
        <>
          Backup
          {tip.info}
        </>
      }
      description="Your device keys and dedicated IPs are stored only in this browser, not in your account. Keep a backup."
    >
      {tip.panel}
      <p className="muted small">
        This browser holds {w.devices.length} device{w.devices.length === 1 ? "" : "s"}, {w.exits.length} dedicated IP
        {w.exits.length === 1 ? "" : "s"} and {w.vouchers.length} voucher{w.vouchers.length === 1 ? "" : "s"}.
      </p>
      <div className="actions">
        <button
          type="button"
          className="btn btn-secondary"
          disabled={count === 0}
          onClick={() =>
            download(`volatile-vpn-backup-${new Date().toISOString().slice(0, 10)}.json`, backupJson(w), "application/json")}
        >
          <Icon name="download" size={18} /> Download backup
        </button>
        <label className="btn btn-ghost">
          <Icon name="upload" size={18} /> Restore
          <input
            ref={input}
            type="file"
            accept="application/json,.json"
            className="visually-hidden"
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) void restore(file);
            }}
          />
        </label>
      </div>
      <p className="muted small">Anyone with the backup file can use your devices, so keep it somewhere safe.</p>
      {result && <Notice tone={result.tone}>{result.text}</Notice>}
    </Card>
  );
}

/**
 * The account's orders, and the refund window on each paid one. 14 days after
 * payment, once no refund is open, the server unlinks an order from the
 * account, so it leaves this list.
 */
function OrdersCard() {
  const { api, auth, account, session } = useApp();
  const olderTip = useExplained("olderOrders");
  const payOptions = usePaymentOptions(api, auth, session?.user.id ?? null);
  const payOpen = useMemo(() => (payOptions.data ? choicesFor(payOptions.data).length > 0 : false), [payOptions.data]);
  // The order whose payment choices are open.
  const [paying, setPaying] = useState<string | null>(null);
  const [orders, setOrders] = useState<BillingOrder[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  // The order whose refund form is open.
  const [asking, setAsking] = useState<string | null>(null);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let live = true;
    accessToken(auth)
      .then((token) => api.orders(token))
      .then(
        (list) => live && setOrders(list),
        (e) => live && setError(describeError(e)),
      );
    return () => {
      live = false;
    };
  }, [api, auth]);

  async function askRefund(e: FormEvent, id: string) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const updated = await api.requestRefund(await accessToken(auth), id, reason.trim());
      setOrders((list) => list?.map((o) => (o.id === id ? updated : o)) ?? null);
      setAsking(null);
      setReason("");
      setNotice("We've received your request. We'll refund the unused part the way you paid. Your plan ends at the end of the day the refund is made.");
      account.refresh();
    } catch (err) {
      setError(describeError(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card title="Orders" description="What you've bought. Within 14 days of paying, you can ask for the unused part back.">
      <p className="muted small">
        Once 14 days have passed since you paid, an order is no longer tied to your account and leaves this list.
        {olderTip.info}
      </p>
      {olderTip.panel}
      <p className="muted small">
        To keep a payment apart from this account, <a href="#/app/vouchers">pay with plan vouchers</a>.
      </p>
      {orders === null && !error && <Spinner label="Loading your orders" />}
      {notice && <Notice tone="success">{notice}</Notice>}
      {error && <Notice tone="danger">{error}</Notice>}
      {orders?.length === 0 && <p className="muted">No recent orders.</p>}
      {orders && orders.length > 0 && (
        <ul className="orders">
          {orders.map((o) => (
            <li key={o.id} className="order">
              <div className="order-head">
                <span className="order-title">
                  <strong>Order {orderNumber(o.id)}</strong>
                  <small>{dateOf(o.created_at)}</small>
                </span>
                <OrderBadge order={o} />
              </div>
              <p className="order-items">
                {o.lines.map((l) => (l.kind === "plan" ? `Volatile VPN, ${l.name}` : l.kind === "voucher" ? `Plan vouchers, ${l.name}` : l.name)).join(" and ")}
                <strong>{money(o.total, o.currency)}</strong>
              </p>
              <p className="muted small">{orderNote(o, payOpen)}</p>
              {o.status === "pending" && payOpen && paying !== o.id && (
                <div className="actions">
                  <button type="button" className="btn btn-primary btn-sm" onClick={() => setPaying(o.id)}>
                    Pay now
                  </button>
                  {o.payment?.url && (
                    <a className="btn btn-ghost btn-sm" href={o.payment.url}>
                      Back to the payment page
                    </a>
                  )}
                </div>
              )}
              {o.status === "pending" && paying === o.id && <PayPanel order={o} />}
              {refundable(o) && asking !== o.id && (
                <div className="actions">
                  <button type="button" className="btn btn-ghost btn-sm" onClick={() => setAsking(o.id)}>
                    Ask for a refund
                  </button>
                </div>
              )}
              {asking === o.id && (
                <form className="form" onSubmit={(e) => void askRefund(e, o.id)}>
                  <Field label="Anything we should know?" hint="Optional. It helps us improve.">
                    {(id) => (
                      <textarea
                        id={id}
                        className="input"
                        rows={3}
                        maxLength={500}
                        value={reason}
                        onChange={(e) => setReason(e.target.value)}
                      />
                    )}
                  </Field>
                  <p className="muted small">
                    We'll refund the part of this order you haven't used: the plan's remaining days, and any Dedicated
                    IP credit still in your account. Your plan ends at the end of the day the refund is made.
                  </p>
                  <div className="actions">
                    <button type="submit" className="btn btn-primary btn-sm" disabled={busy}>
                      {busy ? "Sending…" : "Ask for my money back"}
                    </button>
                    <button type="button" className="btn btn-ghost btn-sm" onClick={() => setAsking(null)}>
                      Keep my plan
                    </button>
                  </div>
                </form>
              )}
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

export function refundable(o: BillingOrder): boolean {
  return o.status === "paid" && !o.refund_requested_at && !!o.refundable_until &&
    Date.parse(o.refundable_until) > Date.now();
}

function orderNote(o: BillingOrder, payOpen: boolean): string {
  switch (o.status) {
    case "pending": {
      const p = o.payment;
      if (p && Number(p.received) > 0) {
        const show = (amount: string) => (p.currency === "USDT" ? usdtMoney(amount) : localMoney(amount, p.currency));
        return `Part of the payment has arrived: ${show(p.received)} of ${show(p.amount)}. Please send the rest the same way, or contact us.`;
      }
      if (!payOpen) return "Waiting for payment. Online payment opens soon; this order keeps its price until then.";
      return p?.status === "open"
        ? "Waiting for payment. If you've paid, it shows here as soon as it arrives."
        : "Waiting for payment. This order keeps its price until you pay.";
    }
    case "refunded":
      return `Refunded ${money(o.refund_amount ?? o.total, o.currency)}${o.refunded_at ? ` on ${dateOf(o.refunded_at)}` : ""}.`;
    case "cancelled":
      return "Cancelled. Nothing was charged.";
    default:
      if (o.refund_requested_at) return `Refund asked for on ${dateOf(o.refund_requested_at)}. We'll send it back soon.`;
      if (refundable(o) && o.refundable_until) return `Refund of unused days possible until ${dateOf(o.refundable_until)}.`;
      return o.paid_at ? `Paid on ${dateOf(o.paid_at)}.` : "Paid.";
  }
}

export function OrderBadge({ order }: { order: BillingOrder }) {
  if (order.status === "pending") return <Badge tone="warning">Awaiting payment</Badge>;
  if (order.status === "refunded") return <Badge>Refunded</Badge>;
  if (order.status === "cancelled") return <Badge>Cancelled</Badge>;
  if (order.refund_requested_at) return <Badge tone="brand">Refund requested</Badge>;
  return (
    <Badge tone="success" dot>
      Paid
    </Badge>
  );
}
