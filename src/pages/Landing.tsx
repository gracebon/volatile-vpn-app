import { Icon, type IconName } from "../components/Icon";
import { Logo } from "../components/Logo";
import { OPEN_CHAT } from "../components/SupportChat";
import { ThemeToggle } from "../components/ThemeToggle";
import { byName, countryName, flag } from "../lib/format";
import { loadCart, saveCart } from "../lib/cart";
import { GUIDE_FEATURE } from "../lib/deviceGuides";
import { faqItems, TOP_QUESTIONS } from "../lib/help";
import { FaqAnswer } from "./Faq";
import { addingAddon, addonPeriod, type Catalog, defaultPlan, forTerm, money, perMonth, savingPercent } from "../lib/pricing";
import { useApp } from "../services";
import { SiteFooter } from "./Legal";

const FEATURES: { icon: IconName; title: string; text: string }[] = [
  {
    icon: "cpu",
    title: "RAM-only servers",
    text: "Our servers keep everything in memory. Nothing about your connection is written to disk, and a restart wipes it all.",
  },
  {
    icon: "key",
    title: "Your keys stay with you",
    text: "Connection keys are created on your own device. We never see them, so we can't hand them over.",
  },
  {
    icon: "eyeOff",
    title: "No activity logs",
    text: "We don't record which sites you visit, when you connect or where you connect from.",
  },
  {
    icon: "shield",
    title: "Shield",
    text: "Stops ads, trackers and malware before they load, in your apps as well as your browser. You choose it for each device.",
  },
  {
    icon: "shieldCheck",
    title: "Family filter",
    text: "Everything Shield blocks, plus adult and gambling sites, on the devices you choose.",
  },
  {
    icon: "zap",
    title: "WireGuard",
    text: "A modern, lightweight protocol that connects quickly and is easy on your battery.",
  },
  {
    icon: "server",
    title: "Double VPN",
    text: "Send your traffic through two of our servers in different countries. The first sees your address but not the sites you visit; the second sees the sites but not your address.",
  },
  {
    icon: "wifi",
    title: "Blocked-network mode",
    text: "When a network blocks VPNs, connect over the port secure websites use: OpenVPN over TCP 443, still quantum-resistant.",
  },
  { icon: "lock", ...GUIDE_FEATURE },
  {
    icon: "globe",
    title: "Choose your location",
    text: "Pick a country, or let us pick the least busy server for you. You can change it at any time.",
  },
  {
    icon: "refresh",
    title: "Refunds for unused days",
    text: "Changed your mind? Within 14 days of paying, we refund the days you haven't used.",
  },
];

// Why we built it: what other VPNs don't offer together (research, 31 Dec 2026).
const WHY: { icon: IconName; title: string; text: string }[] = [
  {
    icon: "lock",
    title: "A Dedicated IP we can't link to you",
    text: "You activate it with a voucher our server signs without ever seeing it. So we can't say which address is yours, even if we're asked to. And it's a whole server, not a corner of a shared one.",
  },
  {
    icon: "card",
    title: "Pay the way you already pay",
    text: "A bank transfer in your local currency where we support it, or USDT from anywhere. No international card needed.",
  },
  {
    icon: "receipt",
    title: "The same price every time",
    text: "Our prices are regular prices, not a first-term discount that jumps later. Buying again costs what it did the first time.",
  },
  {
    icon: "shieldCheck",
    title: "Quantum-resistant everywhere",
    text: "On by default for every connection: WireGuard, blocked-network mode and the links between our own servers.",
  },
];

const STEPS = [
  { title: "Create your account", text: "Use an email, or just an account key: no email needed. Your plan unlocks the whole network." },
  { title: "Add your devices", text: "Choose a location and get a ready-made setup for your phone or computer." },
  { title: "Connect", text: "Open the free WireGuard app, or OpenVPN Connect in blocked-network mode, import your setup and switch it on." },
];


export function Landing() {
  const { session, keys, prices } = useApp();
  const catalog = prices.data;
  const devices = catalog ? Math.max(...catalog.plans.map((p) => p.maxDevices ?? 0)) : null;
  const signedIn = !!session;
  // No account needed to start: the plan comes first, the account at checkout.
  const start = signedIn ? "#/app" : "#/app/checkout";
  const dedicatedCountries = keys.data ? byName(keys.data.countries) : [];

  return (
    <div className="site">
      <header className="site-header">
        <div className="container site-header-inner">
          <a href="#/" className="site-logo" aria-label="Volatile VPN home">
            <Logo height={46} />
          </a>
          <nav className="site-nav" aria-label="Sections">
            <a href="#why">Why us</a>
            <a href="#how">How it works</a>
            <a href="#dedicated-ip">Dedicated IP</a>
            <a href="#pricing">Pricing</a>
            <a href="#faq">FAQ</a>
          </nav>
          <div className="site-actions">
            <ThemeToggle />
            {signedIn ? (
              <a className="btn btn-primary btn-sm" href="#/app">
                Dashboard
              </a>
            ) : (
              <>
                <a className="btn btn-ghost btn-sm" href="#/signin">
                  Sign in
                </a>
                <a className="btn btn-primary btn-sm hide-xs" href="#/app/checkout">
                  Get started
                </a>
              </>
            )}
          </div>
        </div>
      </header>

      <main>
        <section className="hero">
          <div className="container hero-grid">
            <div className="hero-copy">
              <h1 className="display">Privacy you can prove, open to everyone</h1>
              <p className="lead">
                We built Volatile VPN so we can't see what you do. Your keys are made on your own device, our servers keep
                nothing, and a Dedicated IP is one we can't link to you. Every connection is quantum-resistant, and you pay
                the way you already pay: in your local currency where we support it, or in USDT from anywhere.
              </p>
              <div className="hero-actions">
                <a className="btn btn-primary btn-lg" href={start}>
                  {signedIn ? "Open your dashboard" : "Get started"}
                </a>
                <a className="btn btn-secondary btn-lg" href="#how">
                  How it works
                </a>
              </div>
              <ul className="hero-points">
                <li>
                  <Icon name="check" size={16} /> {devices ? `Up to ${devices} devices` : "Phones and computers"}
                </li>
                <li>
                  <Icon name="check" size={16} /> Pay in local currency or USDT
                </li>
                <li>
                  <Icon name="check" size={16} /> The same price every time
                </li>
              </ul>
            </div>
            <HeroVisual />
          </div>
        </section>

        <section className="section" id="why">
          <div className="container">
            <div className="section-head">
              <h2 className="section-title">Why we built Volatile VPN</h2>
              <p className="section-lead">
                Privacy shouldn't ask for your trust, and it shouldn't depend on the card in your wallet. So we built a VPN
                that can't see you, and that you can pay for from anywhere. Don't take our word for it:{" "}
                <a href="#/check">check it yourself</a>.
              </p>
            </div>
            <div className="why-grid">
              {WHY.map((w) => (
                <article key={w.title} className="why-card">
                  <span className="why-icon">
                    <Icon name={w.icon} size={24} />
                  </span>
                  <div>
                    <h3 className="why-title">{w.title}</h3>
                    <p className="why-text">{w.text}</p>
                  </div>
                </article>
              ))}
            </div>
            <h3 className="basics-title" id="features">
              And the basics, done properly
            </h3>
            <div className="feature-grid">
              {FEATURES.map((f) => (
                <article key={f.title} className="feature">
                  <span className="feature-icon">
                    <Icon name={f.icon} size={22} />
                  </span>
                  <h3 className="feature-title">{f.title}</h3>
                  <p className="feature-text">{f.text}</p>
                </article>
              ))}
            </div>
          </div>
        </section>

        <section className="section section-tint" id="how">
          <div className="container">
            <div className="section-head">
              <h2 className="section-title">Getting started</h2>
            </div>
            <ol className="steps">
              {STEPS.map((s, i) => (
                <li key={s.title} className="step">
                  <span className="step-number">{i + 1}</span>
                  <h3 className="step-title">{s.title}</h3>
                  <p className="step-text">{s.text}</p>
                </li>
              ))}
            </ol>
          </div>
        </section>

        <section className="section" id="dedicated-ip">
          <div className="container split">
            <div className="split-copy">
              <span className="badge badge-brand">Optional add-on</span>
              <h2 className="section-title">Add a dedicated IP if you need one</h2>
              <p className="section-lead">
                A dedicated IP gives you your own server with an address nobody else uses. It helps with banking apps,
                work tools and websites that block shared VPN addresses. Your plan works fine without it.
              </p>
              <ul className="check-list">
                <li>
                  <Icon name="check" size={18} /> Your own server and IP address, for 30 days at a time
                </li>
                <li>
                  <Icon name="check" size={18} /> Bought with your account and activated anonymously, so we can't
                  connect the two, even if we're asked to
                </li>
                <li>
                  <Icon name="check" size={18} /> Works with the same WireGuard apps as your plan
                </li>
              </ul>
              {dedicatedCountries.length > 0 && (
                <div className="chip-row" aria-label="Dedicated IP locations">
                  {dedicatedCountries.map((cc) => (
                    <span key={cc} className="chip">
                      <span aria-hidden="true">{flag(cc)}</span> {countryName(cc)}
                    </span>
                  ))}
                </div>
              )}
              <a className="btn btn-secondary" href="#/app/dedicated-ip">
                About Dedicated IP
              </a>
            </div>
            <div className="split-visual" aria-hidden="true">
              <div className="ip-card">
                <div className="ip-card-head">
                  <span className="ip-card-icon">
                    <Icon name="star" size={18} />
                  </span>
                  <span>Dedicated IP</span>
                  <span className="badge badge-success">Ready</span>
                </div>
                <p className="ip-card-place">🇬🇧 London, United Kingdom</p>
                <p className="ip-card-ip">203.0.113.24</p>
                <p className="ip-card-note">Only you use this address</p>
              </div>
            </div>
          </div>
        </section>

        <section className="section section-tint" id="pricing">
          <div className="container pricing">
            <div className="section-head">
              <h2 className="section-title">Simple pricing</h2>
              <p className="section-lead">
                One plan with every feature. Pay for a month, or for longer and save. Every plan is paid once and never
                renews on its own, and these are our regular prices, not a first-year discount.
              </p>
            </div>
            {catalog ? (
              <>
                <div className="pricing-layout">
                  <div className="pricing-plans">
                    <div className="plans" data-count={Math.min(catalog.plans.length, 4)}>
                      {catalog.plans.map((p) => {
                        const saving = savingPercent(catalog, p);
                        const featured = p.id === defaultPlan(catalog).id;
                        return (
                          <article key={p.id} className={featured ? "plan plan-featured" : "plan"}>
                            <div className="plan-body">
                              <div className="plan-head">
                                <h3 className="plan-name">{p.name}</h3>
                                {saving > 0 && <span className="badge badge-success">Save {saving}%</span>}
                              </div>
                              <div className="plan-cost">
                                <p className="plan-price">
                                  {money(perMonth(p), catalog.currency)} <span>per month</span>
                                </p>
                                <p className="plan-paid">
                                  {money(p.amount, catalog.currency)} paid once {forTerm(p.months)}
                                </p>
                              </div>
                              <ul className="check-list">
                                <li>
                                  <Icon name="check" size={18} /> Up to {p.maxDevices} devices
                                </li>
                                {p.features.map((f) => (
                                  <li key={f}>
                                    <Icon name="check" size={18} /> {f}
                                  </li>
                                ))}
                                <li>
                                  <Icon name="check" size={18} /> Unused days refundable for 14 days
                                </li>
                              </ul>
                              <a
                                className={featured ? "btn btn-primary btn-block" : "btn btn-secondary btn-block"}
                                href={signedIn ? "#/app/checkout" : start}
                                onClick={() => saveCart({ plan: p.id, addons: [] })}
                              >
                                Choose {p.name}
                              </a>
                            </div>
                          </article>
                        );
                      })}
                    </div>
                    <section className="included" aria-labelledby="included-title">
                      <h3 className="included-title" id="included-title">
                        Included in every plan
                      </h3>
                      <IncludedList catalog={catalog} />
                    </section>
                  </div>
                  <AddOns catalog={catalog} />
                </div>
                <ul className="plan-promises">
                  <li>
                    <Icon name="shieldCheck" size={18} /> Unused days refundable for 14 days
                  </li>
                  <li>
                    <Icon name="check" size={18} /> No teaser prices
                  </li>
                  <li>
                    <Icon name="check" size={18} /> Prices in US dollars, VAT included
                  </li>
                  <li>
                    <Icon name="check" size={18} /> Pay in local currency or USDT
                  </li>
                </ul>
              </>
            ) : (
              <p className="plans-status muted">
                {prices.loading ? "Loading prices…" : "We couldn't load our prices. Please refresh the page."}
              </p>
            )}
          </div>
        </section>

        <section className="section" id="faq">
          <div className="container narrow">
            <div className="section-head">
              <h2 className="section-title">Frequently asked questions</h2>
            </div>
            <div className="faq">
              {faqItems(devices)
                .filter((item) => TOP_QUESTIONS.includes(item.id))
                .map((item) => (
                <details key={item.id} className="faq-item">
                  <summary>
                    {item.q}
                    <Icon name="chevronDown" size={18} className="faq-chevron" />
                  </summary>
                  <FaqAnswer text={item.a} />
                </details>
              ))}
            </div>
            <p className="faq-more">
              <a href="#/faq">See all questions</a>, including what each device option means.
            </p>
            <p className="faq-more">
              Still have a question?{" "}
              <button type="button" className="link-button" onClick={() => window.dispatchEvent(new Event(OPEN_CHAT))}>
                Chat with us
              </button>
            </p>
          </div>
        </section>

        <section className="section">
          <div className="container">
            <div className="cta-band">
              <h2 className="cta-title">Set up your first device</h2>
              <p className="cta-text">It takes about two minutes.</p>
              <a className="btn btn-light btn-lg" href={start}>
                {signedIn ? "Open your dashboard" : "Get started"}
              </a>
            </div>
          </div>
        </section>
      </main>

      <SiteFooter />
    </div>
  );
}

/**
 * What every plan includes: the devices the smallest plan allows, then
 * FEATURES, each by its title. Shown with the prices here and at checkout,
 * so the two never disagree.
 */
export function IncludedList({ catalog }: { catalog: Catalog }) {
  const devices = Math.min(...catalog.plans.map((p) => p.maxDevices ?? 0));
  return (
    <ul className="included-list">
      {devices > 0 && (
        <li>
          <Icon name="devices" size={18} /> Up to {devices} devices
        </li>
      )}
      {FEATURES.map((f) => (
        <li key={f.title}>
          <Icon name={f.icon} size={18} /> {f.title}
        </li>
      ))}
    </ul>
  );
}

/** Every add-on on sale, apart from the plans: they cost extra, on top of any plan. */
function AddOns({ catalog }: { catalog: Catalog }) {
  if (catalog.addons.length === 0) return null;
  return (
    <section className="addons" aria-labelledby="addons-title">
      <div className="addons-head">
        <span className="addons-icon" aria-hidden="true">
          <Icon name="plus" size={20} />
        </span>
        <div>
          <h3 className="addons-title" id="addons-title">
            Add-ons
          </h3>
          <p className="addons-text">
            Optional, and the only things that cost extra. Add one to any plan. Paid once, never renews on its own.
          </p>
        </div>
      </div>
      <div className="addon-cards">
        {catalog.addons.map((a) => (
          <article key={a.id} className="addon-card">
            <div className="addon-card-body">
              <div className="addon-card-copy">
                <div className="plan-head">
                  <h4 className="plan-name">{a.name}</h4>
                  <span className="badge badge-brand">Add-on</span>
                </div>
                <p className="plan-price">
                  +{money(a.amount, catalog.currency)} <span>{addonPeriod(a)}</span>
                </p>
                <a className="btn btn-secondary" href="#/app/checkout" onClick={() => saveCart(addingAddon(loadCart(), a.id))}>
                  Add it to a plan
                </a>
              </div>
              {a.features.length > 0 && (
                <ul className="check-list">
                  {a.features.map((f) => (
                    <li key={f}>
                      <Icon name="check" size={18} /> {f}
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </article>
        ))}
      </div>
    </section>
  );
}

function HeroVisual() {
  return (
    <div className="hero-visual" aria-hidden="true">
      <div className="mock-stage">
        <div className="mock-phone">
          <div className="mock-bar">
            <Logo height={26} />
          </div>
          <div className="mock-shield">
            <Icon name="shieldCheck" size={40} />
          </div>
          <p className="mock-state">Protected</p>
          <p className="mock-place">🇩🇪 Frankfurt, Germany</p>
          <dl className="mock-facts">
            <div>
              <dt>Your IP</dt>
              <dd>Hidden</dd>
            </div>
            <div>
              <dt>Protocol</dt>
              <dd>WireGuard</dd>
            </div>
          </dl>
          <span className="mock-switch">
            <span />
          </span>
        </div>
      </div>
    </div>
  );
}
