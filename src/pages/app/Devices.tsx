import { useEffect, useMemo, useState } from "react";
import { DeviceGuide } from "../../components/DeviceGuide";
import { Explained } from "../../components/Explained";
import { Icon } from "../../components/Icon";
import { Blocking } from "../../components/Blocking";
import { QrCode } from "../../components/QrCode";
import { Badge, EmptyState, Field, Flag, LoadMeter, Notice, PageHeader, Place, Spinner } from "../../components/ui";
import {
  addDevice,
  type Connection,
  CONNECTION_CHOICES,
  DEFAULT_FILTER,
  deviceError,
  FILTER_CHOICES,
  filterName,
  filterStatus,
  isActive,
  PLATFORM_INFO,
  removeDevice,
  renewDevice,
  setDeviceFilter,
} from "../../devices";
import type { AccountDevice, VpnLocation } from "../../lib/api";
import { GUIDE_TITLE } from "../../lib/deviceGuides";
import { doubleVpnUnavailable, ROUTE_CHOICES, routeLabel } from "../../lib/doubleVpn";
import { countryName, download, planEnd } from "../../lib/format";
import { ovpnFileName, renderOvpn } from "../../lib/openvpn";
import { deviceStatus, isSetUp, PLATFORMS, type Platform, type StoredDevice } from "../../lib/wallet";
import { configFileName, type DnsFilter, renderConfig } from "../../lib/wireguard";
import { SignInGate } from "../../components/SignInGate";
import { accessToken, navigate, useApp, useWallet, wallet } from "../../services";

export function Devices() {
  const { session, devices, account } = useApp();
  const w = useWallet();
  // Read afresh whenever the page opens; while a read is under way, each device
  // shows what this browser knows, so a device just added never looks ended.
  const { refresh } = devices;
  useEffect(refresh, [refresh]);
  const listed = devices.loading ? null : devices.data;
  const here = new Set(w.devices.map((d) => d.id));
  const elsewhere = (listed ?? []).filter((d) => !here.has(d.device_id));
  const plan = account.data?.plan ?? null;
  return (
    <>
      <PageHeader
        title="Devices"
        description="Each device gets its own keys and its own secure connection."
        actions={
          <a className="btn btn-primary" href="#/app/devices/new">
            <Icon name="plus" size={18} /> Add device
          </a>
        }
      />
      {w.devices.length === 0 && !session ? (
        <div className="card">
          <EmptyState
            icon="devices"
            title="Your devices will appear here"
            action={
              <div className="actions">
                <a className="btn btn-primary" href="#/app/checkout">
                  Choose a plan
                </a>
                <a className="btn btn-secondary" href="#/signin">
                  Sign in
                </a>
              </div>
            }
          >
            Once you have a plan, add your phone, tablet or computer. You'll get a QR code or a file for the free WireGuard
            app.
          </EmptyState>
        </div>
      ) : w.devices.length === 0 ? (
        <div className="card">
          <EmptyState
            icon="devices"
            title={elsewhere.length ? "No devices set up in this browser" : "No devices yet"}
            action={
              <a className="btn btn-primary" href="#/app/devices/new">
                <Icon name="plus" size={18} /> Add your first device
              </a>
            }
          >
            Add your phone, tablet or computer. You'll get a QR code or a file for the free WireGuard app.
          </EmptyState>
        </div>
      ) : (
        <div className="device-list">
          {w.devices.map((d) => <DeviceCard key={d.id} device={d} listed={listed} />)}
        </div>
      )}
      {elsewhere.length > 0 && (
        <section className="card">
          <h2 className="card-title">Set up somewhere else</h2>
          <p className="muted">
            These devices are on your account but were set up in another browser or app. Remove any you no longer use
            to free its place.
          </p>
          <ul className="mini-list">
            {elsewhere.map((d) => <ElsewhereRow key={d.device_id} device={d} />)}
          </ul>
        </section>
      )}
      {session && (
        <p className="footnote">
          <Icon name="clock" size={16} />
          {plan && listed ? `You're using ${listed.length} of the ${plan.max_devices} devices your plan allows. ` : ""}
          Devices keep working without Volatile VPN open, and renewing your plan keeps them connected.
        </p>
      )}
    </>
  );
}

/** A device on the account that this browser didn't set up: it can only be removed from here. */
function ElsewhereRow({ device }: { device: AccountDevice }) {
  const { api, auth, devices } = useApp();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const place = device.node.city ? `${device.node.city}, ${countryName(device.node.country_code)}` : countryName(device.node.country_code);

  async function remove() {
    if (!window.confirm(`Remove the device set up in ${place}? It will disconnect and free its place on your plan.`)) return;
    setBusy(true);
    setError(null);
    try {
      await api.disconnect(await accessToken(auth), device.device_id);
      devices.refresh();
    } catch (e) {
      setError(deviceError(e));
      setBusy(false);
    }
  }

  return (
    <li className="mini-row">
      <span className="mini-icon">
        <Icon name="devices" size={18} />
      </span>
      <span className="mini-text">
        <strong>{place}</strong>
        <span>
          {device.protocol === "openvpn" ? "Blocked-network mode" : device.entry ? "WireGuard with Double VPN" : "WireGuard"}, until{" "}
          {planEnd(device.expires_at)}
          {device.node.online ? "" : ". Its server is offline"}
        </span>
        {error && <span className="row-error">{error}</span>}
      </span>
      <button type="button" className="btn btn-ghost btn-sm btn-danger-text" disabled={busy} onClick={() => void remove()}>
        <Icon name="trash" size={16} /> {busy ? "Removing…" : "Remove"}
      </button>
    </li>
  );
}

function DeviceCard({ device, listed }: { device: StoredDevice; listed: AccountDevice[] | null }) {
  const { api, auth, setPlan, devices } = useApp();
  const info = PLATFORM_INFO[device.platform];
  // The server's view when the device list loaded, else what this browser last heard.
  const known = deviceStatus(device, listed);
  const status = known !== "unknown" || !isSetUp(device) ? known : isActive(device) ? "ok" : "ended";
  const ends = listed?.find((x) => x.device_id === device.id)?.expires_at ?? device.expires_at;
  const [panel, setPanel] = useState<"none" | "setup" | "guide">("none");
  const [busy, setBusy] = useState<null | "renew" | "remove">(null);
  const [error, setError] = useState<string | null>(null);
  // Set when the customer changes the filter here, to say what the new setup does.
  const [toggled, setToggled] = useState(false);
  // An ended setup no longer connects: only setting it up again helps.
  const file = status !== "ended" ? setupFile(device) : null;
  const config = file?.config ?? null;
  const fileName = file?.fileName ?? "";

  // Only the customer knows when the device has its new setup, so the
  // reminder stays until they say so: opening or downloading isn't enough.
  const setUpAgain = () => {
    wallet.update((w) => ({
      ...w,
      devices: w.devices.map((d) => (d.id === device.id ? { ...d, config_changed: false } : d)),
    }));
    setToggled(false);
  };

  async function renew() {
    setBusy("renew");
    setError(null);
    try {
      await renewDevice(api, auth, device, setPlan);
      devices.refresh();
    } catch (e) {
      setError(deviceError(e, device.country, device.protocol ?? "wireguard"));
    } finally {
      setBusy(null);
    }
  }

  async function remove() {
    if (!window.confirm(`Remove ${device.name}? It will disconnect and free its place on your plan.`)) return;
    setBusy("remove");
    setError(null);
    try {
      await removeDevice(api, auth, device);
      devices.refresh();
    } catch (e) {
      setError(deviceError(e));
      setBusy(null);
    }
  }

  return (
    <article className="device">
      <div className="device-head">
        <span className="device-icon">
          <Icon name={info.icon} size={22} />
        </span>
        <div className="device-titles">
          <h3 className="device-name">{device.name}</h3>
          <p className="device-sub">
            {device.node_country ? <Place country={device.node_country} city={device.node_city} /> : "Setting up"}
          </p>
        </div>
        {!isSetUp(device) ? (
          <Badge>Not finished</Badge>
        ) : status === "offline" ? (
          <Badge tone="warning">Server offline</Badge>
        ) : status === "ended" ? (
          <Badge>Ended</Badge>
        ) : device.config_changed || status === "changed" ? (
          <Badge tone="warning">Needs new setup</Badge>
        ) : (
          <Badge tone="success" dot>
            Active
          </Badge>
        )}
      </div>

      {device.config_changed && status !== "ended" && (
        <Notice tone="warning" title="Set this device up again">
          <p>
            {toggled
              ? device.filter
                ? `${renewHow(device)}, and ${device.name} switches to ${filterName(device.filter)}.`
                : `${renewHow(device)}, and blocking stops on ${device.name}.`
              : `Its settings changed. ${renewHow(device)} to use them.`}
          </p>
          <button type="button" className="btn btn-secondary btn-sm" onClick={setUpAgain}>
            I've set it up again
          </button>
        </Notice>
      )}

      <p className="device-meta">
        <Icon name="clock" size={16} />
        {!isSetUp(device)
          ? "Setup didn't finish. Try again to complete it."
          : status === "offline"
          ? "Its server isn't answering. Move it to another server, then set the device up again."
          : status === "ended"
          ? "Its setup has ended. Set it up again to reconnect."
          : status === "changed"
          ? "Its server's settings changed. Get the new settings, then set the device up again."
          : ends
          ? `Works until ${planEnd(ends)}, when your plan ends`
          : "Works until your plan ends"}
      </p>

      <Explained topic="connection">
        {(info) => (
          <p className="device-meta">
            <Icon name="wifi" size={16} />
            <span>
              {connectionLabel(device)}
              {info}
            </span>
          </p>
        )}
      </Explained>

      {routeLabel(device) && (
        <Explained topic="servers">
          {(info) => (
            <p className="device-meta">
              <Icon name="server" size={16} />
              <span>
                {routeLabel(device)}
                {info}
              </span>
            </p>
          )}
        </Explained>
      )}

      {config && (
        <p className="device-meta">
          <Icon name="lock" size={16} />
          <button
            type="button"
            className="link-btn"
            aria-expanded={panel === "guide"}
            onClick={() => setPanel(panel === "guide" ? "none" : "guide")}
          >
            {GUIDE_TITLE}
          </button>
        </p>
      )}

      {config && (
        <Blocking
          filter={device.filter}
          pending={!!device.config_changed}
          label={`Blocking on ${device.name}`}
          onChange={(filter) => {
            setDeviceFilter(device, filter);
            setToggled(true);
          }}
        />
      )}

      <div className="device-actions">
        {config && (
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            aria-expanded={panel === "setup"}
            onClick={() => setPanel(panel === "setup" ? "none" : "setup")}
          >
            <Icon name="qr" size={16} /> {panel === "setup" ? "Hide setup" : "Set up"}
          </button>
        )}
        {config && (
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={() => download(fileName, config)}
          >
            <Icon name="download" size={16} /> Download
          </button>
        )}
        {(status !== "ok" || !isSetUp(device)) && (
          <button type="button" className="btn btn-ghost btn-sm" disabled={busy !== null} onClick={() => void renew()}>
            <Icon name="refresh" size={16} />{" "}
            {busy === "renew"
              ? "Working…"
              : !isSetUp(device)
              ? "Try again"
              : status === "offline"
              ? "Move to another server"
              : status === "changed"
              ? "Get the new settings"
              : "Set up again"}
          </button>
        )}
        <button type="button" className="btn btn-ghost btn-sm btn-danger-text" disabled={busy !== null} onClick={() => void remove()}>
          <Icon name="trash" size={16} /> {busy === "remove" ? "Removing…" : "Remove"}
        </button>
      </div>

      {panel === "setup" && file && (
        <SetupPanel platform={device.platform} config={file.config} fileName={file.fileName} openvpn={file.openvpn} place={device.node_country} />
      )}
      {panel === "guide" && config && <DeviceGuide platform={device.platform} connection={device.protocol ?? "wireguard"} />}
      {error && <Notice tone="danger">{error}</Notice>}
    </article>
  );
}

/** What the customer does with a new setup: OpenVPN apps import files only. */
function renewHow(d: StoredDevice): string {
  return d.protocol === "openvpn" ? "Import the new file" : "Scan the new QR code or import the new file";
}

/** How the device connects, for its card and its setup. */
function connectionLabel(d: StoredDevice): string {
  return d.protocol === "openvpn" ? "Blocked-network mode (OpenVPN over TCP 443)" : "Standard connection (WireGuard)";
}

/** The device's setup file as it stands now, or null before its first session. */
function setupFile(d: StoredDevice): { config: string; fileName: string; openvpn: boolean } | null {
  const place = d.node_country ?? d.country ?? "vpn";
  if (d.openvpn) return { config: renderOvpn(d.openvpn, d.filter), fileName: ovpnFileName(place), openvpn: true };
  if (d.wireguard && d.private_key) {
    return { config: renderConfig(d.private_key, d.wireguard, d.filter), fileName: configFileName(place), openvpn: false };
  }
  return null;
}

/**
 * The QR code (phones) or file (computers), with the platform's three steps.
 * OpenVPN apps import files only, so a blocked-network setup is always a file.
 */
function SetupPanel({
  platform,
  config,
  fileName,
  openvpn = false,
  place,
}: {
  platform: Platform;
  config: string;
  fileName: string;
  openvpn?: boolean;
  place?: string;
}) {
  const info = PLATFORM_INFO[platform];
  const [showQr, setShowQr] = useState(info.phone && !openvpn);
  return (
    <div className="setup">
      <div className="setup-visual">
        {showQr ? (
          <>
            <QrCode text={config} label={`QR code with the WireGuard settings for ${place ? countryName(place) : "this device"}`} />
            <p className="setup-caption">Contains your private key: don't share it or take a screenshot.</p>
          </>
        ) : (
          <div className="setup-file">
            <span className="setup-file-icon">
              <Icon name="download" size={26} />
            </span>
            <p className="setup-file-name">{fileName}</p>
            <button type="button" className="btn btn-primary" onClick={() => download(fileName, config)}>
              <Icon name="download" size={18} /> Download file
            </button>
            {openvpn && <p className="setup-caption">Contains this device's sign-in token: don't share it.</p>}
          </div>
        )}
        {!openvpn && (
          <button type="button" className="link-btn" onClick={() => setShowQr(!showQr)}>
            {showQr ? "Download a file instead" : "Show a QR code instead"}
          </button>
        )}
      </div>
      <ol className="setup-steps">
        {(openvpn ? info.openvpnSteps : info.steps).map((s) => <li key={s}>{s}</li>)}
      </ol>
    </div>
  );
}

interface CountryGroup {
  code: string;
  cities: string[];
  load: number;
  /** A Double VPN route can end here right now. */
  double: boolean;
}

function groupByCountry(locations: VpnLocation[]): CountryGroup[] {
  const map = new Map<string, CountryGroup>();
  for (const l of locations) {
    const g = map.get(l.country_code) ?? { code: l.country_code, cities: [], load: Infinity, double: false };
    if (l.city && !g.cities.includes(l.city)) g.cities.push(l.city);
    g.load = Math.min(g.load, l.load);
    g.double ||= l.double_vpn;
    map.set(l.country_code, g);
  }
  return [...map.values()].sort((a, b) => countryName(a.code).localeCompare(countryName(b.code)));
}

const STEP_LABELS = ["Device", "Location", "Connect"];

export function AddDevice() {
  const { session } = useApp();
  return session ? (
    <AddDeviceWizard />
  ) : (
    <SignInGate
      back={{ href: "#/app/devices", label: "Devices" }}
      title="Sign in to add a device"
      text="Devices belong to your account, so we can keep them connected for you."
    />
  );
}

function AddDeviceWizard() {
  const { api, auth, setPlan, locations, devices } = useApp();
  const w = useWallet();
  const [step, setStep] = useState(0);
  const [platform, setPlatform] = useState<Platform | null>(null);
  const [name, setName] = useState("");
  const [country, setCountry] = useState<string | null>(null);
  const [filter, setFilter] = useState<DnsFilter | null>(DEFAULT_FILTER);
  const [connection, setConnection] = useState<Connection>("wireguard");
  const [doubleVpn, setDoubleVpn] = useState(false);
  const [query, setQuery] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [created, setCreated] = useState<StoredDevice | null>(null);

  const groups = useMemo(() => groupByCountry(locations.data ?? []), [locations.data]);
  // Double VPN needs the standard connection, and a route somewhere (unknown until the locations load).
  const routeBlocked = doubleVpnUnavailable(connection, locations.data ? groups.some((g) => g.double) : null);
  useEffect(() => {
    if (routeBlocked && doubleVpn) setDoubleVpn(false);
  }, [routeBlocked, doubleVpn]);
  // A place no route can end at can't be chosen with Double VPN.
  useEffect(() => {
    if (doubleVpn && country && groups.some((g) => g.code === country && !g.double)) setCountry(null);
  }, [doubleVpn, country, groups]);
  const q = query.trim().toLowerCase();
  const shown = q
    ? groups.filter((g) => countryName(g.code).toLowerCase().includes(q) || g.cities.some((c) => c.toLowerCase().includes(q)))
    : groups;

  function choosePlatform(p: Platform) {
    setPlatform(p);
    const taken = new Set(w.devices.map((d) => d.name));
    const base = PLATFORM_INFO[p].name;
    let suggestion = base;
    for (let i = 2; taken.has(suggestion); i++) suggestion = `${base} ${i}`;
    if (!name || Object.values(PLATFORM_INFO).some((i) => name.startsWith(i.name))) setName(suggestion);
  }

  async function create() {
    if (!platform) return;
    setBusy(true);
    setError(null);
    try {
      setCreated(await addDevice(api, auth, { name, platform, country, filter, connection, doubleVpn }, setPlan));
      devices.refresh();
      setStep(2);
    } catch (e) {
      setError(deviceError(e, country, connection));
    } finally {
      setBusy(false);
    }
  }

  const file = created ? setupFile(created) : null;

  return (
    <>
      <a className="back-link" href="#/app/devices">
        <Icon name="arrowLeft" size={18} /> Devices
      </a>
      <PageHeader title="Add a device" description="Set up a phone, tablet or computer." />

      <ol className="stepper" aria-label="Progress">
        {STEP_LABELS.map((label, i) => (
          <li key={label} className="stepper-item" aria-current={i === step ? "step" : undefined} data-done={i < step}>
            <span className="stepper-dot">{i < step ? <Icon name="check" size={14} /> : i + 1}</span>
            <span className="stepper-label">{label}</span>
          </li>
        ))}
      </ol>

      {step === 0 && (
        <section className="card wizard">
          <h2 className="card-title">Which device is this for?</h2>
          <div className="platforms" role="radiogroup" aria-label="Device type">
            {PLATFORMS.map((p) => (
              <button
                key={p}
                type="button"
                role="radio"
                aria-checked={platform === p}
                className="platform"
                onClick={() => choosePlatform(p)}
              >
                <Icon name={PLATFORM_INFO[p].icon} size={26} />
                <span>{PLATFORM_INFO[p].label}</span>
              </button>
            ))}
          </div>
          <Field label="Device name" hint="Just for you, to tell your devices apart.">
            {(id) => (
              <input
                id={id}
                className="input"
                maxLength={60}
                value={name}
                placeholder="My iPhone"
                onChange={(e) => setName(e.target.value)}
              />
            )}
          </Field>
          <p className="muted wizard-note">
            Not sure what to pick? The recommended choices suit most people.{" "}
            <a href="#/faq/device-choices" target="_blank" rel="noopener">
              What each choice means
            </a>
          </p>
          <div className="field">
            <Explained topic="blocking">
              {(info) => (
                <span className="field-label">
                  <span id="blocking-label">Blocking</span>
                  {info}
                </span>
              )}
            </Explained>
            <div className="location-list filter-choices" role="radiogroup" aria-labelledby="blocking-label">
              {FILTER_CHOICES.map((c) => (
                <button
                  key={c.label}
                  type="button"
                  role="radio"
                  aria-checked={filter === c.filter}
                  className="location"
                  onClick={() => setFilter(c.filter)}
                >
                  <span className="location-icon">
                    <Icon name={c.filter === "family" ? "shieldCheck" : c.filter ? "shield" : "globe"} size={20} />
                  </span>
                  <span className="location-text">
                    <strong>{c.label}</strong>
                    <small>{c.text}</small>
                  </span>
                  {c.filter === DEFAULT_FILTER && <Badge tone="brand">Recommended</Badge>}
                </button>
              ))}
            </div>
            <p className="field-hint">
              {filter === "family" ? "No filter catches everything, so use it with the device's own parental controls. " : ""}
              You can change this any time on the device's card.
            </p>
          </div>
          <div className="field">
            <Explained topic="connection">
              {(info) => (
                <span className="field-label">
                  <span id="connection-label">Connection</span>
                  {info}
                </span>
              )}
            </Explained>
            <div className="location-list connection-choices" role="radiogroup" aria-labelledby="connection-label">
              {CONNECTION_CHOICES.map((c) => (
                <button
                  key={c.connection}
                  type="button"
                  role="radio"
                  aria-checked={connection === c.connection}
                  className="location"
                  onClick={() => setConnection(c.connection)}
                >
                  <span className="location-icon">
                    <Icon name={c.connection === "openvpn" ? "wifi" : "zap"} size={20} />
                  </span>
                  <span className="location-text">
                    <strong>{c.label}</strong>
                    <small>{c.text}</small>
                  </span>
                  {c.connection === "wireguard" && <Badge tone="brand">Recommended</Badge>}
                </button>
              ))}
            </div>
            <p className="field-hint">Keep Standard unless this network blocks VPNs.</p>
          </div>
          <div className="field">
            <Explained topic="servers">
              {(info) => (
                <span className="field-label">
                  <span id="route-label">Servers</span>
                  {info}
                </span>
              )}
            </Explained>
            <div className="location-list route-choices" role="radiogroup" aria-labelledby="route-label">
              {ROUTE_CHOICES.map((c) => (
                <button
                  key={c.label}
                  type="button"
                  role="radio"
                  aria-checked={doubleVpn === c.double}
                  className="location"
                  disabled={c.double && routeBlocked !== null}
                  onClick={() => setDoubleVpn(c.double)}
                >
                  <span className="location-icon">
                    <Icon name={c.double ? "server" : "zap"} size={20} />
                  </span>
                  <span className="location-text">
                    <strong>{c.label}</strong>
                    <small>{c.text}</small>
                  </span>
                </button>
              ))}
            </div>
            <p className="field-hint">{routeBlocked ?? "One server suits most people."}</p>
          </div>
          <div className="wizard-actions">
            <button type="button" className="btn btn-primary" disabled={!platform} onClick={() => setStep(1)}>
              Continue <Icon name="arrowRight" size={18} />
            </button>
          </div>
        </section>
      )}

      {step === 1 && (
        <section className="card wizard">
          <Explained topic="location">
            {(info) => (
              <h2 className="card-title">
                Where should you appear to be? {info}
              </h2>
            )}
          </Explained>
          {doubleVpn && (
            <p className="muted">
              With Double VPN, this is where your traffic leaves from. We pick a server in another country for it to come
              in through.
            </p>
          )}
          <button
            type="button"
            className="location location-best"
            aria-pressed={country === null}
            onClick={() => setCountry(null)}
          >
            <span className="location-icon">
              <Icon name="zap" size={20} />
            </span>
            <span className="location-text">
              <strong>Fastest available</strong>
              <small>{doubleVpn ? "We'll pick the quickest route for you" : "We'll pick the least busy server for you"}</small>
            </span>
            <Badge tone="brand">Recommended</Badge>
          </button>

          <div className="search">
            <Icon name="search" size={18} />
            <input
              className="search-input"
              type="search"
              placeholder="Search countries or cities"
              aria-label="Search countries or cities"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
          </div>

          {locations.loading && !locations.data && <Spinner label="Loading locations" />}
          {locations.error && !locations.data && (
            <Notice tone="danger" title="We couldn't load locations">
              <p>{locations.error}</p>
              <button type="button" className="btn btn-secondary btn-sm" onClick={locations.refresh}>
                Try again
              </button>
            </Notice>
          )}
          {locations.data && groups.length === 0 && (
            <Notice tone="warning">No locations are online right now. Please check back soon.</Notice>
          )}
          {groups.length > 0 && shown.length === 0 && <p className="muted">No locations match “{query}”.</p>}

          <div className="location-list" role="radiogroup" aria-label="Location">
            {shown.map((g) => {
              const closed = doubleVpn && !g.double;
              return (
                <button
                  key={g.code}
                  type="button"
                  role="radio"
                  aria-checked={country === g.code}
                  className="location"
                  disabled={closed}
                  onClick={() => setCountry(g.code)}
                >
                  <Flag code={g.code} />
                  <span className="location-text">
                    <strong>{countryName(g.code)}</strong>
                    {closed ? (
                      <small>No Double VPN here right now</small>
                    ) : (
                      g.cities.length > 0 && <small>{g.cities.join(", ")}</small>
                    )}
                  </span>
                  {!closed && <LoadMeter load={g.load} />}
                </button>
              );
            })}
          </div>

          {error && <Notice tone="danger">{error}</Notice>}
          <div className="wizard-actions">
            <button type="button" className="btn btn-ghost" onClick={() => setStep(0)}>
              <Icon name="arrowLeft" size={18} /> Back
            </button>
            <button type="button" className="btn btn-primary" disabled={busy} onClick={() => void create()}>
              {busy ? "Setting up…" : "Create device"}
            </button>
          </div>
        </section>
      )}

      {step === 2 && created && platform && (
        <section className="card wizard">
          <div className="success-head">
            <span className="success-icon">
              <Icon name="check" size={24} />
            </span>
            <div>
              <h2 className="card-title">{created.name} is ready</h2>
              <p className="muted">
                {created.node_country ? <Place country={created.node_country} city={created.node_city} /> : null}
              </p>
              <p className="device-meta">
                <Icon name="shield" size={16} />
                {filterStatus(created.filter)}
              </p>
              <p className="device-meta">
                <Icon name="wifi" size={16} />
                {connectionLabel(created)}
              </p>
              {routeLabel(created) && (
                <p className="device-meta">
                  <Icon name="server" size={16} />
                  {routeLabel(created)}
                </p>
              )}
            </div>
          </div>
          {file && (
            <SetupPanel
              platform={platform}
              config={file.config}
              fileName={file.fileName}
              openvpn={file.openvpn}
              place={created.node_country}
            />
          )}
          <DeviceGuide platform={created.platform} connection={created.protocol ?? "wireguard"} titled splitOpen={false} />
          <Notice tone="info">
            {created.expires_at
              ? `${created.name} works until your plan ends on ${planEnd(created.expires_at)}, whether or not Volatile VPN is open. Renewing your plan keeps it connected.`
              : "This device works until your plan ends, whether or not Volatile VPN is open."}
          </Notice>
          <div className="wizard-actions">
            <button type="button" className="btn btn-primary" onClick={() => navigate("/app/devices")}>
              Done
            </button>
          </div>
        </section>
      )}
    </>
  );
}
