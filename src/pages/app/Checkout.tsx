import { Explained, useExplained } from "../../components/Explained";
import { type FormEvent, useEffect, useMemo, useRef, useState } from "react";
import { authMessage, returnUrl } from "../../components/AuthForm";
import { Icon } from "../../components/Icon";
import { Badge, Card, Field, Notice, PageHeader, PasswordInput, Spinner } from "../../components/ui";
import { ApiError, type BillingOrder } from "../../lib/api";
import { choiceAmount, explainPayError, OrderDone, PayMethodPicker, PayNote, PayPanel } from "./Pay";
import { KeySignIn, KeySignUp, MethodSwitch } from "../../components/AccountKey";
import { attemptKey, clearCart, loadCart, saveCart } from "../../lib/cart";
import { choicesFor, type PayChoice } from "../../lib/payments";
import { orderNumber, planEnd } from "../../lib/format";
import {
  addonFor,
  addonPeriod,
  type Catalog,
  money,
  NO_PLAN,
  type Order,
  orderAddons,
  orderItems,
  perMonth,
  planById,
  quote,
  savingPercent,
  withAddon,
} from "../../lib/pricing";
import { accessToken, describeError, type Loaded, navigate, rememberReturn, useApp, usePaymentOptions } from "../../services";
import { IncludedList } from "../Landing";
import { TermsLinks } from "../Legal";
import { TermsCheckbox, useSignUpTerms } from "../../components/Terms";

type Step = "choose" | "review" | "placed" | "done";

/**
 * Plan, optional add-ons, review, order. Prices come from Supabase and no
 * account is needed to look, choose or see the total: a guest creates one (or
 * signs in) in the review step, and the same button then orders. What every
 * plan includes is listed apart from the add-ons, the only things that cost
 * extra, and every add-on on sale is offered. Anyone who skipped them is offered
 * them once more at review, where ticking one updates the total at once.
 * Checkout sends product ids and the total shown; the server sets the amount,
 * and refuses the order if the prices changed.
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
  const [order, setOrder] = useState<Order>(() => {
    const cart = loadCart();
    if (!withDedicatedIp) return cart;
    // From the Dedicated IP pages: the add-on ticked, and a running plan kept.
    const suggested = addonFor(catalog, hasPlan ? null : planById(catalog, cart.plan));
    return { plan: hasPlan ? NO_PLAN : cart.plan, addons: suggested ? [suggested.id] : [] };
  });
  // Whether the add-ons were left out at the first step: only then are they offered again.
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
  // Only add-ons still on sale: one a saved basket names may since have gone.
  const basket: Order = { plan: plan?.id ?? NO_PLAN, addons: orderAddons(catalog, order).map((a) => a.id) };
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
  }, [basket.plan, basket.addons.join(",")]); // eslint-disable-line react-hooks/exhaustive-deps

  function review() {
    if (empty) return;
    setSkippedAddOn(basket.addons.length === 0 && catalog.addons.length > 0 && !keep);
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
      // New prices, or something no longer for sale: reload the list, which drops what's gone from the basket,
      // and let the customer look before ordering again.
      if (err instanceof ApiError && (err.code === "price_changed" || err.code === "unknown_item")) prices.refresh();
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
          ? "Add more time to your plan, or keep it and buy an add-on."
          : "Every plan has every feature and every location. Longer plans cost less per month."}
      />

      <div className="checkout">
        <div className="checkout-main">
          {step === "choose" ? (
            <>
              <section className="card">
                <Explained topic="paidOnce">
                  {(info) => (
                    <h2 className="card-title">
                      Plan
                      {info}
                    </h2>
                  )}
                </Explained>
                <div className="plan-options" role="radiogroup" aria-label="Plan">
                  {hasPlan && (
                    <button
                      type="button"
                      role="radio"
                      aria-checked={keep}
                      className="plan-option"
                      onClick={() => {
                        // Keeping the plan buys add-ons only: one is ticked if none is yet.
                        const suggested = addonFor(catalog, null);
                        setOrder({ plan: NO_PLAN, addons: basket.addons.length || !suggested ? basket.addons : [suggested.id] });
                      }}
                    >
                      <span className="plan-option-radio" aria-hidden="true" />
                      <span className="plan-option-text">
                        <strong>Keep my current plan</strong>
                        <small>
                          {account.data?.plan ? `Active until ${planEnd(account.data.plan.valid_until)}` : "It stays as it is"}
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

              <Included catalog={catalog} />

              <AddOns catalog={catalog} order={order} onChange={setOrder} />
            </>
          ) : (
            <>
              {skippedAddOn && (
                <AddOns
                  highlight
                  catalog={catalog}
                  order={order}
                  onChange={setOrder}
                  title="Want an add-on too?"
                  text="Add one to this order now, and the total updates at once. Each is paid once and never renews on its own."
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
                <Explained topic="payment">
                  {(info) => (
                    <h2 className="card-title">
                      Payment
                      {info}
                    </h2>
                  )}
                </Explained>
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
            {empty && <p className="muted small">Tick an add-on, or choose a plan, to continue.</p>}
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

/** What every plan includes: the landing page's list, so the two never disagree. */
function Included({ catalog }: { catalog: Catalog }) {
  return (
    <Card title="Included in every plan" description="Whichever plan you choose. Only add-ons cost extra.">
      <IncludedList catalog={catalog} />
      <p className="included-note">
        <Icon name="shieldCheck" size={16} /> Paid once: it never renews on its own.
      </p>
    </Card>
  );
}

/**
 * Every add-on on sale, each with its own tick, set apart from the plans:
 * they're the only things that cost extra. A new Dedicated IP in the price
 * list shows here as it is (see Catalog.addons for other kinds).
 */
function AddOns({
  catalog,
  order,
  onChange,
  title = "Add-ons",
  text = "Optional extras on top of a plan. Each is paid once and never renews on its own.",
  highlight = false,
}: {
  catalog: Catalog;
  order: Order;
  onChange: (order: Order) => void;
  title?: string;
  text?: string;
  highlight?: boolean;
}) {
  const { keys } = useApp();
  const tip = useExplained("dedicatedIp");
  if (catalog.addons.length === 0) return null;
  // Every place taken: an add-on can still be bought, and waits in the account as a credit, refundable.
  // Every add-on so far is a Dedicated IP, which is what this notice is about.
  const soldOut = !!keys.data && keys.data.countries.length === 0;
  return (
    <Card
      title={
        <>
          {title}
          {tip.info}
        </>
      }
      description={text}
      className={highlight ? "addons-card addon-offer-highlight" : "addons-card"}
    >
      {tip.panel}
      <ul className="addon-options">
        {catalog.addons.map((addon) => (
          <li key={addon.id} className="addon-option">
            <label className="addon-check">
              <input
                type="checkbox"
                checked={order.addons.includes(addon.id)}
                onChange={(e) => onChange(withAddon(order, addon.id, e.target.checked))}
              />
              <span className="addon-check-text">
                <span className="addon-check-head">
                  <strong>{addon.name}</strong>
                  <Badge tone="brand">Add-on</Badge>
                </span>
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
                <strong>+{money(addon.amount, catalog.currency)}</strong>
                <small>{addonPeriod(addon)}</small>
              </span>
            </label>
            {soldOut && (
              <Notice tone="warning" title="Every dedicated IP is taken right now">
                You can still add one. It waits in your account as a credit until a place frees up, and its 30 days
                start only when you activate it. Unused credits can be refunded within 14 days of paying.
              </Notice>
            )}
          </li>
        ))}
      </ul>
    </Card>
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
