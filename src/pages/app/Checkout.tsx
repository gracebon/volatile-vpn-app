import { type FormEvent, useEffect, useMemo, useRef, useState } from "react";
import { authMessage, returnUrl } from "../../components/AuthForm";
import { Icon } from "../../components/Icon";
import { Badge, Field, Notice, PageHeader, PasswordInput, Spinner } from "../../components/ui";
import { ApiError, type BillingOrder } from "../../lib/api";
import { choiceAmount, explainPayError, OrderDone, PayMethodPicker, PayNote, PayPanel } from "./Pay";
import { KeySignIn, KeySignUp, MethodSwitch } from "../../components/AccountKey";
import { attemptKey, clearCart, loadCart, saveCart } from "../../lib/cart";
import { choicesFor, type PayChoice } from "../../lib/payments";
import { dateOf, orderNumber } from "../../lib/format";
import {
  addonFor,
  addonPeriod,
  type Catalog,
  money,
  NO_PLAN,
  type Order,
  orderItems,
  perMonth,
  type Product,
  planById,
  quote,
  savingPercent,
} from "../../lib/pricing";
import { accessToken, describeError, type Loaded, navigate, rememberReturn, useApp, usePaymentOptions } from "../../services";
import { TermsLinks } from "../Legal";
import { TermsCheckbox, useSignUpTerms } from "../../components/Terms";

type Step = "choose" | "review" | "placed" | "done";

/**
 * Plan, optional Dedicated IP, review, order. Prices come from Supabase and
 * no account is needed to look, choose or see the total: a guest creates one
 * (or signs in) in the review step, and the same button then orders. Anyone
 * who skipped the add-on is offered it once more at review, where ticking it
 * updates the total at once. Checkout sends product ids and the total shown;
 * the server sets the amount, and refuses the order if the prices changed.
 */
export function Checkout({ withDedicatedIp = false }: { withDedicatedIp?: boolean }) {
  const { prices } = useApp();
  if (!prices.data) return <PricesUnavailable prices={prices} />;
  return <CheckoutFlow catalog={prices.data} withDedicatedIp={withDedicatedIp} />;
}

function CheckoutFlow({ catalog, withDedicatedIp }: { catalog: Catalog; withDedicatedIp: boolean }) {
  const { api, auth, mock, session, prices, account, plan: planState } = useApp();
  // A customer whose plan is running may keep it and buy add-ons only.
  const hasPlan = planState === "active";
  const [step, setStep] = useState<Step>("choose");
  const [order, setOrder] = useState<Order>(() =>
    withDedicatedIp ? { plan: hasPlan ? NO_PLAN : loadCart().plan, dedicatedIp: true } : loadCart()
  );
  // Whether the add-on was left out at the first step: only then is it offered again.
  const [skippedAddOn, setSkippedAddOn] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [placed, setPlaced] = useState<BillingOrder | null>(null);
  // A guest's account, made or signed into as part of ordering.
  const [accountMode, setAccountMode] = useState<"signup" | "signin">("signup");
  // An account key instead of an email: made or entered in the account card, before paying.
  const [accountMethod, setAccountMethod] = useState<"email" | "key">("email");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [agreed, setAgreed] = useState(false);
  const signUpTerms = useSignUpTerms();
  const [accountError, setAccountError] = useState<string | null>(null);
  const [confirmSent, setConfirmSent] = useState(false);
  const keep = order.plan === NO_PLAN && hasPlan;
  const plan = keep ? null : planById(catalog, order.plan);
  const basket: Order = { plan: plan?.id ?? NO_PLAN, dedicatedIp: order.dedicatedIp };
  const addon = addonFor(catalog, plan);
  const q = quote(catalog, basket);
  const guest = !session;
  const cur = catalog.currency;
  // Online payment: the ways this visitor can pay, once staff have opened it.
  const payOptions = usePaymentOptions(api, auth, session?.user.id ?? null);
  const choices = useMemo(() => (payOptions.data ? choicesFor(payOptions.data) : []), [payOptions.data]);
  const [payChoice, setPayChoice] = useState<PayChoice | null>(null);
  const picked = payChoice ?? choices[0] ?? null;
  const payAmount = picked && payOptions.data ? choiceAmount(payOptions.data, picked, q.total) : null;
  const [payError, setPayError] = useState<string | null>(null);
  const empty = q.lines.length === 0;

  useEffect(() => {
    saveCart(basket);
  }, [basket.plan, basket.dedicatedIp]); // eslint-disable-line react-hooks/exhaustive-deps

  function review() {
    if (empty) return;
    setSkippedAddOn(!order.dedicatedIp && !!addon && !keep);
    setStep("review");
    window.scrollTo({ top: 0 });
  }

  /** Makes sure there is an account (creating it or signing in), then places the order. */
  async function finish(e?: FormEvent) {
    e?.preventDefault();
    setBusy(true);
    setError(null);
    setAccountError(null);
    setPayError(null);
    // On the way to the payment page, the button stays busy.
    let leaving = false;
    try {
      if (guest) {
        if (!email || password.length < 6) {
          setAccountError("Enter your email and a password of at least 6 characters.");
          return;
        }
        if (accountMode === "signup") {
          if (!agreed) return setAccountError("Please accept the Terms of Service and the Acceptable Use Policy to create your account.");
          const { data, error } = await auth.signUp({ email, password, options: { emailRedirectTo: returnUrl(), ...signUpTerms } });
          if (error) return setAccountError(authMessage(error, "signup"));
          if (!data.session) {
            // Confirmation email first: the basket is saved and they come back here.
            rememberReturn("/app/checkout");
            setConfirmSent(true);
            return;
          }
        } else {
          const { error } = await auth.signInWithPassword({ email, password });
          if (error) return setAccountError(authMessage(error, "signin"));
        }
      }
      const items = orderItems(catalog, basket);
      const token = await accessToken(auth);
      const result = await api.checkout(token, {
        items,
        idempotency_key: attemptKey(items),
        expected_total: q.total,
      });
      clearCart();
      account.refresh();
      // The order keeps today's price; now its payment page, the way the customer chose.
      if (picked && result.order.status === "pending") {
        try {
          const page = await api.pay(token, result.order.id, picked);
          leaving = true;
          window.location.assign(page.url);
          return;
        } catch (err) {
          setPayError(explainPayError(err));
        }
      }
      setPlaced(result.order);
      setStep(result.order.status === "paid" ? "done" : "placed");
      window.scrollTo({ top: 0 });
    } catch (err) {
      // New prices: show them, and let the customer look before ordering again.
      if (err instanceof ApiError && err.code === "price_changed") prices.refresh();
      setError(describeError(err));
    } finally {
      if (!leaving) setBusy(false);
    }
  }

  const finishLabel = busy
    ? "Processing…"
    : guest
    ? `${accountMode === "signup" ? "Create account" : "Sign in"} and ${
      payAmount ? `pay ${payAmount}` : mock ? `pay ${money(q.total, cur)}` : "order"
    }`
    : payAmount
    ? `Pay ${payAmount}`
    : mock
    ? `Pay ${money(q.total, cur)}`
    : `Place order for ${money(q.total, cur)}`;
  const canFinish = guest ? !confirmSent && accountMethod === "email" : true;

  if (step === "done" && placed) return <OrderDone order={placed} />;
  if (step === "placed" && placed) {
    return (
      <>
        <PageHeader title="Order received" description="Your order keeps today's price." />
        <section className="card done-card">
          <span className="success-icon">
            <Icon name="check" size={24} />
          </span>
          <h2 className="card-title">Order {orderNumber(placed.id)}</h2>
          <p className="muted">{money(placed.total, placed.currency)} waiting for payment.</p>
          {payError && <Notice tone="danger">{payError}</Notice>}
          {choices.length === 0 && (
            <Notice tone="info" title="Online payment opens soon">
              You'll pay from your account page, in your local currency where we support it or in USDT from anywhere.
              Your plan starts as soon as it's paid, and until then your order keeps today's price.
            </Notice>
          )}
          <div className="actions">
            <a className="btn btn-secondary" href="#/app/account">
              See your orders
            </a>
          </div>
        </section>
        <PayPanel order={placed} title="Pay for your order" />
      </>
    );
  }

  return (
    <>
      {step === "review" ? (
        <button type="button" className="back-link" onClick={() => setStep("choose")}>
          <Icon name="arrowLeft" size={18} /> Change plan
        </button>
      ) : (
        <a className="back-link" href="#/app">
          <Icon name="arrowLeft" size={18} /> Home
        </a>
      )}
      <PageHeader
        title={step !== "choose" ? "Review your order" : hasPlan ? "Add to your plan" : "Choose your plan"}
        description={step !== "choose"
          ? "Check everything before you order."
          : hasPlan
          ? "Add more time to your plan, or keep it and add a Dedicated IP."
          : "Every plan has every feature and every location. Longer plans cost less per month."}
      />

      <div className="checkout">
        <div className="checkout-main">
          {step === "choose" ? (
            <>
              <section className="card">
                <h2 className="card-title">Plan</h2>
                <div className="plan-options" role="radiogroup" aria-label="Plan">
                  {hasPlan && (
                    <button
                      type="button"
                      role="radio"
                      aria-checked={keep}
                      className="plan-option"
                      onClick={() => setOrder({ plan: NO_PLAN, dedicatedIp: true })}
                    >
                      <span className="plan-option-radio" aria-hidden="true" />
                      <span className="plan-option-text">
                        <strong>Keep my current plan</strong>
                        <small>
                          {account.data?.plan ? `Active until ${dateOf(account.data.plan.valid_until)}` : "It stays as it is"}
                        </small>
                      </span>
                      <span className="plan-option-price">
                        <strong>No charge</strong>
                      </span>
                    </button>
                  )}
                  {catalog.plans.map((p) => {
                    const saving = savingPercent(catalog, p);
                    return (
                      <button
                        key={p.id}
                        type="button"
                        role="radio"
                        aria-checked={plan?.id === p.id}
                        className="plan-option"
                        onClick={() => setOrder({ ...order, plan: p.id })}
                      >
                        <span className="plan-option-radio" aria-hidden="true" />
                        <span className="plan-option-text">
                          <strong>{p.name}</strong>
                          <small>
                            {money(p.amount, cur)}
                            {hasPlan ? ", added to your current plan" : ", paid once"}
                          </small>
                        </span>
                        <span className="plan-option-price">
                          <strong>{money(perMonth(p), cur)}</strong>
                          <small>per month</small>
                        </span>
                        {saving > 0 && <Badge tone="success">Save {saving}%</Badge>}
                      </button>
                    );
                  })}
                </div>
              </section>

              {plan && <Included plan={plan} />}

              {addon && (
                <AddOnCard
                  addon={addon}
                  currency={cur}
                  checked={order.dedicatedIp}
                  onChange={(dedicatedIp) => setOrder({ ...order, dedicatedIp })}
                  title="Add a Dedicated IP"
                  text="Your own server and an IP address nobody else uses. Handy for banking apps, work tools and websites that block shared VPN addresses."
                />
              )}
            </>
          ) : (
            <>
              {skippedAddOn && addon && (
                <AddOnCard
                  highlight
                  addon={addon}
                  currency={cur}
                  checked={order.dedicatedIp}
                  onChange={(dedicatedIp) => setOrder({ ...order, dedicatedIp })}
                  title="Want your own IP address too?"
                  text="Add a Dedicated IP to this order. You can activate it whenever you like, and it's yours alone."
                />
              )}

              {guest && (
                <section className="card">
                  <header className="card-head">
                    <div className="card-titles">
                      <h2 className="card-title">Your account</h2>
                      <p className="card-description">You'll use it to add devices and manage your plan.</p>
                    </div>
                    {!confirmSent && (
                      <div className="segmented" role="tablist" aria-label="Account">
                        <button
                          type="button"
                          role="tab"
                          aria-selected={accountMode === "signup"}
                          onClick={() => setAccountMode("signup")}
                        >
                          New
                        </button>
                        <button
                          type="button"
                          role="tab"
                          aria-selected={accountMode === "signin"}
                          onClick={() => setAccountMode("signin")}
                        >
                          I have one
                        </button>
                      </div>
                    )}
                  </header>
                  {accountMethod === "key" && !confirmSent ? (
                    <div className="form">
                      {accountMode === "signup" ? <KeySignUp /> : <KeySignIn />}
                      <MethodSwitch method={accountMethod} onChange={setAccountMethod} />
                    </div>
                  ) : confirmSent ? (
                    <Notice tone="success" title="Check your email">
                      We sent a link to <strong>{email}</strong>. Open it on this device and you'll come back to this order,
                      just as you left it.
                    </Notice>
                  ) : (
                    <form className="form" onSubmit={finish}>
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
                      <Field
                        label={accountMode === "signup" ? "Choose a password" : "Password"}
                        hint={accountMode === "signup" ? "At least 6 characters." : undefined}
                      >
                        {(id) => (
                          <PasswordInput
                            id={id}
                            value={password}
                            onChange={setPassword}
                            autoComplete={accountMode === "signup" ? "new-password" : "current-password"}
                          />
                        )}
                      </Field>
                      {accountMode === "signin" && (
                        <a className="form-link" href="#/forgot">
                          Forgot your password?
                        </a>
                      )}
                      {accountMode === "signup" && <TermsCheckbox checked={agreed} onChange={setAgreed} />}
                      {accountError && <Notice tone="danger">{accountError}</Notice>}
                      <MethodSwitch method={accountMethod} onChange={setAccountMethod} />
                      {/* Enter submits; the visible button is in the summary. */}
                      <button type="submit" className="visually-hidden" tabIndex={-1}>
                        {finishLabel}
                      </button>
                    </form>
                  )}
                </section>
              )}

              <section className="card">
                <h2 className="card-title">Payment</h2>
                {payOptions.data && choices.length > 0 ? (
                  <>
                    <PayMethodPicker
                      options={payOptions.data}
                      choices={choices}
                      value={picked}
                      onChange={setPayChoice}
                      totalCents={q.total}
                    />
                    <PayNote choice={picked} />
                    <p className="muted small">
                      Want this payment kept apart from your account? <a href="#/app/vouchers">Pay with plan vouchers</a>.
                    </p>
                    {mock && <p className="muted small">This is a demo: the payment page is pretend, and nothing is charged.</p>}
                  </>
                ) : mock ? (
                  <p className="muted">This is a demo, so nothing is charged.</p>
                ) : (
                  <Notice tone="info" title="Online payment opens soon">
                    Place your order now to keep today's price. When payment opens, you'll pay from your account page,
                    in your local currency where we support it or in USDT from anywhere. Your plan starts as soon as
                    it's paid.
                  </Notice>
                )}
              </section>
            </>
          )}
        </div>

        <aside className="checkout-summary" aria-label="Order summary">
          <section className="card summary">
            <h2 className="card-title">Order summary</h2>
            <ul className="summary-lines">
              {q.lines.map((l) => (
                <li key={l.label} className="summary-line">
                  <span>
                    <strong>{l.label}</strong>
                    <small>{l.detail}</small>
                  </span>
                  <span className="summary-amount">{money(l.amount, cur)}</span>
                </li>
              ))}
            </ul>
            {q.savings > 0 && (
              <p className="summary-saving">
                <Icon name="check" size={16} /> You save {money(q.savings, cur)} compared with buying a month at a time
              </p>
            )}
            <div className="summary-total">
              <span>Due today</span>
              <AnimatedTotal value={q.total} currency={cur} />
            </div>
            {error && <Notice tone="danger">{error}</Notice>}
            {empty && <p className="muted small">Tick the Dedicated IP, or choose a plan, to continue.</p>}
            {step === "choose" ? (
              <button type="button" className="btn btn-primary btn-block btn-lg" disabled={empty} onClick={review}>
                Continue
              </button>
            ) : guest && accountMethod === "key" && !confirmSent ? (
              <p className="muted small">Create your account key, or sign in with yours, then pay here.</p>
            ) : canFinish ? (
              <button type="button" className="btn btn-primary btn-block btn-lg" disabled={busy} onClick={() => void finish()}>
                {finishLabel}
              </button>
            ) : (
              <button type="button" className="btn btn-secondary btn-block btn-lg" onClick={() => navigate("/app")}>
                Back to home
              </button>
            )}
            <p className="summary-note">
              <Icon name="shieldCheck" size={16} />
              <span>
                Paid once, never renews on its own. Unused days refundable for 14 days. Prices in US dollars, VAT
                included. By paying, you agree to{" "}
                <TermsLinks />.
              </span>
            </p>
          </section>
        </aside>
      </div>

      {/* Phones and tablets: the total and the next step stay in view while choosing. */}
      <div className="checkout-bar" role="region" aria-label="Total">
        <span className="checkout-bar-total">
          <small>Due today</small>
          <AnimatedTotal value={q.total} currency={cur} />
        </span>
        {step === "choose" ? (
          <button type="button" className="btn btn-primary" disabled={empty} onClick={review}>
            Continue
          </button>
        ) : canFinish ? (
          <button type="button" className="btn btn-primary" disabled={busy} onClick={() => void finish()}>
            {busy ? "Processing…" : guest ? "Continue" : payAmount || mock ? "Pay now" : "Place order"}
          </button>
        ) : null}
      </div>
    </>
  );
}

/** What the chosen plan gives, from the price list, plus its device limit and the guarantee. */
function Included({ plan }: { plan: Product }) {
  return (
    <section className="card">
      <h2 className="card-title">What you get</h2>
      <ul className="check-list">
        <li>
          <Icon name="check" size={18} /> Up to {plan.maxDevices} devices
        </li>
        {plan.features.map((f) => (
          <li key={f}>
            <Icon name="check" size={18} /> {f}
          </li>
        ))}
        <li>
          <Icon name="check" size={18} /> Paid once: it never renews on its own
        </li>
        <li>
          <Icon name="check" size={18} /> Unused days refundable for 14 days
        </li>
      </ul>
    </section>
  );
}

function AddOnCard({
  addon,
  currency,
  checked,
  onChange,
  title,
  text,
  highlight = false,
}: {
  addon: Product;
  currency: string;
  checked: boolean;
  onChange: (v: boolean) => void;
  title: string;
  text: string;
  highlight?: boolean;
}) {
  const { keys } = useApp();
  // Every place taken: it can still be bought, and waits in the account as a credit, refundable.
  const soldOut = !!keys.data && keys.data.countries.length === 0;
  return (
    <section className={highlight ? "card addon-offer addon-offer-highlight" : "card addon-offer"}>
      <label className="addon-check">
        <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} />
        <span className="addon-check-text">
          <span className="addon-check-head">
            <strong>{title}</strong>
            <Badge tone="brand">Optional</Badge>
          </span>
          <span className="muted">{text}</span>
          {addon.features.length > 0 && (
            <ul className="check-list check-list-compact">
              {addon.features.map((f) => (
                <li key={f}>
                  <Icon name="check" size={16} /> {f}
                </li>
              ))}
            </ul>
          )}
        </span>
        <span className="addon-check-price">
          <strong>+{money(addon.amount, currency)}</strong>
          <small>{addonPeriod(addon)}</small>
        </span>
      </label>
      {soldOut && (
        <Notice tone="warning" title="Every dedicated IP is taken right now">
          You can still add one. It waits in your account as a credit until a place frees up, and its 30 days start
          only when you activate it. Unused credits can be refunded within 14 days of paying.
        </Notice>
      )}
    </section>
  );
}

function PricesUnavailable({ prices }: { prices: Loaded<Catalog> }) {
  return (
    <>
      <a className="back-link" href="#/app">
        <Icon name="arrowLeft" size={18} /> Home
      </a>
      <PageHeader title="Choose your plan" />
      <section className="card">
        {prices.loading ? (
          <Spinner label="Loading prices" />
        ) : (
          <Notice tone="danger" title="We couldn't load our prices">
            <p>{prices.error ?? "Please try again."}</p>
            <div className="actions">
              <button type="button" className="btn btn-secondary" onClick={prices.refresh}>
                Try again
              </button>
            </div>
          </Notice>
        )}
      </section>
    </>
  );
}

/** The total, briefly highlighted whenever it changes so the update is noticed. */
function AnimatedTotal({ value, currency }: { value: number; currency: string }) {
  const [flash, setFlash] = useState(false);
  const first = useRef(true);
  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    setFlash(true);
    const t = setTimeout(() => setFlash(false), 600);
    return () => clearTimeout(t);
  }, [value]);
  return (
    <strong className={flash ? "summary-total-value summary-total-flash" : "summary-total-value"} aria-live="polite">
      {money(value, currency)}
    </strong>
  );
}
