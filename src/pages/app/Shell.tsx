import { isKeyAccount } from "../../lib/accountKey";
import { type ReactNode, useLayoutEffect, useRef } from "react";
import { Icon, type IconName } from "../../components/Icon";
import { Logo } from "../../components/Logo";
import { ChatSlot } from "../../components/SupportChat";
import { TermsGate } from "../../components/Terms";
import { ThemeToggle } from "../../components/ThemeToggle";
import { useDeviceSync } from "../../devices";
import { useApp, wallet } from "../../services";

const NAV: { path: string; label: string; short: string; icon: IconName; addOn?: boolean }[] = [
  { path: "/app", label: "Home", short: "Home", icon: "home" },
  { path: "/app/devices", label: "Devices", short: "Devices", icon: "devices" },
  { path: "/app/dedicated-ip", label: "Dedicated IP", short: "Dedicated", icon: "star", addOn: true },
  { path: "/app/account", label: "Account", short: "Account", icon: "user" },
];

function isCurrent(path: string, item: string): boolean {
  return item === "/app" ? path === "/app" : path === item || path.startsWith(`${item}/`);
}

/** The dashboard frame. Guests see all of it; where a signed-in customer has their plan and sign-out, they get "Get started" and "Sign in". */
/**
 * Publishes the phone tab bar's real height as --tabbar-h, so whatever sits above
 * it (the checkout total, the chat button, the end of each page) clears it. The
 * height includes the room the bar leaves for the phone's own navigation (the
 * home bar or the Android buttons) and follows text size; it's 0 where the bar is
 * hidden (tablets and desktops).
 */
function useTabbarHeight() {
  const tabbar = useRef<HTMLElement>(null);
  useLayoutEffect(() => {
    const bar = tabbar.current;
    if (!bar) return;
    const root = document.documentElement;
    const publish = () => root.style.setProperty("--tabbar-h", `${bar.offsetHeight}px`);
    publish();
    const watch = new ResizeObserver(publish);
    // The whole bar: the phone's navigation area is padding, and changes when the phone turns.
    watch.observe(bar, { box: "border-box" });
    return () => {
      watch.disconnect();
      root.style.removeProperty("--tabbar-h");
    };
  }, []);
  return tabbar;
}

export function Shell({ path, children }: { path: string; children: ReactNode }) {
  const { auth, session, mock, plan, termsStatus } = useApp();
  const tabbar = useTabbarHeight();
  // Signed in, but the terms in force not yet accepted: the gate stands in for the page.
  const needsTerms = !!session && !!termsStatus.data && !termsStatus.data.accepted_at;
  useDeviceSync();
  const email = session?.user.email ?? "";
  // A key account has no email to take a letter from: its avatar shows #.
  const initial = isKeyAccount(email) ? "#" : email.slice(0, 1).toUpperCase() || "?";

  return (
    <div className="app">
      <aside className="sidebar" aria-label="Main">
        <a href="#/" className="sidebar-logo" aria-label="Volatile VPN home">
          <Logo height={44} />
        </a>
        <nav className="sidebar-nav">
          {NAV.map((item) => (
            <a
              key={item.path}
              href={`#${item.path}`}
              className="nav-item"
              aria-current={isCurrent(path, item.path) ? "page" : undefined}
              title={item.label}
            >
              <Icon name={item.icon} size={20} />
              <span className="nav-label">{item.label}</span>
              {item.addOn && <span className="nav-tag">Add-on</span>}
            </a>
          ))}
        </nav>
        <div className="sidebar-foot">
          {session ? (
            <>
              <div className={`plan-pill plan-pill-${plan}`}>
                <span className="plan-pill-dot" aria-hidden="true" />
                <span className="plan-pill-text">
                  {plan === "active" ? "Plan active" : plan === "none" ? "Plan not active" : "Early access"}
                </span>
              </div>
              <div className="sidebar-tools">
                <ThemeToggle />
                <button
                  type="button"
                  className="icon-btn"
                  aria-label="Sign out"
                  title="Sign out"
                  onClick={() => auth.signOut({ scope: "local" })}
                >
                  <Icon name="logout" size={18} />
                </button>
              </div>
            </>
          ) : (
            <>
              <a className="btn btn-primary sidebar-cta" href="#/app/checkout" title="Get started">
                <Icon name="plus" size={18} />
                <span className="nav-label">Get started</span>
              </a>
              <a className="btn btn-secondary sidebar-cta" href="#/signin" title="Sign in">
                <Icon name="user" size={18} />
                <span className="nav-label">Sign in</span>
              </a>
              <div className="sidebar-tools">
                <ThemeToggle />
              </div>
            </>
          )}
        </div>
      </aside>

      <div className="app-main">
        <header className="topbar">
          <a href="#/" aria-label="Volatile VPN home">
            <Logo height={34} />
          </a>
          <div className="topbar-actions">
            <ChatSlot />
            <ThemeToggle />
            {session ? (
              <a href="#/app/account" className="avatar" aria-label="Account">
                {initial}
              </a>
            ) : (
              <a href="#/signin" className="btn btn-secondary btn-sm">
                Sign in
              </a>
            )}
          </div>
        </header>
        {mock && (
          <div className="demo-banner" role="status">
            <Icon name="info" size={16} /> Demo mode: a test version. Nothing here is real.
          </div>
        )}
        {!wallet.isPersistent() && (
          <div className="demo-banner demo-banner-warning" role="status">
            <Icon name="alert" size={16} /> This browser isn't saving your data. Download a backup from Account before
            you leave.
          </div>
        )}
        <main className="page">{needsTerms ? <TermsGate /> : children}</main>
      </div>

      <nav className="tabbar" aria-label="Main" ref={tabbar}>
        {NAV.map((item) => (
          <a
            key={item.path}
            href={`#${item.path}`}
            className="tab"
            aria-current={isCurrent(path, item.path) ? "page" : undefined}
          >
            <Icon name={item.icon} size={22} />
            <span>{item.short}</span>
          </a>
        ))}
      </nav>
    </div>
  );
}
