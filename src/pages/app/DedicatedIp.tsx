import { useExplained } from "../../components/Explained";
import { isDedicatedIpVoucher } from "../../lib/planVouchers";
import { useCallback, useEffect, useState } from "react";
import { Blocking } from "../../components/Blocking";
import { DeviceGuide } from "../../components/DeviceGuide";
import { Icon } from "../../components/Icon";
import { QrCode } from "../../components/QrCode";
import { WayInChoice, wayInPlace } from "../../components/WayInChoice";
import { Badge, Card, Flag, Notice, PageHeader, Place, Spinner } from "../../components/ui";
import { type Api, ApiError, type ExitStatus, type ExitView } from "../../lib/api";
import { GUIDE_TITLE, guessPlatform } from "../../lib/deviceGuides";
import { ago, byName, countryName, dateTime, day, download, productName } from "../../lib/format";
import {
  blindVoucher,
  finalizeVoucher,
  importPublicKey,
  issueRequest,
  issuingKeys,
  type PublicKeySpec,
  redeemable,
  redeemRequest,
  renewRequest,
  VoucherError,
} from "../../lib/voucher";
import { DEFAULT_FILTER, filterName } from "../../devices";
import { applyStatus, newId, type Platform, type StoredExit, type StoredVoucher } from "../../lib/wallet";
import { DIRECT, exitRoute } from "../../lib/wayIn";
import { configFileName, type DnsFilter, generateKeyPair, renderConfig, supportsX25519 } from "../../lib/wireguard";
import { accessToken, describeError, FriendlyError, keepVoucher, useApp, useWallet, wallet } from "../../services";
import { TermsCheckbox } from "../../components/Terms";

export function DedicatedIp() {
  const w = useWallet();
  // Plan vouchers live in the same wallet: this page is for Dedicated IP ones.
  const usable = w.vouchers.filter((v) => isDedicatedIpVoucher(v) && !v.spent_without_claim);
  const used = w.vouchers.filter((v) => isDedicatedIpVoucher(v) && v.spent_without_claim);
  const fresh = w.exits.length === 0 && usable.length === 0;

  return (
    <>
      <PageHeader
        title="Dedicated IP"
        description={
          <>
            <Badge tone="brand">Optional add-on</Badge> Your own server and IP address, on top of your plan.
          </>
        }
      />
      {fresh && <HowItWorks />}
      {w.exits.length > 0 && (
        <section className="stack">
          <h2 className="section-label">Your dedicated IPs</h2>
          {w.exits.map((exit) => {
            const n = w.exits.filter((e) => e.country === exit.country).findIndex((e) => e.id === exit.id) + 1;
            return <ExitCard key={exit.id} exit={exit} n={n} />;
          })}
        </section>
      )}
      {usable.length > 0 && <ActivateCard vouchers={usable} />}
      <BuyCard />
      {used.length > 0 && (
        <Card title="Used vouchers" description="These were used, but setup didn't finish on this device. They can't be activated again.">
          <ul className="mini-list">
            {used.map((v) => (
              <li key={v.id} className="mini-row">
                <span className="mini-text">
                  <strong>{productName(v.product, v.days)}</strong>
                  {v.attempt && <span className="muted">{countryName(v.attempt.country)}</span>}
                </span>
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  onClick={() => wallet.update((x) => ({ ...x, vouchers: x.vouchers.filter((y) => y.id !== v.id) }))}
                >
                  Remove
                </button>
              </li>
            ))}
          </ul>
        </Card>
      )}
    </>
  );
}

function HowItWorks() {
  return (
    <section className="card addon-how">
      <h2 className="card-title">How it works</h2>
      <ol className="how-steps">
        <li>
          <span className="how-icon">
            <Icon name="key" size={20} />
          </span>
          <strong>Get your voucher</strong>
          <span>It's made on this device as soon as you pay.</span>
        </li>
        <li>
          <span className="how-icon">
            <Icon name="eyeOff" size={20} />
          </span>
          <strong>Activate it anonymously</strong>
          <span>Choose a country. Your account isn't used, so even we can't connect the two.</span>
        </li>
        <li>
          <span className="how-icon">
            <Icon name="server" size={20} />
          </span>
          <strong>Get your own server</strong>
          <span>It's usually ready within half an hour. Add it to WireGuard like any device.</span>
        </li>
      </ol>
    </section>
  );
}

type BuyState =
  | { kind: "idle" }
  | { kind: "busy"; step: string }
  | { kind: "done" }
  | { kind: "error"; title: string; detail: string };

function BuyCard() {
  const { api, auth, keys, credits, setCredits, session } = useApp();
  const tip = useExplained("voucher");
  const [state, setState] = useState<BuyState>({ kind: "idle" });
  // Whether a place is free, as last asked afresh; null goes by the page's copy of the keyset.
  const [placesFree, setPlacesFree] = useState<boolean | null>(null);
  const [checking, setChecking] = useState(false);
  const products = keys.data ? issuingKeys(keys.data).filter(isDedicatedIpVoucher) : [];
  // A voucher counts as used once taken, so while every place is taken the credit stays in the account.
  const soldOut = placesFree === null ? !!keys.data && keys.data.countries.length === 0 : !placesFree;

  /** Asks the panel afresh, past the browser's 5-minute copy, whether a place is free right now. */
  async function checkPlaces(): Promise<boolean> {
    const free = (await api.keyset({ fresh: true })).countries.length > 0;
    setPlacesFree(free);
    return free;
  }

  async function buy(spec: PublicKeySpec) {
    try {
      setState({ kind: "busy", step: "Checking for a free place" });
      if (!(await checkPlaces())) {
        setState({ kind: "idle" });
        return;
      }
      setState({ kind: "busy", step: "Preparing your voucher" });
      const publicKey = await importPublicKey(spec);
      const blinded = await blindVoucher(spec, publicKey);
      setState({ kind: "busy", step: "Getting your voucher" });
      const issued = await api.issue(await accessToken(auth), issueRequest(blinded));
      setCredits(issued.credits_left);
      setState({ kind: "busy", step: "Checking your voucher" });
      const voucher = await finalizeVoucher(blinded, publicKey, issued.blind_sig);
      keepVoucher(voucher);
      setState({ kind: "done" });
    } catch (e) {
      const fail = (title: string, detail: string) => setState({ kind: "error", title, detail });
      if (e instanceof ApiError && e.status === 401) fail("Please sign in again", "Your session has expired.");
      else if (e instanceof ApiError && e.code === "no_credit") {
        setCredits(0);
        fail("You're out of credits", "Add a month of Dedicated IP at checkout, then come back to get your voucher.");
      } else if (e instanceof ApiError && (e.code === "key_retired" || e.code === "unknown_key")) {
        keys.refresh();
        fail("Vouchers were just updated", "Please try again.");
      } else if (e instanceof VoucherError && e.code === "bad_signature") {
        fail("This voucher didn't pass our security check", "We didn't save it. Your credit may have been used: please contact us.");
      } else fail("We couldn't get your voucher", describeError(e));
    }
  }

  return (
    <Card
      title={
        <>
          Buy a voucher
          {tip.info}
        </>
      }
      description={
        credits === undefined || credits === null
          ? "Each voucher activates one dedicated IP for 30 days. Your credit balance shows after your first voucher."
          : "Each voucher activates one dedicated IP for 30 days."
      }
      aside={
        credits === undefined || credits === null ? undefined : (
          <span className="credits">
            <span className="credits-value">{credits}</span>
            <span className="credits-label">{credits === 1 ? "credit" : "credits"}</span>
          </span>
        )
      }
    >
      {tip.panel}
      <p className="muted small">
        Each month of Dedicated IP you buy adds one credit.{" "}
        <a href="#/app/checkout/dedicated-ip">Add Dedicated IP months</a>
      </p>
      {keys.loading && !keys.data && <Spinner label="Loading" />}
      {keys.error && !keys.data && (
        <Notice tone="danger" title="We couldn't load vouchers">
          <p>{keys.error}</p>
          <button type="button" className="btn btn-secondary btn-sm" onClick={keys.refresh}>
            Try again
          </button>
        </Notice>
      )}
      {keys.data && products.length === 0 && (
        <Notice tone="warning" title="Vouchers aren't available right now">Please check back soon.</Notice>
      )}
      {keys.data && products.length > 0 && soldOut && (
        <Notice tone="warning" title="Every dedicated IP is taken right now">
          {credits ? (
            <p>
              {credits === 1 ? "Your credit stays" : "Your credits stay"} in your account until a place frees up. Unused
              credits can be refunded within 14 days of paying, from <a href="#/app/account">your orders</a>.
            </p>
          ) : (
            <p>Please check back soon.</p>
          )}
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            disabled={checking}
            onClick={() => {
              setChecking(true);
              checkPlaces()
                .catch(() => undefined)
                .finally(() => setChecking(false));
            }}
          >
            {checking ? "Checking…" : "Check again"}
          </button>
        </Notice>
      )}
      {!session && (
        <div className="actions">
          <a className="btn btn-primary" href="#/app/checkout/dedicated-ip">
            Add Dedicated IP at checkout
          </a>
          <a className="btn btn-ghost" href="#/signin">
            I have an account
          </a>
        </div>
      )}
      {session && (
        <div className="actions">
          {products.map((spec) => (
            <button
              key={spec.kid}
              type="button"
              className="btn btn-primary"
              disabled={state.kind === "busy" || soldOut}
              onClick={() => void buy(spec)}
            >
              <Icon name="plus" size={18} /> Get a {productName(spec.product, spec.days)} voucher · 1 credit
            </button>
          ))}
        </div>
      )}
      {state.kind === "busy" && <Spinner label={`${state.step}…`} />}
      {state.kind === "error" && (
        <Notice tone="danger" title={state.title}>
          {state.detail}
        </Notice>
      )}
      {state.kind === "done" && (
        <Notice tone="success" title="Your voucher is ready">
          It's saved on this device. For the most privacy, activate it later: a few hours from now, ideally on a different
          network.
        </Notice>
      )}
    </Card>
  );
}

/** Activating within an hour of buying gets a warning and needs a tick. */
const SOON_MS = 60 * 60 * 1000;

type ActivateState = { kind: "idle" } | { kind: "busy"; step: string } | { kind: "error"; title: string; detail: string };

function ActivateCard({ vouchers }: { vouchers: StoredVoucher[] }) {
  const { api, keys } = useApp();
  const [selected, setSelected] = useState<string | null>(null);
  const [country, setCountry] = useState<string | null>(null);
  const [acceptSoon, setAcceptSoon] = useState(false);
  // No account is involved in activating, so whoever activates accepts the terms here.
  const [agreed, setAgreed] = useState(false);
  const [state, setState] = useState<ActivateState>({ kind: "idle" });

  const voucher = vouchers.find((v) => v.id === selected) ?? vouchers[0];
  const countries = keys.data ? byName(keys.data.countries) : [];
  const soon = Date.now() - voucher.obtained_at < SOON_MS;
  const live = keys.data ? redeemable(keys.data, voucher.kid) : null;
  const termsVersion = keys.data?.terms_version ?? null;
  const canActivate = !!country && countries.includes(country) && live === true && (!soon || acceptSoon) && agreed &&
    termsVersion !== null;

  async function activate(v: StoredVoucher, cc: string, termsVersion: number) {
    // An earlier attempt whose answer never arrived may have used the voucher;
    // a retry presents the same device key, so it is told apart by 409.
    const retrying = !!v.attempt;
    try {
      setState({ kind: "busy", step: "Creating your private keys" });
      if (!retrying && !(await supportsX25519())) {
        throw new FriendlyError(
          "Your browser can't create the secure keys we need. Please update it, or use a recent Chrome, Edge, Firefox or Safari.",
        );
      }
      const pair = v.attempt
        ? { privateKey: v.attempt.private_key, publicKey: v.attempt.public_key }
        : await generateKeyPair();
      // Saved before anything is sent: the private key must survive whatever happens next.
      wallet.update((x) => ({
        ...x,
        vouchers: x.vouchers.map((y) =>
          y.id === v.id
            ? {
              ...y,
              attempt: {
                country: cc,
                transport: "wireguard",
                private_key: pair.privateKey,
                public_key: pair.publicKey,
                started_at: Date.now(),
              },
            }
            : y
        ),
      }));
      setState({ kind: "busy", step: "Activating your voucher" });
      const { claim, exit } = await api.redeem(redeemRequest(v, cc, pair.publicKey, termsVersion));
      wallet.update((x) => ({
        ...x,
        vouchers: x.vouchers.filter((y) => y.id !== v.id),
        exits: [
          ...x.exits,
          {
            id: newId(),
            claim,
            country: exit.country_code,
            transport: exit.transport,
            private_key: pair.privateKey,
            public_key: pair.publicKey,
            valid_until: exit.valid_until,
            redeemed_at: Date.now(),
            status: exit.status,
            filter: DEFAULT_FILTER,
          },
        ],
      }));
      setState({ kind: "idle" });
      setSelected(null);
      setAcceptSoon(false);
      setAgreed(false);
      setCountry(null);
    } catch (e) {
      setState(explainActivateError(e, v, cc, retrying));
      const spent = e instanceof ApiError && e.code === "voucher_spent";
      // Any other 4xx to a first attempt was refused before the voucher was used.
      const untouched = !retrying && e instanceof ApiError && e.status >= 400 && e.status < 500 && !spent;
      if (spent || untouched) {
        wallet.update((x) => ({
          ...x,
          vouchers: x.vouchers.map((y) => {
            if (y.id !== v.id) return y;
            if (spent) return { ...y, spent_without_claim: true };
            const { attempt: _dropped, ...rest } = y;
            return rest;
          }),
        }));
      }
      if (e instanceof ApiError && (e.code === "country_unavailable" || e.code === "sold_out")) keys.refresh();
    }
  }

  return (
    <Card title="Activate a voucher" description="No account needed for this step: we only see the voucher, never who bought it.">
      {vouchers.length > 1 && (
        <div className="choice-list" role="radiogroup" aria-label="Voucher">
          {vouchers.map((v) => (
            <button
              key={v.id}
              type="button"
              role="radio"
              aria-checked={voucher.id === v.id}
              className="choice"
              onClick={() => {
                setSelected(v.id);
                setAcceptSoon(false);
              }}
            >
              <strong>{productName(v.product, v.days)}</strong>
              <small>
                Bought {ago(v.obtained_at)} · Activate by {day(v.redeem_until)}
              </small>
            </button>
          ))}
        </div>
      )}
      {vouchers.length === 1 && (
        <p className="muted">
          {productName(voucher.product, voucher.days)} · bought {ago(voucher.obtained_at)} · activate by{" "}
          {day(voucher.redeem_until)}
        </p>
      )}

      <div className="country-grid" role="radiogroup" aria-label="Country">
        {countries.map((cc) => (
          <button
            key={cc}
            type="button"
            role="radio"
            aria-checked={country === cc}
            className="country-tile"
            onClick={() => setCountry(cc)}
          >
            <Flag code={cc} />
            <span>{countryName(cc)}</span>
          </button>
        ))}
      </div>
      {keys.data && countries.length === 0 && (
        <Notice tone="warning">
          Every dedicated IP is taken right now. Your voucher stays valid until its activate-by date, so please check
          back soon.
        </Notice>
      )}

      {keys.data && live !== true && (
        <Notice tone="danger">
          {live === false
            ? `This voucher has expired. It could be activated until ${day(voucher.redeem_until)}.`
            : "This voucher can no longer be activated."}
        </Notice>
      )}
      {soon && (
        <Notice tone="warning" title="For more privacy, wait a little">
          <p>
            You got this voucher {ago(voucher.obtained_at)}. Activating it right away on the same network could link it
            back to your purchase. Waiting a few hours, or switching networks (say, from Wi-Fi to mobile data), keeps the
            two apart.
          </p>
          <label className="check">
            <input type="checkbox" checked={acceptSoon} onChange={(e) => setAcceptSoon(e.target.checked)} />
            Activate now anyway
          </label>
        </Notice>
      )}
      <TermsCheckbox checked={agreed} onChange={setAgreed} />
      <div className="actions">
        <button
          type="button"
          className="btn btn-primary"
          disabled={!canActivate || state.kind === "busy"}
          onClick={() => country && termsVersion !== null && void activate(voucher, country, termsVersion)}
        >
          {voucher.attempt ? "Try again" : country ? `Activate in ${countryName(country)}` : "Choose a country"}
        </button>
      </div>
      {state.kind === "busy" && <Spinner label={`${state.step}…`} />}
      {state.kind === "error" && (
        <Notice tone="danger" title={state.title}>
          {state.detail}
        </Notice>
      )}
    </Card>
  );
}

function explainActivateError(e: unknown, v: StoredVoucher, cc: string, retrying: boolean): ActivateState {
  const fail = (title: string, detail: string): ActivateState => ({ kind: "error", title, detail });
  if (e instanceof ApiError) {
    switch (e.code) {
      case "network_error":
        return fail("We couldn't reach our servers", "Your voucher may or may not have been activated. Please try again: it's safe to retry.");
      case "voucher_spent":
        return retrying
          ? fail(
            "Your voucher was used, but setup didn't finish",
            "The confirmation never reached this device, so we can't set up your dedicated IP from here. We're sorry: please contact us.",
          )
          : fail("This voucher has already been used", "It may have been activated on another device, for example one where you restored a backup.");
      case "country_unavailable":
        return fail(`${countryName(cc)} isn't available right now`, "Your voucher hasn't been used. Please choose another country.");
      case "sold_out":
        return fail("Every dedicated IP is taken right now", "Your voucher hasn't been used. It stays valid until its activate-by date, so please try again soon.");
      case "key_expired":
        return fail("This voucher has expired", `It could be activated until ${day(v.redeem_until)}.`);
      case "unknown_key":
        return fail("This voucher is no longer valid", "Please contact us.");
      case "invalid_voucher":
        return fail("This voucher isn't valid", "It may have been damaged. Please contact us.");
      case "credential_not_allowed":
        return fail("Something went wrong on our side", "Please try again later.");
      case "terms_changed":
        return fail("Our terms have just changed", "Your voucher hasn't been used. Please reload the page, read the new terms and try again.");
    }
  }
  return fail("We couldn't activate your voucher", describeError(e));
}

const EXIT_LABELS: Record<ExitStatus, { text: string; tone: string }> = {
  pending: { text: "Starting soon", tone: "warning" },
  provisioning: { text: "Setting up", tone: "info" },
  ready: { text: "Ready", tone: "success" },
  failed: { text: "Needs attention", tone: "danger" },
  expired: { text: "Ended", tone: "neutral" },
  suspended: { text: "Shut down", tone: "danger" },
};

type Check = { status: ExitStatus } | { error: string; final: boolean };

/** Polls /status while the server is on its way (and once per visit otherwise), backing off as it waits. */
function useExitStatus(api: Api, claim: string) {
  const [checking, setChecking] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const check = useCallback(async (): Promise<Check> => {
    setChecking(true);
    try {
      const view = await api.status(claim);
      wallet.update((w) => ({ ...w, exits: w.exits.map((e) => (e.claim === claim ? applyStatus(e, view) : e)) }));
      setError(null);
      return { status: view.status };
    } catch (e) {
      const unknown = e instanceof ApiError && e.code === "not_found";
      const message = unknown
        ? "We can't find this dedicated IP anymore. It may have ended."
        : e instanceof ApiError && e.code === "network_error"
        ? "We can't reach our servers right now. We'll keep trying."
        : describeError(e);
      setError(message);
      return { error: message, final: unknown };
    } finally {
      setChecking(false);
    }
  }, [api, claim]);

  useEffect(() => {
    let stopped = false;
    let running = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let delay = 10_000;
    async function tick() {
      clearTimeout(timer);
      if (stopped || running || document.visibilityState !== "visible") return;
      running = true;
      const result = await check();
      running = false;
      if (stopped) return;
      if ("status" in result) {
        if (result.status === "ready" || result.status === "failed" || result.status === "expired" || result.status === "suspended") return;
        delay = Math.min(Math.round(delay * 1.25), 60_000);
      } else {
        if (result.final) return;
        delay = Math.min(delay * 2, 120_000);
      }
      timer = setTimeout(tick, delay * (0.8 + Math.random() * 0.4));
    }
    void tick();
    const onVisible = () => void tick();
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      stopped = true;
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [check]);

  return { checking, error, check };
}

function ExitCard({ exit, n }: { exit: StoredExit; n: number }) {
  const { api } = useApp();
  const { checking, error, check } = useExitStatus(api, exit.claim);
  const [setup, setSetup] = useState<"none" | "qr" | "guide">("none");
  // A Dedicated IP can go on any device: its steps are for the one chosen for
  // it, kept with it (and in backups), or until then the device this browser is on.
  const [guessed] = useState(() => guessPlatform(navigator.userAgent, navigator.maxTouchPoints));
  const platform = exit.platform ?? guessed;
  // Where the setup connects: through a shared server unless the customer chose direct.
  const route = exit.status === "ready" && exit.wireguard ? exitRoute(exit.wireguard.endpoint, exit.relay, exit.way_in) : null;
  const config = route && exit.wireguard
    ? renderConfig(exit.private_key, { ...exit.wireguard, endpoint: route.endpoint }, exit.filter)
    : null;
  // The device took a setup with another way in (chosen here, or its shared server went away).
  const moved = !!route && !!exit.delivered && !!exit.delivered_endpoint && exit.delivered_endpoint !== route.endpoint;
  const fileName = configFileName(exit.country, n);
  const rebuilt = exit.status === "provisioning" && !!exit.wireguard;
  const label = EXIT_LABELS[exit.status];
  const renewable = exit.status === "pending" || exit.status === "provisioning" || exit.status === "ready";

  const change = (f: (e: StoredExit) => StoredExit) =>
    wallet.update((w) => ({ ...w, exits: w.exits.map((e) => (e.id === exit.id ? f(e) : e)) }));
  // The first time a setup is shown or downloaded, it counts as the device's.
  const delivered = () => {
    if (!exit.delivered) change((e) => ({ ...e, delivered: true, ...(route && { delivered_endpoint: route.endpoint }) }));
  };
  // Only the customer knows when the device has its new setup, so the
  // reminder stays until they say so: opening or downloading isn't enough.
  const setUpAgain = () =>
    change(({ config_changed: _c, filter_changed: _f, ...e }) => ({
      ...e,
      delivered: true,
      ...(route && { delivered_endpoint: route.endpoint }),
    }));
  const chooseWayIn = (choice: string | undefined) =>
    change(({ way_in: _old, ...e }) => ({ ...e, ...(choice && { way_in: choice }) }));
  const choosePlatform = (p: Platform) => change((e) => ({ ...e, platform: p }));
  const setFilter = (filter: DnsFilter | null) =>
    (exit.filter ?? null) !== filter && change(({ filter: _old, ...e }) => ({
      ...e,
      ...(filter && { filter }),
      ...(e.delivered && { filter_changed: true }),
    }));

  const remove = () => {
    if (
      window.confirm(
        `Remove your ${countryName(exit.country)} dedicated IP from this device? You won't be able to connect to it again unless you have a backup.`,
      )
    ) {
      wallet.update((w) => ({ ...w, exits: w.exits.filter((e) => e.id !== exit.id) }));
    }
  };

  return (
    <article className="device">
      <div className="device-head">
        <span className="device-icon device-icon-brand">
          <Icon name="star" size={22} />
        </span>
        <div className="device-titles">
          <h3 className="device-name">
            <Place country={exit.country} />
          </h3>
          <p className="device-sub">
            {config && exit.wireguard ? <>IP address <code>{exit.wireguard.endpoint.split(":")[0]}</code></> : "Dedicated IP"}
            {exit.status === "suspended" ? " · shut down" : <>{" · "}active until {day(exit.valid_until)}</>}
          </p>
        </div>
        <Badge tone={label.tone} dot={exit.status === "ready"}>
          {label.text}
        </Badge>
      </div>

      {exit.status === "pending" && (
        <Notice tone="info" title="Your server will be set up soon">
          For your privacy, setup starts at a random time within about 15 minutes, then takes a few minutes more. You can
          close this page: we'll check again when you come back.
        </Notice>
      )}
      {exit.status === "provisioning" && (
        <Notice tone="info" title={rebuilt ? "Your server is restarting" : "Setting up your server"}>
          {rebuilt
            ? "Your server keeps its keys in memory only, so a restart gives it new ones. Once it's ready, set it up in WireGuard again."
            : "Your server is starting up and creating its keys. This usually takes a few minutes."}
        </Notice>
      )}
      {exit.status === "failed" && (
        <Notice tone="danger" title="We couldn't set up your server">
          Something went wrong on our side. Please contact us, and keep this device (or a backup): it holds your access.
        </Notice>
      )}
      {exit.status === "expired" && (
        <Notice tone="warning" title="This dedicated IP has ended">
          Its time is up and its server has been removed. You can remove it from this list.
        </Notice>
      )}
      {exit.status === "suspended" && (
        <Notice tone="danger" title="We shut this dedicated IP down">
          We received an abuse report about its address and found it broke our acceptable use policy, so its server
          has been removed. If you think this is a mistake, contact us.
        </Notice>
      )}
      {config && (exit.config_changed || exit.filter_changed || moved) && (
        <Notice tone="warning" title={exit.config_changed ? "New settings available" : "Set it up again"}>
          <p>
            {exit.config_changed
              ? "Your server restarted with new keys. Set it up in WireGuard again to keep connecting."
              : moved
              ? route?.via
                ? `Scan the new QR code or import the new file, and it comes in through ${wayInPlace(route.via)}.`
                : exit.way_in === DIRECT
                ? "Scan the new QR code or import the new file, and it connects directly."
                : "The shared server your setup used isn't available, so it connects directly for now. Scan the new QR code or import the new file to keep connecting."
              : exit.filter
              ? `Scan the new QR code or import the new file, and it switches to ${filterName(exit.filter)}.`
              : "Scan the new QR code or import the new file, and blocking stops."}
          </p>
          <button type="button" className="btn btn-secondary btn-sm" onClick={setUpAgain}>
            I've set it up again
          </button>
        </Notice>
      )}

      {config && (
        <p className="device-meta">
          <Icon name="lock" size={16} />
          <button
            type="button"
            className="link-btn"
            aria-expanded={setup === "guide"}
            onClick={() => setSetup(setup === "guide" ? "none" : "guide")}
          >
            {GUIDE_TITLE}
          </button>
        </p>
      )}

      {config && (
        <Blocking
          filter={exit.filter}
          pending={!!exit.filter_changed}
          label={`Blocking on your ${countryName(exit.country)} dedicated IP`}
          onChange={setFilter}
        />
      )}

      {config && route && (
        <WayInChoice
          relay={exit.relay}
          choice={exit.way_in}
          via={route.via}
          pending={moved && !exit.config_changed}
          label={`Way in to your ${countryName(exit.country)} dedicated IP`}
          onChange={chooseWayIn}
        />
      )}

      {config && (
        <div className="device-actions">
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            aria-expanded={setup === "qr"}
            onClick={() => {
              setSetup(setup === "qr" ? "none" : "qr");
              delivered();
            }}
          >
            <Icon name="qr" size={16} /> {setup === "qr" ? "Hide QR code" : "QR code"}
          </button>
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={() => {
              download(fileName, config);
              delivered();
            }}
          >
            <Icon name="download" size={16} /> Download
          </button>
        </div>
      )}
      {setup === "qr" && config && (
        <div className="setup">
          <div className="setup-visual">
            <QrCode text={config} label={`QR code with the WireGuard settings for ${countryName(exit.country)}`} />
            <p className="setup-caption">Contains your private key: don't share it or take a screenshot.</p>
          </div>
          <ol className="setup-steps">
            <li>Open the WireGuard app and tap +.</li>
            <li>Choose “Create from QR code” or “Scan from QR code”.</li>
            <li>Scan this code and switch the tunnel on.</li>
          </ol>
        </div>
      )}

      {setup === "guide" && config && <DeviceGuide platform={platform} connection="wireguard" onPlatform={choosePlatform} />}

      {renewable && <RenewPanel exit={exit} />}

      {error && <Notice tone="warning">{error}</Notice>}
      <div className="device-foot">
        <span className="muted small">
          {checking ? <Spinner label="Checking for updates" /> : exit.checked_at ? `Updated ${ago(exit.checked_at)}` : ""}
        </span>
        <span className="device-foot-actions">
          <button type="button" className="btn btn-ghost btn-sm" disabled={checking} onClick={() => void check()}>
            <Icon name="refresh" size={16} /> Refresh
          </button>
          <button type="button" className="btn btn-ghost btn-sm btn-danger-text" onClick={remove}>
            <Icon name="trash" size={16} /> Remove
          </button>
        </span>
      </div>
    </article>
  );
}

// A server cuts its tenant off at midnight UTC after valid_until and learns of
// a renewal in the hours before, so renewals close an hour before the end.
const RENEW_CLOSES_MS = 60 * 60 * 1000;
const endsAt = (validUntil: string) => Date.parse(`${validUntil}T00:00:00Z`) + 86_400_000;

type RenewState =
  | { kind: "idle" }
  | { kind: "busy" }
  | { kind: "done"; until: string }
  | { kind: "error"; title: string; detail: string };

/** Another voucher on this exit: the same server and address, for the voucher's days more. */
function RenewPanel({ exit }: { exit: StoredExit }) {
  const { api, keys } = useApp();
  const w = useWallet();
  const vouchers = w.vouchers.filter((v) => isDedicatedIpVoucher(v) && !v.spent_without_claim && !v.attempt);
  const [open, setOpen] = useState(false);
  const [selected, setSelected] = useState<string | null>(null);
  const [acceptSoon, setAcceptSoon] = useState(false);
  // No account is involved in renewing either, so whoever renews accepts the terms here.
  const [agreed, setAgreed] = useState(false);
  const [state, setState] = useState<RenewState>({ kind: "idle" });

  const closesAt = endsAt(exit.valid_until) - RENEW_CLOSES_MS;
  const closed = Date.now() >= closesAt;
  const voucher = vouchers.find((v) => v.id === selected) ?? vouchers[0] ?? null;
  const live = voucher && keys.data ? redeemable(keys.data, voucher.kid) : null;
  const soon = !!voucher && Date.now() - voucher.obtained_at < SOON_MS;
  const termsVersion = keys.data?.terms_version ?? null;
  const canRenew = !!voucher && live === true && (!soon || acceptSoon) && agreed && termsVersion !== null && !closed;

  function renewed(v: StoredVoucher, view: ExitView) {
    wallet.update((x) => ({
      ...x,
      vouchers: x.vouchers.filter((y) => y.id !== v.id),
      exits: x.exits.map((e) => (e.id === exit.id ? applyStatus(e, view) : e)),
    }));
    setState({ kind: "done", until: view.valid_until });
    setOpen(false);
    setSelected(null);
    setAcceptSoon(false);
    setAgreed(false);
  }

  async function renew(v: StoredVoucher, version: number) {
    const before = exit.valid_until;
    setState({ kind: "busy" });
    try {
      renewed(v, await api.renew(renewRequest(v, exit.claim, version)));
    } catch (e) {
      if (e instanceof ApiError && e.code === "voucher_spent") {
        // An earlier try whose answer was lost may have renewed it: if the term moved on, it did.
        const view = await api.status(exit.claim).catch(() => null);
        if (view && view.valid_until > before) return renewed(v, view);
        wallet.update((x) => ({
          ...x,
          vouchers: x.vouchers.map((y) => (y.id === v.id ? { ...y, spent_without_claim: true } : y)),
        }));
      }
      setState(explainRenewError(e));
    }
  }

  return (
    <div className="renew">
      <div className="renew-head">
        <p className="renew-text">
          {closed
            ? "Renewals have closed: they end an hour before a dedicated IP does."
            : `Renew before ${dateTime(closesAt)} to keep this address.`}
        </p>
        {!closed && (
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            aria-expanded={open}
            onClick={() => {
              setOpen(!open);
              if (state.kind !== "busy") setState({ kind: "idle" });
            }}
          >
            <Icon name="refresh" size={16} /> {open ? "Cancel" : "Renew"}
          </button>
        )}
      </div>
      {state.kind === "done" && (
        <Notice tone="success" title="Renewed">
          It now runs until {day(state.until)}, on the same address. There's nothing to change in WireGuard.
        </Notice>
      )}
      {open && !closed && (
        <div className="renew-form">
          {!voucher ? (
            <Notice tone="info" title="You need a voucher to renew">
              Get one below with a Dedicated IP credit, then come back here.
            </Notice>
          ) : (
            <>
              {vouchers.length > 1 && (
                <div className="choice-list" role="radiogroup" aria-label="Voucher to use">
                  {vouchers.map((v) => (
                    <button
                      key={v.id}
                      type="button"
                      role="radio"
                      aria-checked={voucher.id === v.id}
                      className="choice"
                      onClick={() => {
                        setSelected(v.id);
                        setAcceptSoon(false);
                      }}
                    >
                      <strong>{productName(v.product, v.days)}</strong>
                      <small>Bought {ago(v.obtained_at)}</small>
                    </button>
                  ))}
                </div>
              )}
              {vouchers.length === 1 && (
                <p className="muted">
                  Uses your {productName(voucher.product, voucher.days)} voucher, bought {ago(voucher.obtained_at)}.
                </p>
              )}
              {keys.data && live !== true && (
                <Notice tone="danger">
                  {live === false
                    ? `This voucher has expired. It could be used until ${day(voucher.redeem_until)}.`
                    : "This voucher can no longer be used."}
                </Notice>
              )}
              {soon && (
                <Notice tone="warning" title="For more privacy, wait a little">
                  <p>
                    You got this voucher {ago(voucher.obtained_at)}. Renewing right away on the same network could link
                    this dedicated IP back to your purchase. Waiting a few hours, or switching networks (say, from Wi-Fi to
                    mobile data), keeps the two apart.
                  </p>
                  <label className="check">
                    <input type="checkbox" checked={acceptSoon} onChange={(e) => setAcceptSoon(e.target.checked)} />
                    Renew now anyway
                  </label>
                </Notice>
              )}
              <TermsCheckbox checked={agreed} onChange={setAgreed} />
              <div className="actions">
                <button
                  type="button"
                  className="btn btn-primary"
                  disabled={!canRenew || state.kind === "busy"}
                  onClick={() => termsVersion !== null && void renew(voucher, termsVersion)}
                >
                  Add {voucher.days} days
                </button>
              </div>
            </>
          )}
          {state.kind === "busy" && <Spinner label="Renewing…" />}
          {state.kind === "error" && (
            <Notice tone="danger" title={state.title}>
              {state.detail}
            </Notice>
          )}
        </div>
      )}
    </div>
  );
}

function explainRenewError(e: unknown): RenewState {
  const fail = (title: string, detail: string): RenewState => ({ kind: "error", title, detail });
  const unused = "Your voucher hasn't been used: you can activate a new dedicated IP with it.";
  if (e instanceof ApiError) {
    switch (e.code) {
      case "network_error":
        return fail("We couldn't reach our servers", "Your dedicated IP may or may not have been renewed. Please try again: it's safe to retry.");
      case "voucher_spent":
        return fail("This voucher has already been used", "It may have been used on another device, for example one where you restored a backup.");
      case "renewal_closed":
        return fail("It's too late to renew this one", `Renewals close an hour before a dedicated IP ends. ${unused}`);
      case "gone":
        return fail("This dedicated IP has ended", `It can't be renewed anymore. ${unused}`);
      case "not_found":
        return fail("We can't find this dedicated IP anymore", `It may have ended. ${unused}`);
      case "term_too_long":
        return fail("This dedicated IP is paid far ahead already", "It can be paid for at most ten years ahead. Your voucher hasn't been used.");
      case "key_expired":
        return fail("This voucher has expired", "It can no longer be used.");
      case "unknown_key":
        return fail("This voucher is no longer valid", "Please contact us.");
      case "invalid_voucher":
        return fail("This voucher isn't valid", "It may have been damaged. Please contact us.");
      case "credential_not_allowed":
        return fail("Something went wrong on our side", "Please try again later.");
      case "terms_changed":
        return fail("Our terms have just changed", "Your voucher hasn't been used. Please reload the page, read the new terms and try again.");
    }
  }
  return fail("We couldn't renew your dedicated IP", describeError(e));
}
