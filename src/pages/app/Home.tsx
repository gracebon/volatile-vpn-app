import { Icon } from "../../components/Icon";
import { Badge, PageHeader, Place } from "../../components/ui";
import { isWorking, PLATFORM_INFO } from "../../devices";
import { useApp, useWallet } from "../../services";

export function Home() {
  const { plan, locations, session, devices } = useApp();
  const w = useWallet();
  if (!session) return <GuestHome />;
  // While the account's list is being read, what this browser knows.
  const listed = devices.loading ? null : devices.data;
  const active = w.devices.filter((d) => isWorking(d, listed));
  const readyIps = w.exits.filter((e) => e.status === "ready").length;
  const countries = new Set((locations.data ?? []).map((l) => l.country_code)).size;

  return (
    <>
      <PageHeader title="Welcome" description="Your plan and devices at a glance." />

      <section className={`status-hero ${active.length ? "status-hero-on" : ""}`}>
        <div className="status-hero-main">
          <span className="status-orb" aria-hidden="true">
            <Icon name={active.length ? "shieldCheck" : "shield"} size={30} />
          </span>
          <div>
            {plan === "none" ? (
              <>
                <h2 className="status-title">Your plan isn't active yet</h2>
                <p className="status-text">Choose a plan to start using the VPN on your phone and computers.</p>
              </>
            ) : active.length ? (
              <>
                <h2 className="status-title">
                  {active.length === 1 ? "1 device is protected" : `${active.length} devices are protected`}
                </h2>
                <p className="status-text">Open the WireGuard or OpenVPN Connect app on a device and switch it on to connect.</p>
              </>
            ) : (
              <>
                <h2 className="status-title">You haven't added a device yet</h2>
                <p className="status-text">Add your phone or computer to start using the VPN. It takes about two minutes.</p>
              </>
            )}
          </div>
        </div>
        <div className="status-hero-actions">
          {plan === "none" ? (
            <a className="btn btn-primary" href="#/app/checkout">
              Choose a plan
            </a>
          ) : (
            <a className="btn btn-primary" href="#/app/devices/new">
              <Icon name="plus" size={18} /> Add a device
            </a>
          )}
          {plan === "unknown" && active.length === 0 && (
            <a className="btn btn-ghost" href="#/app/checkout">
              See plans
            </a>
          )}
        </div>
      </section>

      <div className="stat-grid">
        <a className="stat" href="#/app/devices">
          <span className="stat-icon">
            <Icon name="devices" size={20} />
          </span>
          <span className="stat-value">{active.length}</span>
          <span className="stat-label">Active devices</span>
        </a>
        <div className="stat">
          <span className="stat-icon">
            <Icon name="globe" size={20} />
          </span>
          <span className={locations.data ? "stat-value" : "stat-value stat-value-pending"}>
            {locations.data ? countries : locations.error ? "Unavailable" : "Loading"}
          </span>
          <span className="stat-label">Countries available</span>
        </div>
        <a className="stat" href="#/app/dedicated-ip">
          <span className="stat-icon">
            <Icon name="star" size={20} />
          </span>
          <span className="stat-value">{readyIps}</span>
          <span className="stat-label">Dedicated IPs</span>
        </a>
      </div>

      <div className="home-grid">
        <section className="card">
          <header className="card-head">
            <div className="card-titles">
              <h2 className="card-title">Your devices</h2>
            </div>
            <a className="link-btn" href="#/app/devices">
              Manage <Icon name="chevronRight" size={16} />
            </a>
          </header>
          {w.devices.length === 0 ? (
            <p className="muted">No devices yet. Add your phone or computer to get started.</p>
          ) : (
            <ul className="mini-list">
              {w.devices.slice(0, 4).map((d) => (
                <li key={d.id} className="mini-row">
                  <span className="mini-icon">
                    <Icon name={PLATFORM_INFO[d.platform].icon} size={18} />
                  </span>
                  <span className="mini-text">
                    <strong>{d.name}</strong>
                    {d.node_country ? <Place country={d.node_country} city={d.node_city} /> : <span className="muted">Setting up</span>}
                  </span>
                  {isWorking(d, listed) ? (
                    <Badge tone="success" dot>
                      Active
                    </Badge>
                  ) : (
                    <Badge tone="warning">Needs attention</Badge>
                  )}
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className="card addon-promo">
          <span className="badge badge-brand">Optional add-on</span>
          <h2 className="card-title">Dedicated IP</h2>
          <p className="muted">
            Your own server with an address only you use. Great for banking, work tools and sites that block shared
            VPNs. Bought with your account, activated anonymously.
          </p>
          <a className="btn btn-secondary" href="#/app/dedicated-ip">
            About Dedicated IP
          </a>
        </section>
      </div>
    </>
  );
}

/** What a visitor sees before having an account: how to start, and that they can look around first. */
function GuestHome() {
  return (
    <>
      <PageHeader title="Welcome" description="Look around as long as you like. You only need an account when you buy." />
      <section className="status-hero">
        <div className="status-hero-main">
          <span className="status-orb" aria-hidden="true">
            <Icon name="shield" size={30} />
          </span>
          <div>
            <h2 className="status-title">Get protected in about two minutes</h2>
            <p className="status-text">Choose a plan, create your account at checkout, then add your devices.</p>
          </div>
        </div>
        <div className="status-hero-actions">
          <a className="btn btn-primary" href="#/app/checkout">
            Choose a plan
          </a>
          <a className="btn btn-ghost" href="#/signin">
            Sign in
          </a>
        </div>
      </section>

      <div className="home-grid">
        <section className="card">
          <h2 className="card-title">How it works</h2>
          <ol className="how-steps how-steps-stacked">
            <li>
              <span className="how-icon">
                <Icon name="check" size={20} />
              </span>
              <strong>Choose a plan</strong>
              <span>Every plan has every location and feature. Longer plans cost less per month.</span>
            </li>
            <li>
              <span className="how-icon">
                <Icon name="user" size={20} />
              </span>
              <strong>Create your account at checkout</strong>
              <span>Just an email and a password, so you can manage your devices later.</span>
            </li>
            <li>
              <span className="how-icon">
                <Icon name="devices" size={20} />
              </span>
              <strong>Add your devices</strong>
              <span>Scan a QR code or import a file in the free WireGuard app.</span>
            </li>
          </ol>
        </section>

        <section className="card addon-promo">
          <span className="badge badge-brand">Optional add-on</span>
          <h2 className="card-title">Dedicated IP</h2>
          <p className="muted">
            Your own server with an address only you use. Add it at checkout, or any time later.
          </p>
          <a className="btn btn-secondary" href="#/app/dedicated-ip">
            About Dedicated IP
          </a>
        </section>
      </div>
    </>
  );
}
