// Devices on the shared VPN: each one has its own key pair, made here, and
// its own session on a server. A session lasts until the plan ends and follows
// the plan when it is renewed, so a saved setup keeps working without this app.
// Connecting again with the same key keeps the same server, address and keys,
// or moves the device to a live server when its own is gone.
import { useEffect } from "react";
import type { GoTrueClient as AuthClient } from "@supabase/auth-js";
import type { IconName } from "./components/Icon";
import { type AccountDevice, type Api, ApiError } from "./lib/api";
import { countryName } from "./lib/format";
import { applySession, deviceStatus, type Platform, type StoredDevice } from "./lib/wallet";
import { type DnsFilter, generateKeyPair, supportsX25519 } from "./lib/wireguard";
import { accessToken, describeError, FriendlyError, type Plan, useApp, wallet } from "./services";

export const PLATFORM_INFO: Record<
  Platform,
  { label: string; name: string; icon: IconName; phone: boolean; steps: string[] }
> = {
  iphone: {
    label: "iPhone or iPad",
    name: "My iPhone",
    icon: "smartphone",
    phone: true,
    steps: [
      "Install WireGuard from the App Store.",
      "Open it, tap +, then choose “Create from QR code”.",
      "Scan the code and switch the tunnel on.",
    ],
  },
  android: {
    label: "Android",
    name: "My Android",
    icon: "smartphone",
    phone: true,
    steps: [
      "Install WireGuard from Google Play.",
      "Open it, tap +, then choose “Scan from QR code”.",
      "Scan the code and switch the tunnel on.",
    ],
  },
  mac: {
    label: "Mac",
    name: "My Mac",
    icon: "laptop",
    phone: false,
    steps: [
      "Install WireGuard from the Mac App Store.",
      "Click “Import tunnel(s) from file” and choose the file you downloaded.",
      "Click Activate.",
    ],
  },
  windows: {
    label: "Windows",
    name: "My PC",
    icon: "monitor",
    phone: false,
    steps: [
      "Install WireGuard from wireguard.com/install.",
      "Click “Import tunnel(s) from file” and choose the file you downloaded.",
      "Click Activate.",
    ],
  },
  linux: {
    label: "Linux",
    name: "My Linux PC",
    icon: "terminal",
    phone: false,
    steps: [
      "Install wireguard-tools with your package manager.",
      "Run sudo wg-quick up with the path to the file you downloaded.",
      "Run sudo wg-quick down with the same path to disconnect.",
    ],
  },
};

/**
 * What a new device's DNS can block, for the customer. Shield is the default:
 * it stops ads, trackers and malware across the whole device, and a site that
 * breaks is one change away on the Devices page. `short` fits the device card.
 */
export const FILTER_CHOICES: { filter: DnsFilter | null; label: string; short: string; text: string }[] = [
  { filter: "shield", label: "Shield", short: "Shield", text: "Blocks ads, trackers and malware in your apps and browser." },
  { filter: "family", label: "Family filter", short: "Family", text: "Shield, plus adult and gambling sites." },
  { filter: null, label: "No blocking", short: "Off", text: "Everything loads as it is." },
];
export const DEFAULT_FILTER: DnsFilter = "shield";

/** Blocking works by name, which leaves some things out. Said wherever Shield is offered. */
export const SHIELD_LIMITS =
  "Shield can't block ads that come from the same address as what you're watching or reading, like YouTube's, and a few trackers hidden behind a site's own address can get through. Apps and browsers that use their own DNS skip it, like a browser's secure DNS or Android's Private DNS when you've chosen a provider there.";

/** What the Family filter can't do, said wherever it's offered. */
export const FAMILY_LIMITS =
  "The Family filter can't catch every adult or gambling site, since new ones appear every day, and it can't filter what's inside big sites like search engines, social media and video sites. It also blocks the common ways around it, like other VPNs and well-known encrypted DNS services, but someone who knows how can still get past it, so use it with the device's own parental controls.";

/** The device's filter, as the customer sees it. */
export function filterLabel(filter: DnsFilter | undefined): string {
  return FILTER_CHOICES.find((c) => c.filter === (filter ?? null))?.label ?? "No blocking";
}

/** The device's filter in the middle of a sentence: "Shield", "the Family filter". */
export function filterName(filter: DnsFilter): string {
  return filter === "family" ? "the Family filter" : filterLabel(filter);
}

/** One line on what the device's DNS blocks. */
export function filterStatus(filter: DnsFilter | undefined): string {
  return filter ? `${filterLabel(filter)} is on` : "No blocking";
}

/**
 * Changes what a device's DNS blocks. Only its config's DNS line changes, so
 * nothing is sent anywhere; the device needs the new setup to use it.
 */
export function setDeviceFilter(device: StoredDevice, filter: DnsFilter | null): void {
  if ((device.filter ?? null) === filter) return;
  wallet.update((w) => ({
    ...w,
    devices: w.devices.map((d) => {
      if (d.id !== device.id) return d;
      const next: StoredDevice = { ...d, ...(d.wireguard && { config_changed: true }) };
      if (filter) next.filter = filter;
      else delete next.filter;
      return next;
    }),
  }));
}

export function isActive(d: StoredDevice, now = Date.now()): boolean {
  return !!d.wireguard && !!d.expires_at && Date.parse(d.expires_at) > now;
}

/**
 * Whether a device's saved setup works right now, as far as this browser can
 * tell: its server has it and is answering, and the device holds the latest
 * settings. Without the account's device list, by its own end date.
 */
export function isWorking(d: StoredDevice, listed: AccountDevice[] | null): boolean {
  if (d.config_changed) return false;
  const status = deviceStatus(d, listed);
  return status === "ok" || (status === "unknown" && isActive(d));
}

/** Why a device couldn't be added or renewed, for the customer. */
export function deviceError(e: unknown, country?: string | null): string {
  if (e instanceof ApiError) {
    switch (e.code) {
      case "subscription_required":
        return "Your plan isn't active yet. Choose a plan to start using the VPN.";
      case "device_limit":
        return "You've reached your plan's device limit. Remove a device you no longer use, then try again.";
      case "no_node_available":
        return country
          ? `No servers are available in ${countryName(country)} right now. Try another location, or let us pick the fastest.`
          : "No servers are available right now. Please try again in a few minutes.";
      case "key_in_use":
        return "Something went wrong creating your keys. Please try again.";
    }
  }
  return describeError(e);
}

function save(device: StoredDevice): void {
  wallet.update((w) => ({
    ...w,
    devices: w.devices.some((d) => d.id === device.id)
      ? w.devices.map((d) => (d.id === device.id ? device : d))
      : [...w.devices, device],
  }));
}

function connectBody(d: StoredDevice) {
  return { device_id: d.id, protocol: "wireguard" as const, public_key: d.public_key, ...(d.country && { country: d.country }) };
}

/**
 * Adds a device: its key pair is made and saved here before anything is sent,
 * so a lost answer can be retried with the same key (a renewal, not a second device).
 */
export async function addDevice(
  api: Api,
  auth: AuthClient,
  input: { name: string; platform: Platform; country: string | null; filter: DnsFilter | null },
  setPlan: (p: Plan) => void,
): Promise<StoredDevice> {
  if (!(await supportsX25519())) {
    throw new FriendlyError(
      "Your browser can't create the secure keys we need. Please update it, or use a recent Chrome, Edge, Firefox or Safari.",
    );
  }
  const token = await accessToken(auth);
  const pair = await generateKeyPair();
  let device: StoredDevice = {
    id: crypto.randomUUID(),
    name: input.name.trim().slice(0, 60) || PLATFORM_INFO[input.platform].name,
    platform: input.platform,
    private_key: pair.privateKey,
    public_key: pair.publicKey,
    country: input.country,
    created_at: Date.now(),
    ...(input.filter && { filter: input.filter }),
  };
  save(device);
  try {
    let session;
    try {
      session = await api.connect(token, connectBody(device));
    } catch (e) {
      if (!(e instanceof ApiError && e.code === "key_in_use")) throw e;
      // Astronomically unlikely, but the server asks for a fresh key: make one.
      const fresh = await generateKeyPair();
      device = { ...device, private_key: fresh.privateKey, public_key: fresh.publicKey };
      save(device);
      session = await api.connect(token, connectBody(device));
    }
    setPlan("active");
    device = applySession(device, session);
    save(device);
    return device;
  } catch (e) {
    if (e instanceof ApiError && e.code === "subscription_required") setPlan("none");
    // Refused outright: the device never got a session, so it shouldn't linger.
    if (e instanceof ApiError && e.status >= 400 && e.status < 500) {
      wallet.update((w) => ({ ...w, devices: w.devices.filter((d) => d.id !== device.id) }));
    }
    throw e;
  }
}

/**
 * Connects the device again with the same key: the same settings while its
 * server is live (with that server's current key), a live server when its own
 * is gone, or a new setup once its old one ended.
 */
export async function renewDevice(
  api: Api,
  auth: AuthClient,
  device: StoredDevice,
  setPlan: (p: Plan) => void,
): Promise<StoredDevice> {
  try {
    const session = await api.connect(await accessToken(auth), connectBody(device));
    setPlan("active");
    const current = wallet.get().devices.find((d) => d.id === device.id) ?? device;
    const updated = applySession(current, session);
    save(updated);
    return updated;
  } catch (e) {
    if (e instanceof ApiError && e.code === "subscription_required") setPlan("none");
    throw e;
  }
}

/** Ends the device's session on our servers, then forgets it here. */
export async function removeDevice(api: Api, auth: AuthClient, device: StoredDevice): Promise<void> {
  await api.disconnect(await accessToken(auth), device.id);
  wallet.update((w) => ({ ...w, devices: w.devices.filter((d) => d.id !== device.id) }));
}

/**
 * Brings this browser's devices in line with the account's device list: each
 * one's end date as its server has it (a renewed plan moves it), and a device
 * whose server changed its key or address gets the new settings, flagged so
 * the customer sets it up again.
 */
export async function reconcileDevices(
  api: Api,
  auth: AuthClient,
  listed: AccountDevice[],
  setPlan: (p: Plan) => void,
): Promise<void> {
  wallet.update((w) => ({
    ...w,
    devices: w.devices.map((d) => {
      const s = listed.find((x) => x.device_id === d.id);
      return s && d.wireguard && s.expires_at !== d.expires_at ? { ...d, expires_at: s.expires_at } : d;
    }),
  }));
  for (const d of wallet.get().devices) {
    if (deviceStatus(d, listed) !== "changed") continue;
    try {
      await renewDevice(api, auth, d, setPlan);
    } catch {
      // Shown on the device itself, with a way to try again.
    }
  }
}

/**
 * Keeps this browser's devices in line with the account while the app is open:
 * the device list is read on sign-in and whenever the tab comes back into view.
 */
export function useDeviceSync(): void {
  const { api, auth, setPlan, devices } = useApp();
  const { data, refresh } = devices;
  useEffect(() => {
    if (data) void reconcileDevices(api, auth, data, setPlan);
  }, [api, auth, data, setPlan]);
  useEffect(() => {
    const onVisible = () => {
      if (document.visibilityState === "visible") refresh();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => document.removeEventListener("visibilitychange", onVisible);
  }, [refresh]);
}
