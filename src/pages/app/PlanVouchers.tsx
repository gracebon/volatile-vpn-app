import { useExplained } from "../../components/Explained";
import { useEffect, useMemo, useState } from "react";
import { AuthForm } from "../../components/AuthForm";
import { Icon } from "../../components/Icon";
import { TermsCheckbox } from "../../components/Terms";
import { Card, Notice, PageHeader, Spinner } from "../../components/ui";
import { ApiError, type BillingOrder } from "../../lib/api";
import { dateOf, orderNumber, planEnd } from "../../lib/format";
import { choicesFor, type PayChoice } from "../../lib/payments";
import {
  isPlanVoucher,
  PLAN_PRODUCT,
  rememberBuyerOrder,
  savedBuyerKey,
  WAIT_MS,
  withBuyer,
} from "../../lib/planVouchers";
import { money } from "../../lib/pricing";
import { collectVouchers } from "../../lib/voucher";
import type { StoredVoucher } from "../../lib/wallet";
import { describeError, FriendlyError, keepVoucher, useApp, usePaymentOptions, useWallet, wallet } from "../../services";
import { OrderBadge, refundable } from "./Account";
import { choiceAmount, explainPayError, PayMethodPicker, PayNote } from "./Pay";


/** When this device's buying key is gone, nothing here can reach the vouchers it paid for. */
const BUYER_GONE = "This device no longer holds the account that bought your vouchers. Your vouchers are safe: please contact us.";

/** #/app/vouchers: buy plan time apart from the account that uses it, and spend it here. */
export function PlanVouchers() {
  const w = useWallet();
  const tip = useExplained("planVoucher");
  const mine = useMemo(() => w.vouchers.filter((v) => isPlanVoucher(v) && !v.spent_without_claim), [w.vouchers]);
  return (
    <>
      <PageHeader
        title={
          <>
            Pay apart from your account
            {tip.info}
          </>
        }
        description="Your bank and our payment provider see who pays. Plan vouchers keep that apart from the account you use."
      />
      {tip.panel}
      <div className="account-grid">
        <div className="voucher-column">
          <SpendCard vouchers={mine} />
          <CollectCard />
          <BuyerOrdersCard />
          <HowCard />
        </div>
        <div className="voucher-column">
          <BuyCard />
        </div>
      </div>
    </>
  );
}

function SpendCard({ vouchers }: { vouchers: StoredVoucher[] }) {
  const { api, auth, session, account, setPlan } = useApp();
  const [anyway, setAnyway] = useState(false);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<{ tone: "success" | "danger"; text: string } | null>(null);
  const recent = vouchers.some((v) => Date.now() - v.obtained_at < WAIT_MS);
  const one = vouchers.length === 1;
  const until = vouchers.map((v) => v.redeem_until).sort()[0];

  async function spend() {
    setBusy(true);
    setNotice(null);
    const drop = (ids: string[]) => wallet.update((x) => ({ ...x, vouchers: x.vouchers.filter((v) => !ids.includes(v.id)) }));
    try {
      const token = (await auth.getSession()).data.session?.access_token;
      if (!token) throw new Error("sign in first");
      let added = 0, spent = 0, plan: { valid_until: string } | null = null;
      try {
        const result = await api.redeemPlanVouchers(token, vouchers);
        drop(vouchers.map((v) => v.id));
        added = result.months_added;
        plan = result.plan;
      } catch (e) {
        if (!(e instanceof ApiError && e.code === "voucher_spent")) throw e;
        // One of them was already used (elsewhere, or by a lost answer): spend them one by one.
        for (const v of vouchers) {
          try {
            const result = await api.redeemPlanVouchers(token, [v]);
            added += result.months_added;
            plan = result.plan;
            drop([v.id]);
          } catch (inner) {
            if (inner instanceof ApiError && inner.code === "voucher_spent") {
              spent++;
              drop([v.id]);
            } else throw inner;
          }
        }
      }
      account.refresh();
      if (added > 0) setPlan("active");
      setNotice({
        tone: added > 0 ? "success" : "danger",
        text: (added > 0
          ? `Added ${added} ${added === 1 ? "month" : "months"}. Your plan runs until ${planEnd(plan!.valid_until)}.`
          : "These vouchers were already used.") +
          (spent > 0 && added > 0 ? ` ${spent} ${spent === 1 ? "voucher was" : "vouchers were"} already used, and we removed ${spent === 1 ? "it" : "them"}.` : ""),
      });
    } catch (e) {
      setNotice({ tone: "danger", text: describeError(e) });
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card title="Your plan vouchers" description="Each one is a month of the plan, kept on this device.">
      {notice && <Notice tone={notice.tone}>{notice.text}</Notice>}
      {vouchers.length === 0 ? (
        <p className="muted">No plan vouchers on this device right now. You can buy some, or restore a backup from your account page.</p>
      ) : (
        <>
          <p className="voucher-count">
            <strong>{vouchers.length} {vouchers.length === 1 ? "month" : "months"}</strong> of VPN
            {until && <span className="muted"> · use by {dateOf(until)}</span>}
          </p>
          {!session ? (
            <>
              <p className="muted small">Sign in, or create an account (no email needed), to use them.</p>
              <AuthForm initialMode="signup" />
            </>
          ) : (
            <>
              {recent && (
                <Notice tone="warning" title="For more privacy, wait a little">
                  You got {one ? "this" : "these"} just now. Using {one ? "it" : "them"} right away, on the same network,
                  could link {one ? "it" : "them"} back to the payment. Waiting a few hours, or switching networks, keeps the
                  two apart.
                  <label className="check">
                    <input type="checkbox" checked={anyway} onChange={(e) => setAnyway(e.target.checked)} />
                    <span>Use {one ? "it" : "them"} now anyway</span>
                  </label>
                </Notice>
              )}
              <div className="actions">
                <button type="button" className="btn btn-primary" disabled={busy || (recent && !anyway)} onClick={() => void spend()}>
                  {busy ? "Adding…" : `Add ${vouchers.length} ${vouchers.length === 1 ? "month" : "months"} to this account`}
                </button>
              </div>
            </>
          )}
        </>
      )}
    </Card>
  );
}

function BuyCard() {
  const { api, auth, buyerAuth, prices, terms } = useApp();
  const options = usePaymentOptions(api, auth, null);
  const choices = useMemo(() => (options.data ? choicesFor(options.data) : []), [options.data]);
  const products = prices.data?.vouchers ?? [];
  const [productId, setProductId] = useState<string | null>(null);
  const [choice, setChoice] = useState<PayChoice | null>(null);
  const [agreed, setAgreed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const product = products.find((p) => p.id === productId) ?? products.find((p) => p.months === 12) ?? products[0];
  const picked = choice ?? choices[0] ?? null;

  async function pay() {
    if (!product || !picked) return;
    if (!agreed) return setError("Please accept the Terms of Service and the Acceptable Use Policy first.");
    setBusy(true);
    setError(null);
    let leaving = false;
    try {
      const url = await withBuyer(api, buyerAuth, { create: true, terms: terms.data?.acceptance ?? null }, async (token) => {
        const { order } = await api.checkout(token, { items: [product.id], idempotency_key: crypto.randomUUID(), expected_total: product.amount });
        const page = await api.pay(token, order.id, picked);
        rememberBuyerOrder(order.id);
        return page.url;
      });
      if (!url) throw new FriendlyError(BUYER_GONE);
      leaving = true;
      window.location.assign(url);
    } catch (e) {
      setError(e instanceof ApiError && e.code === "price_changed" ? "Prices just changed. Please check the new total." : explainPayError(e));
      if (e instanceof ApiError && e.code === "price_changed") prices.refresh();
    } finally {
      if (!leaving) setBusy(false);
    }
  }

  return (
    <Card title="Buy vouchers" description="The same prices as the plans, paid from a separate account this device makes, not yours.">
      {products.length === 0 ? (
        <Spinner label="Loading prices" />
      ) : (
        <>
          <p className="section-label" id="voucher-length">How long</p>
          <div className="plan-options" role="radiogroup" aria-labelledby="voucher-length">
            {products.map((p) => (
              <button
                key={p.id}
                type="button"
                role="radio"
                aria-checked={product?.id === p.id}
                className="plan-option"
                onClick={() => setProductId(p.id)}
              >
                <span className="plan-option-radio" aria-hidden="true" />
                <span className="plan-option-text">
                  <strong>{p.name}</strong>
                  <small>{p.voucherCount === 1 ? "One voucher, for a month" : `${p.voucherCount} vouchers, a month each`}</small>
                </span>
                <span className="plan-option-price">
                  <strong>{money(p.amount, p.currency)}</strong>
                </span>
              </button>
            ))}
          </div>
        </>
      )}
      {options.data && choices.length > 0 && product ? (
        <>
          <p className="section-label">How to pay</p>
          <PayMethodPicker options={options.data} choices={choices} value={picked} onChange={setChoice} totalCents={product.amount} />
          <PayNote choice={picked} ready="Your vouchers are ready" />
          <TermsCheckbox checked={agreed} onChange={setAgreed} />
          {error && <Notice tone="danger">{error}</Notice>}
          <div className="actions">
            <button type="button" className="btn btn-primary" disabled={busy || !picked} onClick={() => void pay()}>
              {busy ? "Opening the payment page…" : `Pay ${picked ? choiceAmount(options.data, picked, product.amount) : ""}`}
            </button>
          </div>
        </>
      ) : options.data && !options.data.open ? (
        <Notice tone="info" title="Online payment opens soon">You'll be able to buy vouchers here as soon as it does.</Notice>
      ) : null}
    </Card>
  );
}

/**
 * Months paid for and not yet vouchers on this device, checked only when asked: the buying
 * account signs in for this alone, then signs out (withBuyer).
 */
function CollectCard() {
  const { api, buyerAuth, keys } = useApp();
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState<{ done: number; of: number } | null>(null);
  const [result, setResult] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  if (!savedBuyerKey()) return null;

  async function collect() {
    const keyset = keys.data;
    if (!keyset) return;
    setBusy(true);
    setError(null);
    setResult(null);
    setProgress(null);
    try {
      const made = await withBuyer(api, buyerAuth, {}, async (token) => {
        const credits = (await api.account(token)).credits[PLAN_PRODUCT] ?? 0;
        if (!credits) return 0;
        let done = 0;
        setProgress({ done, of: credits });
        return collectVouchers(api, token, keyset, PLAN_PRODUCT, credits, (v) => {
          keepVoucher(v);
          setProgress({ done: ++done, of: credits });
        });
      });
      if (made === null) throw new FriendlyError(BUYER_GONE);
      setResult(made
        ? `${made} ${made === 1 ? "voucher is" : "vouchers are"} now on this device.`
        : "Every month you've paid for is already a voucher on this device.");
    } catch (e) {
      setError(describeError(e));
    } finally {
      setBusy(false);
      setProgress(null);
    }
  }

  return (
    <Card title="Collect vouchers" description="Months you've paid for that aren't vouchers on this device yet. We check only when you ask.">
      {result && <Notice tone="success">{result}</Notice>}
      {error && <Notice tone="danger">{error}</Notice>}
      <div className="actions">
        <button type="button" className="btn btn-ghost" disabled={busy || !keys.data} onClick={() => void collect()}>
          {busy ? (progress ? `Collecting: ${progress.done} of ${progress.of}` : "Checking…") : "Check and collect"}
        </button>
      </div>
    </Card>
  );
}

/** The buying account's orders: where a refund of months not yet collected is asked for. */
function BuyerOrdersCard() {
  const { api, buyerAuth } = useApp();
  const [orders, setOrders] = useState<BillingOrder[] | null>(null);
  // Months paid for and not yet collected: all a refund can give back.
  const [left, setLeft] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [asking, setAsking] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(false);
  if (!savedBuyerKey()) return null;

  // Shown only when asked: the buying account signs in for this alone (withBuyer).
  async function load() {
    setLoading(true);
    setError(null);
    try {
      const found = await withBuyer(api, buyerAuth, {}, (t) => Promise.all([api.orders(t), api.account(t)]));
      if (!found) throw new FriendlyError(BUYER_GONE);
      setOrders(found[0]);
      setLeft(found[1].credits[PLAN_PRODUCT] ?? 0);
    } catch (e) {
      setError(describeError(e));
    } finally {
      setLoading(false);
    }
  }

  async function ask(id: string) {
    setBusy(true);
    setError(null);
    try {
      const updated = await withBuyer(api, buyerAuth, {}, (t) => api.requestRefund(t, id, ""));
      if (!updated) throw new FriendlyError(BUYER_GONE);
      setOrders((list) => list?.map((o) => (o.id === id ? updated : o)) ?? null);
      setAsking(null);
      setNotice("We've received your request. We'll refund the months not yet collected, the way you paid.");
    } catch (e) {
      setError(describeError(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card title="Voucher orders" description="Paid from this device. Within 14 days, you can ask for the months not yet collected back.">
      {notice && <Notice tone="success">{notice}</Notice>}
      {error && <Notice tone="danger">{error}</Notice>}
      {orders === null && (
        <div className="actions">
          <button type="button" className="btn btn-ghost" disabled={loading} onClick={() => void load()}>
            {loading ? "Loading…" : "Show my voucher orders"}
          </button>
        </div>
      )}
      {orders?.length === 0 && <p className="muted">No voucher orders from this device yet.</p>}
      {!!orders?.length && (
      <ul className="orders">
        {orders?.map((o) => (
          <li key={o.id} className="order">
            <div className="order-head">
              <span className="order-title">
                <strong>Order {orderNumber(o.id)}</strong>
                <small>{dateOf(o.created_at)}</small>
              </span>
              <OrderBadge order={o} />
            </div>
            <p className="order-items">
              {o.lines.map((l) => `Plan vouchers, ${l.name}`).join(" and ")}
              <strong>{money(o.total, o.currency)}</strong>
            </p>
            {o.status === "pending" && o.payment?.url && (
              <div className="actions">
                <a className="btn btn-ghost btn-sm" href={o.payment.url}>Back to the payment page</a>
              </div>
            )}
            {refundable(o) && left === 0 && (
              <p className="muted small">Every month of this order is on your device as vouchers, so there's nothing left to refund.</p>
            )}
            {refundable(o) && left > 0 && asking !== o.id && (
              <div className="actions">
                <button type="button" className="btn btn-ghost btn-sm" onClick={() => setAsking(o.id)}>
                  Ask for a refund
                </button>
              </div>
            )}
            {asking === o.id && (
              <>
                <p className="muted small">
                  We'll refund the months not yet collected as vouchers. Vouchers already on this device count as used,
                  because we can't tell whose they are.
                </p>
                <div className="actions">
                  <button type="button" className="btn btn-primary btn-sm" disabled={busy} onClick={() => void ask(o.id)}>
                    {busy ? "Sending…" : "Ask for my money back"}
                  </button>
                  <button type="button" className="btn btn-ghost btn-sm" onClick={() => setAsking(null)}>
                    Cancel
                  </button>
                </div>
              </>
            )}
          </li>
        ))}
      </ul>
      )}
    </Card>
  );
}

function HowCard() {
  return (
    <Card title="How this keeps your payment apart">
      <ul className="check-list">
        <li>
          <Icon name="check" size={18} /> You pay from a separate account this device makes. It has no email, and it never uses
          the VPN.
        </li>
        <li>
          <Icon name="check" size={18} /> Each month becomes a voucher our server signs without seeing it. When you use one, we
          can check it's genuine, but not which payment it came from.
        </li>
        <li>
          <Icon name="check" size={18} /> Your bank and our payment provider still see your payment, as with any payment.
          Nothing we keep ties it to the account you use.
        </li>
      </ul>
      <p className="muted small">
        Vouchers live on this device. Download a backup from your account page to keep them safe. A refund covers months not
        yet turned into vouchers: once they're on your device, we can't tell whether they were used.
      </p>
    </Card>
  );
}

/** The way back from a payment page, for an order paid from the buying account: waits, then collects. */
export function BuyerPaymentStatus({ orderId }: { orderId: string }) {
  const { api, buyerAuth, keys } = useApp();
  const [order, setOrder] = useState<BillingOrder | null | undefined>(undefined);
  const [collected, setCollected] = useState<number | null>(null);
  const [progress, setProgress] = useState<{ done: number; of: number } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [stopped, setStopped] = useState(false);

  useEffect(() => {
    let live = true;
    const started = Date.now();
    const pause = (ms: number) => new Promise((done) => window.setTimeout(done, ms));
    const keyset = keys.data;
    // One sign-in for the whole wait, signed out at the end (withBuyer): checking every few
    // seconds with a fresh sign-in each time would run into Auth's limits. Its session isn't
    // refreshed, so the wait stops before the hour its access token lasts.
    withBuyer(api, buyerAuth, {}, async (token) => {
      while (live) {
        const found = (await api.orders(token)).find((o) => o.id === orderId) ?? null;
        if (!live) return;
        setOrder(found);
        if (found?.status === "paid" && keyset) {
          const credits = (await api.account(token)).credits[PLAN_PRODUCT] ?? 0;
          let done = 0;
          if (live) setProgress({ done, of: credits });
          const made = credits > 0
            ? await collectVouchers(api, token, keyset, PLAN_PRODUCT, credits, (v) => {
              keepVoucher(v);
              if (live) setProgress({ done: ++done, of: credits });
            })
            : 0;
          if (live) setCollected(made);
          return;
        }
        if (!found || found.status !== "pending") return;
        if (Date.now() - started > 50 * 60_000) {
          if (live) setStopped(true);
          return;
        }
        await pause(Date.now() - started < 120_000 ? 3000 : 15_000);
      }
    })
      .then((ran) => {
        if (ran === null && live) setError(BUYER_GONE);
      })
      .catch((e) => live && setError(describeError(e)));
    return () => {
      live = false;
    };
  }, [api, buyerAuth, keys.data, orderId]);

  if (error) return <Notice tone="danger">{error}</Notice>;
  if (order === undefined || (order?.status === "paid" && collected === null)) {
    return <Spinner label={progress ? `Collecting your vouchers: ${progress.done} of ${progress.of}` : "Checking your payment"} />;
  }
  if (order === null) return <Notice tone="danger">We couldn't find this payment on this device.</Notice>;
  if (order.status === "paid") {
    return (
      <>
        <PageHeader title="Your vouchers are ready" description="Paid apart from your account. Use them whenever you like." />
        <section className="card done-card">
          <span className="success-icon">
            <Icon name="check" size={24} />
          </span>
          <h2 className="card-title">
            {collected} {collected === 1 ? "month" : "months"} of VPN
          </h2>
          <p className="muted">They're on this device. For more privacy, use them a little later, or from another network.</p>
          <div className="actions">
            <a className="btn btn-primary" href="#/app/vouchers">Use them on my account</a>
          </div>
        </section>
      </>
    );
  }
  return (
    <>
      <PageHeader title="Waiting for your payment" description="Your vouchers arrive here as soon as it does." />
      <section className="card">
        {stopped
          ? <Notice tone="info">We've stopped checking for now. Once you've paid, open Pay apart from your account and press Check and collect.</Notice>
          : <Spinner label="Checking for your payment" />}
        {order.payment?.url && (
          <div className="actions">
            <a className="btn btn-secondary" href={order.payment.url}>Back to the payment page</a>
          </div>
        )}
      </section>
    </>
  );
}

