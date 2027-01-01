import { describe, expect, it } from "vitest";
import type { AccountDevice, ExitView } from "../src/lib/api";
import {
  applySession,
  applyStatus,
  backupJson,
  createWalletStore,
  deviceStatus,
  mergeWallets,
  readBackup,
  readWallet,
  type StoredDevice,
  type StoredExit,
  type StoredVoucher,
  type Wallet,
} from "../src/lib/wallet";

const KEY_A = "yAnz5TF+lXXJte14tji3zlMNq+hd2rYUIgJBgB3fBmk=";
const KEY_B = "TkarxaUqeD/7mTiugZjgYLM+xwO/Ghm8/9PsGKXXewI=";
const SERVER = "hSDwCYkwp1R0i33ctD73Wg2/Og0mOBr066SpjqqbTmo=";
const PSK = "W7uMzZ6Z9OBqvTxObD2O3K/ilO0yldnn3l4R7YgTz9w=";

const voucher: StoredVoucher = {
  id: "v1",
  kid: "pip30-a",
  product: "private_ip_30d",
  days: 30,
  redeem_until: "2099-12-31",
  voucher: "AAAA",
  signature: "BBBB",
  obtained_at: 1,
};

const exit: StoredExit = {
  id: "e1",
  claim: "C".repeat(43),
  country: "GB",
  transport: "wireguard",
  private_key: KEY_A,
  public_key: KEY_B,
  valid_until: "2026-12-06",
  redeemed_at: 2,
  status: "pending",
};

const device: StoredDevice = {
  id: "0b6c1a5e-1f6e-4c1b-9b1e-5c2f0b3d4e5f",
  name: "My iPhone",
  platform: "iphone",
  private_key: KEY_A,
  public_key: KEY_B,
  country: "GB",
  created_at: 3,
};

function memoryStorage(failWrites = false): Storage {
  const data = new Map<string, string>();
  return {
    get length() {
      return data.size;
    },
    clear: () => data.clear(),
    getItem: (k) => data.get(k) ?? null,
    key: (i) => [...data.keys()][i] ?? null,
    removeItem: (k) => void data.delete(k),
    setItem: (k, v) => {
      if (failWrites) throw new DOMException("quota", "QuotaExceededError");
      data.set(k, v);
    },
  };
}

describe("the wallet", () => {
  it("writes every change through before returning, and reloads it", () => {
    const storage = memoryStorage();
    const store = createWalletStore(storage);
    let notified = 0;
    store.subscribe(() => notified++);
    const attempt = { country: "GB", transport: "wireguard" as const, private_key: KEY_A, public_key: KEY_B, started_at: 3 };
    store.update((w) => ({ ...w, vouchers: [{ ...voucher, attempt }] }));
    // Already on "disk" when update() returns: the key survives a crash mid-redemption.
    expect(JSON.parse(storage.getItem(store.storageKey)!).vouchers[0].attempt.private_key).toBe(KEY_A);
    expect(createWalletStore(storage).get().vouchers[0]).toEqual({ ...voucher, attempt });
    expect(notified).toBe(1);
    expect(store.isPersistent()).toBe(true);
  });

  it("keeps working in memory when the browser refuses storage, and says so", () => {
    const store = createWalletStore(memoryStorage(true));
    store.update((w) => ({ ...w, exits: [exit] }));
    expect(store.get().exits).toHaveLength(1);
    expect(store.isPersistent()).toBe(false);
    expect(createWalletStore(null).isPersistent()).toBe(false);
  });

  it("drops entries that are not what the app wrote", () => {
    const w = readWallet({
      vouchers: [voucher, { ...voucher, kid: "BAD" }, { ...voucher, signature: "not base64url!" }, 5],
      exits: [exit, { ...exit, claim: "short" }, { ...exit, private_key: "x" }, { ...exit, country: "gb" }],
      devices: [device, { ...device, id: "not-a-uuid" }, { ...device, platform: "toaster" }, { ...device, public_key: "x" }],
    });
    expect(w.vouchers).toEqual([voucher]);
    expect(w.exits).toEqual([exit]);
    expect(w.devices).toEqual([device]);
    expect(readWallet("junk")).toEqual({ vouchers: [], exits: [], devices: [] });
  });
});

describe("backups", () => {
  it("round-trip everything needed to use an exit", () => {
    const wallet: Wallet = {
      vouchers: [voucher],
      exits: [{ ...exit, status: "ready", wireguard: { endpoint: "203.0.113.10:51820", server_public_key: SERVER, preshared_key: PSK, address: "10.9.0.2/32", dns: "10.9.0.1" } }],
      devices: [{ ...device, node_country: "GB", node_city: "London", expires_at: "2026-11-07T00:00:00.000Z", wireguard: { endpoint: "198.51.100.12:51820", server_public_key: SERVER, preshared_key: PSK, address: "10.64.3.9/32", dns: "10.64.0.1" } }],
    };
    const text = backupJson(wallet, new Date("2026-11-06T12:00:00Z"));
    expect(JSON.parse(text)).toMatchObject({ format: "volatile-vpn-backup-v1", created_on: "2026-11-06" });
    expect(readBackup(text)).toEqual(wallet);
  });

  it("keep what an exit's DNS blocks and whether its device still needs the change, and drop a filter this app doesn't know", () => {
    const w = readWallet({
      vouchers: [],
      exits: [
        { ...exit, filter: "shield", filter_changed: true, delivered: true },
        { ...exit, id: "e2", claim: "D".repeat(43), filter: "everything", filter_changed: "yes" },
      ],
      devices: [],
    });
    expect(w.exits[0]).toMatchObject({ filter: "shield", filter_changed: true, delivered: true });
    expect(w.exits[1]).not.toHaveProperty("filter");
    expect(w.exits[1]).not.toHaveProperty("filter_changed");
    expect(readBackup(backupJson(w))).toEqual(w);
  });

  it("keep the device a Dedicated IP is on, through a status update and a backup, and drop one this app doesn't know", () => {
    const w = readWallet({
      vouchers: [],
      exits: [
        { ...exit, platform: "android" },
        { ...exit, id: "e2", claim: "D".repeat(43), platform: "toaster" },
      ],
      devices: [],
    });
    expect(w.exits[0].platform).toBe("android");
    expect(w.exits[1]).not.toHaveProperty("platform");
    expect(readBackup(backupJson(w))).toEqual(w);
    const view: ExitView = { status: "provisioning", country_code: "GB", transport: "wireguard", valid_until: "2026-12-06", wireguard: null, relay: null };
    expect(applyStatus(w.exits[0], view, 10).platform).toBe("android");
  });

  it("merge without duplicates or replacements", () => {
    const current: Wallet = { vouchers: [voucher], exits: [exit], devices: [device] };
    const other = { ...device, id: "1c7d2b6f-2a7f-4d2c-8c2f-6d3a1c4e5f60", name: "My Mac", platform: "mac" as const };
    const incoming: Wallet = {
      vouchers: [{ ...voucher, id: "other-id" }, { ...voucher, id: "v2", signature: "CCCC" }],
      exits: [{ ...exit, status: "ready" }, { ...exit, id: "e2", claim: "D".repeat(43) }],
      devices: [{ ...device, name: "Renamed" }, other],
    };
    const { wallet, added } = mergeWallets(current, incoming);
    expect(added).toBe(3);
    expect(wallet.devices.map((d) => d.name)).toEqual(["My iPhone", "My Mac"]);
    expect(wallet.vouchers.map((v) => v.id)).toEqual(["v1", "v2"]);
    expect(wallet.exits.map((e) => [e.id, e.status])).toEqual([["e1", "pending"], ["e2", "pending"]]);
  });

  it("refuse files that are not backups", () => {
    expect(() => readBackup("{}")).toThrow(/not a Volatile VPN backup/);
    expect(() => readBackup("not json")).toThrow(/not a Volatile VPN backup/);
  });
});

describe("status updates", () => {
  const settings = { endpoint: "203.0.113.10:51820", server_public_key: SERVER, preshared_key: PSK, address: "10.9.0.2/32", dns: "10.9.0.1" };
  const relay = { port: 53017, entries: [{ id: "fra-1", country_code: "DE", city: "Frankfurt", host: "203.0.113.10" }] };
  const view = (status: ExitView["status"], wg = settings, r: ExitView["relay"] = null): ExitView => ({
    status,
    country_code: "GB",
    transport: "wireguard",
    valid_until: "2026-12-06",
    wireguard: status === "ready" ? wg : null,
    relay: status === "ready" ? r : null,
  });

  it("keep the ways in a ready answer gives, through a rebuild, and drop them when one has none", () => {
    const ready = applyStatus(exit, view("ready", settings, relay), 10);
    expect(ready.relay).toEqual(relay);
    expect(applyStatus(ready, view("provisioning"), 11).relay).toEqual(relay);
    expect(applyStatus(ready, view("ready"), 12)).not.toHaveProperty("relay");
  });

  it("leave a Dedicated IP set up before ways in on its direct setup, until its owner chooses", () => {
    const old = applyStatus({ ...exit, status: "ready", wireguard: settings, delivered: true }, view("ready", settings, relay), 10);
    expect(old).toMatchObject({ way_in: "direct", delivered_endpoint: "203.0.113.10:51820" });
    const fresh = applyStatus(exit, view("ready", settings, relay), 10);
    expect(fresh).not.toHaveProperty("way_in");
    expect(fresh).not.toHaveProperty("delivered_endpoint");
  });

  it("keep the way in through a backup, and drop what this app doesn't know", () => {
    const w = readWallet({
      vouchers: [],
      exits: [
        { ...exit, relay, way_in: "fra-1", delivered_endpoint: "203.0.113.10:53017" },
        { ...exit, id: "e2", claim: "D".repeat(43), relay: { port: 80, entries: [] }, way_in: "Not a server!", delivered_endpoint: "x" },
      ],
      devices: [],
    });
    expect(w.exits[0]).toMatchObject({ relay, way_in: "fra-1", delivered_endpoint: "203.0.113.10:53017" });
    for (const k of ["relay", "way_in", "delivered_endpoint"]) expect(w.exits[1]).not.toHaveProperty(k);
    expect(readBackup(backupJson(w))).toEqual(w);
  });

  it("store the ready settings, keep them through a rebuild, and flag new keys", () => {
    const ready = applyStatus(exit, view("ready"), 10);
    expect(ready).toMatchObject({ status: "ready", wireguard: settings, checked_at: 10 });
    expect(ready.config_changed).toBeUndefined();
    const rebuilding = applyStatus(ready, view("provisioning"), 11);
    expect(rebuilding).toMatchObject({ status: "provisioning", wireguard: settings });
    const rebuilt = applyStatus(rebuilding, view("ready", { ...settings, server_public_key: KEY_B, preshared_key: KEY_A }), 12);
    expect(rebuilt.config_changed).toBe(true);
    expect(rebuilt.wireguard?.server_public_key).toBe(KEY_B);
  });
});

describe("devices", () => {
  const settings = { endpoint: "198.51.100.12:51820", server_public_key: SERVER, preshared_key: PSK, address: "10.64.3.9/32", dns: "10.64.0.1" };
  const session = (wg = settings) => ({
    expires_at: "2026-11-07T00:00:00.000Z",
    renewed: false,
    node: { id: "gb-2", country_code: "GB", city: "London" },
    wireguard: wg,
  });

  it("take a session's server and settings, and flag a new server or new keys", () => {
    const first = applySession(device, session());
    expect(first).toMatchObject({ node_country: "GB", node_city: "London", wireguard: settings });
    expect(first.config_changed).toBeUndefined();
    expect(applySession(first, session()).config_changed).toBeUndefined();
    expect(applySession(first, session({ ...settings, address: "10.64.9.9/32" })).config_changed).toBe(true);
    expect(applySession(first, session({ ...settings, server_public_key: KEY_A })).config_changed).toBe(true);
  });

  it("remember what their DNS blocks, through a new session and a backup, and drop a filter this app doesn't know", () => {
    const w = readWallet({
      vouchers: [],
      exits: [],
      devices: [
        { ...device, filter: "shield" },
        { ...device, id: "7f1b6c2e-3a4d-4e5f-8a9b-0c1d2e3f4a5b", filter: "everything" },
        { ...device, id: "2c9d4e6f-8a1b-4c3d-9e5f-7a6b5c4d3e2f", filter: "family" },
      ],
    });
    expect(w.devices[0].filter).toBe("shield");
    expect(w.devices[1]).not.toHaveProperty("filter");
    expect(w.devices[2].filter).toBe("family");
    const set = applySession(w.devices[0], session());
    expect(set.filter).toBe("shield");
    const wallet: Wallet = { vouchers: [], exits: [], devices: [set] };
    expect(readBackup(backupJson(wallet))).toEqual(wallet);
  });

  it("keep a blocked-network device's token through a backup, without WireGuard keys, and drop a malformed one", () => {
    const ovpn = {
      remote: "198.51.100.11",
      port: 443,
      server_fingerprint: Array(32).fill("AB").join(":"),
      username: "t_0123456789abcdef0123456789abcdef",
      password: "sample_secret_0123456789abcdefghijklmnopqrs",
    };
    const openvpnDevice: StoredDevice = { id: "3d5f7a9b-1c2e-4f60-8a71-92b3c4d5e6f7", name: "My Android", platform: "android",
      protocol: "openvpn", country: null, created_at: 4, openvpn: ovpn, filter: "shield" };
    const unfinished: StoredDevice = { ...openvpnDevice, id: "4e6a8b0c-2d3f-4a51-9b82-a3c4d5e6f708" };
    delete unfinished.openvpn;
    const wallet: Wallet = { vouchers: [], exits: [], devices: [openvpnDevice, unfinished] };
    expect(readBackup(backupJson(wallet))).toEqual(wallet);
    const w = readWallet({
      vouchers: [],
      exits: [],
      devices: [
        // A WireGuard device needs its keys...
        { ...device, id: "5f7b9c1d-3e4a-4b62-8c93-b4d5e6f70819", private_key: undefined },
        // ...and a token that isn't one is left out, the device kept to set up again.
        { ...openvpnDevice, openvpn: { ...ovpn, password: "x\nup /bin/sh" } },
      ],
    });
    expect(w.devices).toHaveLength(1);
    expect(w.devices[0]).not.toHaveProperty("openvpn");
    expect(w.devices[0]).not.toHaveProperty("private_key");
  });

  it("keep a Double VPN device's choice and entry through a session and a backup, and flag a new entry", () => {
    const routed = { ...settings, endpoint: "198.51.100.20:52004", mtu: 1340 };
    const viaDE = { ...session(routed), entry: { id: "de-1", country_code: "DE", city: "Frankfurt" } };
    const doubleDevice: StoredDevice = { ...device, double_vpn: true };
    const set = applySession(doubleDevice, viaDE);
    expect(set).toMatchObject({ double_vpn: true, entry_country: "DE", entry_city: "Frankfurt", wireguard: { mtu: 1340 } });
    const wallet: Wallet = { vouchers: [], exits: [], devices: [set] };
    expect(readBackup(backupJson(wallet))).toEqual(wallet);
    // Another entry is another endpoint: the device needs its new setup. Same address and keys.
    const viaFR = { ...session({ ...routed, endpoint: "198.51.100.30:52004" }), entry: { id: "fr-1", country_code: "FR", city: "Paris" } };
    const moved = applySession(set, viaFR);
    expect(moved).toMatchObject({ entry_country: "FR", entry_city: "Paris", config_changed: true });
    // A malformed MTU is dropped with the settings it came in; an OpenVPN device can't be on Double VPN.
    const w = readWallet({ vouchers: [], exits: [], devices: [
      { ...set, wireguard: { ...routed, mtu: 9000 } },
      { ...device, id: "6a8c0e2f-4b5d-4c73-9da4-c5e6f708192a", protocol: "openvpn", double_vpn: true, entry_country: "DE" },
    ] });
    expect(w.devices[0].wireguard).not.toHaveProperty("mtu");
    expect(w.devices[1]).not.toHaveProperty("double_vpn");
    expect(w.devices[1]).not.toHaveProperty("entry_country");
  });

  it("count a Double VPN route as offline when either of its servers is", () => {
    const routed = { ...settings, endpoint: "198.51.100.20:52004", mtu: 1340 };
    const set = applySession({ ...device, double_vpn: true }, { ...session(routed), entry: { id: "de-1", country_code: "DE", city: "Frankfurt" } });
    const listed = (exit: boolean, entry: boolean): AccountDevice[] => [{
      device_id: device.id,
      protocol: "wireguard",
      expires_at: "2027-01-29T00:00:00.000Z",
      node: { id: "gb-2", country_code: "GB", city: "London", online: exit },
      entry: { id: "de-1", country_code: "DE", city: "Frankfurt", online: entry },
      wireguard: { endpoint: routed.endpoint, server_public_key: SERVER, address: settings.address },
      openvpn: null,
    }];
    expect(deviceStatus(set, listed(true, true))).toBe("ok");
    expect(deviceStatus(set, listed(true, false))).toBe("offline");
    expect(deviceStatus(set, listed(false, true))).toBe("offline");
  });

  it("stand with their server as the account's device list shows it", () => {
    const set = applySession(device, session());
    const listed = (over: Partial<AccountDevice> = {}): AccountDevice[] => [{
      device_id: device.id,
      protocol: "wireguard",
      expires_at: "2027-01-29T00:00:00.000Z",
      node: { id: "gb-2", country_code: "GB", city: "London", online: true },
      wireguard: { endpoint: settings.endpoint, server_public_key: SERVER, address: settings.address },
      ...over,
    }];
    expect(deviceStatus(set, listed())).toBe("ok");
    // The server restarted with a new key, or the device holds an old address: it needs the new setup.
    expect(deviceStatus(set, listed({ wireguard: { endpoint: settings.endpoint, server_public_key: KEY_A, address: settings.address } })))
      .toBe("changed");
    expect(deviceStatus(set, listed({ wireguard: { endpoint: settings.endpoint, server_public_key: SERVER, address: "10.64.9.9/32" } })))
      .toBe("changed");
    expect(deviceStatus(set, listed({ node: { id: "gb-2", country_code: "GB", city: "London", online: false } }))).toBe("offline");
    // Gone from the account: its plan ended, or it was removed elsewhere.
    expect(deviceStatus(set, [])).toBe("ended");
    expect(deviceStatus(set, listed({ device_id: crypto.randomUUID() }))).toBe("ended");
    // Without the list, or before its setup finished, there's nothing to compare.
    expect(deviceStatus(set, null)).toBe("unknown");
    expect(deviceStatus(device, listed())).toBe("unknown");
  });
});
