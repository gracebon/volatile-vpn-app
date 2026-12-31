import { useEffect, useMemo, useState } from "react";
import { Icon } from "../../components/Icon";
import { Notice, PageHeader, Spinner } from "../../components/ui";
import { ApiError, type BillingOrder } from "../../lib/api";
import { orderNumber } from "../../lib/format";
import {
  choiceKey,
  choicesFor,
  localAmount,
  localMoney,
  NETWORKS,
  type PayChoice,
  type PaymentOptions,
  usdtMoney,
} from "../../lib/payments";
import { money } from "../../lib/pricing";
import { accessToken, describeError, useApp, usePaymentOptions } from "../../services";

/** What the customer pays one way, in that way's own money. */
export function choiceAmount(options: PaymentOptions, choice: PayChoice, totalCents: number): string {
  if (choice.method === "usdt") return usdtMoney((totalCents / 100).toFixed(2));
  if (!options.open || !options.bank) return "";
  return localMoney(localAmount(totalCents, options.bank.perUsd, options.bank.roundTo), options.bank.currency);
}

/** Why opening the payment page failed, for the customer. */
export function explainPayError(e: unknown): string {
  if (e instanceof ApiError) {
    switch (e.code) {
      case "payments_closed":
        return "Online payment isn't open yet. Your order keeps its price until it is.";
      case "method_unavailable":
        return "That way to pay isn't available right now. Please choose another.";
      case "not_pending":
        return "This order doesn't need paying any more.";
      case "too_many_attempts":
        return "You've opened many payment pages for this order. Please try again in an hour, or contact us.";
      case "payment_provider_busy":
      case "payment_provider_unreachable":
      case "payment_provider_error":
      case "payments_unavailable":
        return "We couldn't open the payment page just now. Nothing was charged. Please try again in a minute.";
    }
  }
  return describeError(e);
}

/** The ways to pay, as radio cards, each with its amount. */
export function PayMethodPicker({ options, choices, value, onChange, totalCents }: {
  options: PaymentOptions;
  choices: PayChoice[];
  value: PayChoice | null;
  onChange: (choice: PayChoice) => void;
  totalCents: number;
}) {
  return (
    <div className="plan-options" role="radiogroup" aria-label="How to pay">
      {choices.map((c) => (
        <button
          key={choiceKey(c)}
          type="button"
          role="radio"
          aria-checked={value !== null && choiceKey(value) === choiceKey(c)}
          className="plan-option"
          onClick={() => onChange(c)}
        >
          <span className="plan-option-radio" aria-hidden="true" />
          <span className="plan-option-text">
            <strong>{c.method === "bank" ? "Bank transfer" : "USDT"}</strong>
            <small>{c.method === "bank" ? "In your local currency" : `On ${NETWORKS[c.network]}`}</small>
          </span>
          <span className="plan-option-price">
            <strong>{choiceAmount(options, c, totalCents)}</strong>
          </span>
        </button>
      ))}
    </div>
  );
}

/** What to know before paying the chosen way. */
/** How to pay the chosen way; `ready` says what happens on payment ("Your plan starts"). */
export function PayNote({ choice, ready = "Your plan starts" }: { choice: PayChoice | null; ready?: string }) {
  if (!choice) return null;
  if (choice.method === "bank") {
    return (
      <p className="muted small">
        You'll get account details to send the exact amount to, from your banking app. {ready} as soon as the transfer
        arrives, usually within minutes.
      </p>
    );
  }
  return (
    <Notice tone="warning" title={`Send USDT on ${NETWORKS[choice.network]} only`}>
      Coins sent on another network, or another coin, can't be recovered. {ready} once the network confirms the payment.
    </Notice>
  );
}

/** Opens the payment page for a pending order of this account. */
export function usePay() {
  const { api, auth } = useApp();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function pay(orderId: string, choice: PayChoice): Promise<void> {
    setBusy(true);
    setError(null);
    try {
      const page = await api.pay(await accessToken(auth), orderId, choice);
      window.location.assign(page.url);
    } catch (e) {
      setError(explainPayError(e));
      setBusy(false);
    }
  }
  return { pay, busy, error, setError };
}

/**
 * The ways to pay a pending order, and the button to the payment page; in a
 * card of its own when it has a title. Nothing while online payment is closed.
 */
export function PayPanel({ order, title }: { order: BillingOrder; title?: string }) {
  const { api, auth, session } = useApp();
  const options = usePaymentOptions(api, auth, session?.user.id ?? null);
  const choices = useMemo(() => (options.data ? choicesFor(options.data) : []), [options.data]);
  const [choice, setChoice] = useState<PayChoice | null>(null);
  const { pay, busy, error } = usePay();
  const picked = choice ?? choices[0] ?? null;
  if (!options.data?.open || choices.length === 0) return null;
  const panel = (
    <div className="pay-panel">
      <PayMethodPicker options={options.data} choices={choices} value={picked} onChange={setChoice} totalCents={order.total} />
      <PayNote choice={picked} />
      {error && <Notice tone="danger">{error}</Notice>}
      <div className="actions">
        <button
          type="button"
          className="btn btn-primary"
          disabled={busy || !picked}
          onClick={() => picked && void pay(order.id, picked)}
        >
          {busy ? "Opening the payment page…" : `Pay ${picked ? choiceAmount(options.data, picked, order.total) : ""}`}
        </button>
      </div>
    </div>
  );
  return title
    ? (
      <section className="card">
        <h2 className="card-title">{title}</h2>
        {panel}
      </section>
    )
    : panel;
}

/** A paid order: what it unlocked, and what to do next. */
export function OrderDone({ order }: { order: BillingOrder }) {
  const withIp = order.lines.some((l) => l.kind === "addon");
  const ipOnly = withIp && !order.lines.some((l) => l.kind === "plan");
  return (
    <>
      <PageHeader
        title="You're all set"
        description={ipOnly ? "Your Dedicated IP is ready to activate." : "Your plan is active. Here's what to do next."}
      />
      <section className="card done-card">
        <span className="success-icon">
          <Icon name="check" size={24} />
        </span>
        <h2 className="card-title">Order {orderNumber(order.id)}</h2>
        <p className="muted">{money(order.total, order.currency)} paid. Thanks for your order.</p>
        <p className="muted">
          {ipOnly
            ? "Activate it whenever you like, in the country you choose."
            : withIp
            ? "Add your first device, then set up your dedicated IP whenever you're ready."
            : "Add your first device to start using the VPN."}
        </p>
        <div className="actions">
          {ipOnly ? (
            <a className="btn btn-primary" href="#/app/dedicated-ip">
              Set up your dedicated IP
            </a>
          ) : (
            <>
              <a className="btn btn-primary" href="#/app/devices/new">
                <Icon name="plus" size={18} /> Add a device
              </a>
              {withIp && (
                <a className="btn btn-secondary" href="#/app/dedicated-ip">
                  Set up your dedicated IP
                </a>
              )}
            </>
          )}
        </div>
      </section>
    </>
  );
}

/** What has arrived so far on an order's payment page, if anything. */
function received(order: BillingOrder): string | null {
  const p = order.payment;
  if (!p || Number(p.received) <= 0) return null;
  const show = (amount: string) => (p.currency === "USDT" ? usdtMoney(amount) : localMoney(amount, p.currency));
  return `${show(p.received)} of ${show(p.amount)}`;
}

/** #/app/payment/<order id>: where the payment page sends the customer back. It waits for the payment to arrive. */
export function PaymentStatus({ orderId }: { orderId: string }) {
  const { api, auth, account } = useApp();
  const [order, setOrder] = useState<BillingOrder | null | undefined>(undefined);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    let timer: number | undefined;
    const started = Date.now();
    async function check() {
      try {
        const found = (await api.orders(await accessToken(auth))).find((o) => o.id === orderId) ?? null;
        if (!live) return;
        setOrder(found);
        setError(null);
        if (found?.status === "paid") account.refresh();
        if (!found || found.status !== "pending") return;
      } catch (e) {
        if (live) setError(describeError(e));
      }
      // Every 3 seconds for two minutes, then every 15: a transfer can take a while.
      if (live) timer = window.setTimeout(check, Date.now() - started < 120_000 ? 3000 : 15_000);
    }
    void check();
    return () => {
      live = false;
      window.clearTimeout(timer);
    };
  }, [api, auth, orderId, account.refresh]);

  if (order === undefined) {
    return error ? <Notice tone="danger">{error}</Notice> : <Spinner label="Checking your payment" />;
  }
  if (order === null) {
    return (
      <>
        <PageHeader title="We couldn't find this order" />
        <section className="card">
          <p className="muted">It may belong to another account. Your orders are on your account page.</p>
          <div className="actions">
            <a className="btn btn-primary" href="#/app/account">See your orders</a>
          </div>
        </section>
      </>
    );
  }
  if (order.status === "paid") return <OrderDone order={order} />;
  if (order.status !== "pending") {
    return (
      <>
        <PageHeader title={`Order ${orderNumber(order.id)}`} />
        <section className="card">
          <p className="muted">{order.status === "cancelled" ? "This order was cancelled." : "This order was refunded."}</p>
          <div className="actions">
            <a className="btn btn-primary" href="#/app/account">See your orders</a>
          </div>
        </section>
      </>
    );
  }
  const part = received(order);
  return (
    <>
      <PageHeader title="Waiting for your payment" description={`Order ${orderNumber(order.id)}, ${money(order.total, order.currency)}`} />
      <section className="card">
        <div className="waiting-line">
          <Spinner label="Checking for your payment" />
          <p className="muted">
            This page updates by itself. Bank transfers usually arrive within minutes, and USDT once the network confirms
            it. You can leave: your plan starts as soon as the payment arrives.
          </p>
        </div>
        {part && (
          <Notice tone="warning" title="Part of your payment has arrived">
            We've received {part}. Please send the rest the same way, or contact us and we'll sort it out.
          </Notice>
        )}
        {error && <Notice tone="danger">{error}</Notice>}
        {order.payment?.url && (
          <div className="actions">
            <a className="btn btn-secondary" href={order.payment.url}>
              Back to the payment page
            </a>
          </div>
        )}
      </section>
      <PayPanel order={order} title="Pay another way" />
    </>
  );
}
