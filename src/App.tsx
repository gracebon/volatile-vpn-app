import { UpdateNotice } from "./components/InstallApp";
import { type ReactNode, useCallback, useEffect, useMemo, useState } from "react";
import { Icon } from "./components/Icon";
import { LogoMark } from "./components/Logo";
import { SupportChat } from "./components/SupportChat";
import { Spinner } from "./components/ui";
import { lazyPage, PageLoader } from "./components/PageLoader";
import { buyerOrders } from "./lib/planVouchers";
import { Shell } from "./pages/app/Shell";
import { AuthPage } from "./pages/Auth";
import { Landing } from "./pages/Landing";
import { faqTopic } from "./lib/help";
import { FaqPage } from "./pages/Faq";
import { type LegalDoc, LegalPage } from "./pages/Legal";
import {
  AppContext,
  type AppState,
  navigate,
  type Plan,
  rememberReturn,
  services,
  takeReturn,
  useAccount,
  useDeviceList,
  useKeyset,
  useLocations,
  usePath,
  usePrices,
  useSession,
  useTerms,
  useTermsStatus,
} from "./services";

// The dashboard's pages download the first time one is opened, so visitors to the landing
// page, the FAQ or sign-in don't wait for them. The dashboard's frame (Shell) comes with the site.
const Account = lazyPage(() => import("./pages/app/Account"), "Account");
const AddDevice = lazyPage(() => import("./pages/app/Devices"), "AddDevice");
const BuyerPaymentStatus = lazyPage(() => import("./pages/app/PlanVouchers"), "BuyerPaymentStatus");
const Checkout = lazyPage(() => import("./pages/app/Checkout"), "Checkout");
const DedicatedIp = lazyPage(() => import("./pages/app/DedicatedIp"), "DedicatedIp");
const Devices = lazyPage(() => import("./pages/app/Devices"), "Devices");
const Home = lazyPage(() => import("./pages/app/Home"), "Home");
const PaymentStatus = lazyPage(() => import("./pages/app/Pay"), "PaymentStatus");
const PlanVouchers = lazyPage(() => import("./pages/app/PlanVouchers"), "PlanVouchers");

export function App() {
  if (!services.ok) return <ConfigError detail={services.error} />;
  return <Main api={services.api} auth={services.auth} buyerAuth={services.buyerAuth} mock={services.mock} />;
}

const AUTH_PAGES = new Set(["/signin", "/signup", "/forgot"]);
// Readable by anyone, signed in or not.
const LEGAL_PAGES: Record<string, LegalDoc> = {
  "/terms": "terms",
  "/acceptable-use": "acceptable-use",
  "/privacy": "privacy",
  "/transparency": "transparency",
  "/check": "check",
};

function Main({ api, auth, buyerAuth, mock }: Pick<AppState, "api" | "auth" | "buyerAuth" | "mock">) {
  const path = usePath();
  const { session, ready, recovering } = useSession(auth);
  const keys = useKeyset(api);
  const locations = useLocations(api, auth, !!session);
  const devices = useDeviceList(api, auth, !!session);
  const userId = session?.user.id ?? null;
  const prices = usePrices(api);
  const account = useAccount(api, auth, userId);
  const terms = useTerms(api);
  const termsStatus = useTermsStatus(api, auth, userId);

  // What we know about the plan and credits belongs to one account, in memory only.
  const [plan, setPlanState] = useState<{ user: string | null; plan: Plan }>({ user: null, plan: "unknown" });
  const [credits, setCreditsState] = useState<{ user: string | null; left: number | null }>({ user: null, left: null });
  const setPlan = useCallback((p: Plan) => setPlanState({ user: userId, plan: p }), [userId]);
  const setCredits = useCallback((left: number | null) => setCreditsState({ user: userId, left }), [userId]);
  // The account's own record wins over what device and voucher answers implied.
  useEffect(() => {
    if (!account.data) return;
    setPlan(account.data.plan ? "active" : "none");
    setCredits(account.data.credits.private_ip_30d ?? 0);
  }, [account.data, setPlan, setCredits]);

  const app: AppState = useMemo(
    () => ({
      api,
      auth,
      buyerAuth,
      mock,
      session,
      keys,
      locations,
      devices,
      prices,
      account,
      terms,
      termsStatus,
      plan: plan.user === userId ? plan.plan : "unknown",
      setPlan,
      credits: credits.user === userId ? credits.left : undefined,
      setCredits,
    }),
    [api, auth, buyerAuth, mock, session, keys, locations, devices, prices, account, terms, termsStatus, plan, credits, userId, setPlan, setCredits],
  );

  // Where each kind of visitor belongs. Guests may use every page; an action
  // that needs an account asks for it in place. Signing in from the sign-in
  // page returns them to the page they came from.
  const target = !ready
    ? null
    : recovering
    ? path === "/reset" ? null : "/reset"
    : session
    ? path === "/" || AUTH_PAGES.has(path) || path === "/reset" ? "/app" : null
    : path === "/reset"
    ? "/signin"
    : path === "/" || AUTH_PAGES.has(path) || path.startsWith("/app") || path in LEGAL_PAGES || faqTopic(path) !== undefined
    ? null
    : "/";
  useEffect(() => {
    if (!target) return;
    navigate(target === "/app" && session ? takeReturn() ?? "/app" : target, { replace: true });
  }, [target, session]);
  // A guest on a dashboard page who chooses to sign in comes back here afterwards.
  useEffect(() => {
    if (!session && path.startsWith("/app")) rememberReturn(path);
  }, [session, path]);

  let page: ReactNode;
  // The landing page needs no sign-in to draw (a signed-in visitor only sees other buttons),
  // so it doesn't wait for one: it's the first paint, and the build-time copy hydrates in place.
  if ((!ready && path !== "/") || target) page = <Splash />;
  // Keyed by route, so each one starts fresh: otherwise React reuses the page, and a
  // "check your email" screen or an error would follow the visitor to the next route.
  else if (path === "/reset") page = <AuthPage key="reset" mode="reset" />;
  else if (path === "/signin") page = <AuthPage key="signin" mode="signin" />;
  else if (path === "/signup") page = <AuthPage key="signup" mode="signup" />;
  else if (path === "/forgot") page = <AuthPage key="forgot" mode="forgot" />;
  else if (path in LEGAL_PAGES) page = <LegalPage doc={LEGAL_PAGES[path]} />;
  else if (faqTopic(path) !== undefined) page = <FaqPage key={path} open={faqTopic(path) ?? null} />;
  else if (path.startsWith("/app")) {
    page = (
      <Shell path={path}>
        <PageLoader page={path}>{appPage(path)}</PageLoader>
      </Shell>
    );
  } else page = <Landing />;

  return (
    <AppContext.Provider value={app}>
      {mock && !path.startsWith("/app") && (
        <div className="demo-ribbon" role="status">
          <Icon name="info" size={14} /> Demo mode: a test version. Nothing here is real.
        </div>
      )}
      {page}
      {ready && !target && path !== "/reset" && <SupportChat path={path} />}
      <UpdateNotice />
    </AppContext.Provider>
  );
}

function appPage(path: string): ReactNode {
  const payment = /^\/app\/payment\/([0-9a-f-]{36})$/.exec(path);
  // An order the buying account paid (plan vouchers) collects vouchers; any other shows its payment.
  if (payment) {
    return buyerOrders().includes(payment[1])
      ? <BuyerPaymentStatus key={payment[1]} orderId={payment[1]} />
      : <PaymentStatus key={payment[1]} orderId={payment[1]} />;
  }
  switch (path) {
    case "/app/devices":
      return <Devices />;
    case "/app/devices/new":
      return <AddDevice />;
    case "/app/dedicated-ip":
      return <DedicatedIp />;
    case "/app/account":
      return <Account />;
    case "/app/vouchers":
      return <PlanVouchers />;
    case "/app/checkout":
      return <Checkout />;
    case "/app/checkout/dedicated-ip":
      return <Checkout withDedicatedIp />;
    default:
      return <Home />;
  }
}

function Splash() {
  return (
    <div className="splash">
      <LogoMark size={44} />
      <Spinner label="Loading" />
    </div>
  );
}

function ConfigError({ detail }: { detail: string }) {
  return (
    <div className="splash">
      <LogoMark size={44} />
      <h1 className="splash-title">Volatile VPN isn't available right now</h1>
      <p className="muted">Please try again later.</p>
      <details className="muted small">
        <summary>Technical details</summary>
        {detail}
      </details>
    </div>
  );
}
