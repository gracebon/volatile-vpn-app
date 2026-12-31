// The kill switch and split tunnelling steps: one guide for every device, in
// the app its connection uses, honest about what each device can't do.
import { describe, expect, it } from "vitest";
import {
  DEVICE_GUIDES,
  type DeviceGuide,
  deviceGuide,
  GUIDE_FEATURE,
  GUIDE_INTRO,
  GUIDE_TITLE,
  type GuideConnection,
  guessPlatform,
  KILL_SWITCH_FAQ,
  SPLIT_LEAD,
  SPLIT_TUNNEL_FAQ,
  SPLIT_WARNING,
} from "../src/lib/deviceGuides";
import { renderOvpn } from "../src/lib/openvpn";
import { PLATFORMS } from "../src/lib/wallet";
import { renderConfig } from "../src/lib/wireguard";

const CONNECTIONS: GuideConnection[] = ["wireguard", "openvpn"];
const every = CONNECTIONS.flatMap((c) => PLATFORMS.map((p) => ({ c, p, guide: deviceGuide(p, c) })));
const words = (g: DeviceGuide) =>
  [g.killSwitch.lead, ...g.killSwitch.steps, ...g.killSwitch.notes, ...g.split.map((s) => `${s.title} ${s.text}`), g.again].join(
    "\n",
  );
const ALL = JSON.stringify([DEVICE_GUIDES, GUIDE_TITLE, GUIDE_INTRO, SPLIT_LEAD, SPLIT_WARNING, GUIDE_FEATURE, KILL_SWITCH_FAQ, SPLIT_TUNNEL_FAQ]);

describe("device guides", () => {
  it("cover every platform in both connections", () => {
    expect(every).toHaveLength(10);
    for (const { c, p, guide } of every) {
      expect(guide, `${c} ${p}`).toBe(DEVICE_GUIDES[c][p]);
      expect(guide.app).not.toBe("");
      expect(guide.killSwitch.lead).not.toBe("");
      expect(guide.killSwitch.steps.length + guide.killSwitch.notes.length).toBeGreaterThan(0);
      expect(guide.split.map((s) => s.title)).toContain("Apps");
      expect(guide.again).not.toBe("");
      for (const line of [guide.killSwitch.lead, ...guide.killSwitch.steps, ...guide.killSwitch.notes, guide.again]) {
        expect(line).toMatch(/^[A-Z].*\.$/);
      }
    }
  });

  it("give steps everywhere the app has a setting, and say so plainly where it has none", () => {
    for (const { c, p, guide } of every) {
      if (c === "openvpn" && p === "linux") {
        expect(guide.killSwitch.steps).toEqual([]);
        expect(guide.killSwitch.lead).toMatch(/^OpenVPN has no kill switch setting\./);
        // OpenVPN runs its DNS down step even when persist-tun keeps the tunnel.
        expect(guide.killSwitch.notes[0]).toContain("hands DNS back to your computer");
      } else {
        expect(guide.killSwitch.steps.length, `${c} ${p}`).toBeGreaterThanOrEqual(2);
      }
    }
    for (const p of ["iphone", "mac"] as const) {
      expect(deviceGuide(p).killSwitch.lead).toMatch(/has no kill switch\. On-Demand is the closest/);
    }
  });

  it("send WireGuard devices to WireGuard's settings, and blocked-network devices to OpenVPN's", () => {
    expect(deviceGuide("android")).toBe(DEVICE_GUIDES.wireguard.android);
    for (const p of PLATFORMS) {
      const wg = deviceGuide(p, "wireguard");
      const ovpn = deviceGuide(p, "openvpn");
      expect(wg.app).toBe(p === "linux" ? "wg-quick" : "WireGuard");
      expect(ovpn.app).toBe(p === "linux" ? "OpenVPN" : "OpenVPN Connect");
      expect(words(wg)).not.toMatch(/OpenVPN|Seamless Tunnel|net_gateway/);
      expect(words(ovpn)).not.toMatch(/On-Demand|untunneled|Exclude private IPs|Allowed ?IPs|wg-quick/);
      if (p !== "linux") expect(ovpn.killSwitch.steps.join(" ")).toMatch(/turn on Seamless Tunnel/i);
    }
  });

  it("name each setting exactly as the app shows it", () => {
    const steps = (p: (typeof PLATFORMS)[number], c: GuideConnection = "wireguard") => deviceGuide(p, c).killSwitch.steps.join(" ");
    expect(steps("iphone")).toContain("Under On-Demand Activation, turn on Wi-Fi and Cellular");
    expect(steps("mac")).toContain("tick Ethernet and Wi-Fi next to On-Demand");
    expect(steps("windows")).toContain("Block untunneled traffic (kill-switch)");
    for (const c of CONNECTIONS) {
      expect(steps("android", c)).toContain("Turn on Always-on VPN, then Block connections without VPN");
    }
    expect(deviceGuide("android").split[0].text).toContain("Tap All Applications, tick the apps under Exclude");
    expect(steps("mac", "openvpn")).toContain("Launch Options and Connect on Launch");
    expect(steps("windows", "openvpn")).toContain("set Launch Options to Restore connection");
    expect(deviceGuide("android", "openvpn").split[1].text).toContain("Allow LAN Access");
  });

  it("say plainly which devices can't leave apps out", () => {
    for (const { c, p, guide } of every) {
      const apps = guide.split.find((s) => s.title === "Apps")!;
      if (c === "wireguard" && p === "android") expect(apps.text).toContain("tick the apps under Exclude");
      else expect(apps.text, `${c} ${p}`).toMatch(/can't leave chosen apps out/);
      if (p === "iphone") expect(apps.text).toContain("only on devices an organisation manages");
    }
    // Leaving apps out and Android's kill switch don't mix, and the guide says so.
    expect(deviceGuide("android").split[0].text).toContain("can't connect while Block connections without VPN is on");
  });

  it("warn that whatever is left out is outside our protection, Shield included", () => {
    expect(SPLIT_WARNING).toContain("outside our protection");
    expect(SPLIT_WARNING).toContain("Shield and the Family filter don't cover it");
    expect(SPLIT_TUNNEL_FAQ.a).toContain("Shield and the Family filter don't cover it");
  });

  it("never say we change the device's settings: the device does", () => {
    expect(ALL).not.toMatch(/\bwe(?:'ll| will)? (?:turn|switch|block|set|change|enable|keep|stop|protect)\b/i);
    expect(ALL).not.toMatch(/\bour (?:app|kill switch)\b/i);
    expect(GUIDE_INTRO).toContain("not on our servers");
  });

  it("start a Dedicated IP's steps on this browser's platform, which the customer can change", () => {
    const UA = {
      iphone: "Mozilla/5.0 (iPhone; CPU iPhone OS 18_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.2 Mobile/15E148 Safari/604.1",
      // An iPad asking for desktop sites.
      ipad: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.2 Safari/605.1.15",
      android: "Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36",
      windows: "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
      linux: "Mozilla/5.0 (X11; Linux x86_64; rv:133.0) Gecko/20100101 Firefox/133.0",
      chromebook: "Mozilla/5.0 (X11; CrOS x86_64 14541.0.0) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
    };
    expect(guessPlatform(UA.iphone, 5)).toBe("iphone");
    expect(guessPlatform(UA.ipad, 5)).toBe("iphone");
    expect(guessPlatform(UA.ipad, 0)).toBe("mac");
    expect(guessPlatform(UA.android, 5)).toBe("android");
    expect(guessPlatform(UA.windows)).toBe("windows");
    expect(guessPlatform(UA.linux)).toBe("linux");
    expect(guessPlatform(UA.chromebook)).toBe("android");
    expect(guessPlatform("")).toBe("windows");
  });

  it("have no long dashes", () => {
    expect(ALL).not.toMatch(/[–—]/);
  });

  it("keep the feature title short for the plan list", () => {
    expect(GUIDE_FEATURE.title.length).toBeLessThanOrEqual(24);
  });

  it("give file lines that the apps read", () => {
    for (const p of PLATFORMS) {
      for (const s of deviceGuide(p, "openvpn").split) {
        for (const line of s.code?.split("\n") ?? []) {
          // OpenVPN 2 and 3 both read a route to net_gateway as "leave this out".
          expect(line).toMatch(/^route (\d{1,3}\.){3}\d{1,3} 255\.(\d{1,3}\.){2}\d{1,3} net_gateway$/);
        }
      }
    }
    const lines = deviceGuide("linux").killSwitch.code!.split("\n");
    expect(lines).toHaveLength(4);
    expect(lines.filter((l) => l.startsWith("PostUp = iptables -I OUTPUT"))).toHaveLength(1);
    expect(lines.filter((l) => l.startsWith("PostUp = ip6tables -I OUTPUT"))).toHaveLength(1);
    expect(lines.filter((l) => l.startsWith("PreDown = iptables -D OUTPUT"))).toHaveLength(1);
    expect(lines.filter((l) => l.startsWith("PreDown = ip6tables -D OUTPUT"))).toHaveLength(1);
    for (const l of lines) expect(l).toMatch(/ ! -o %i -m mark ! --mark \$\(wg show %i fwmark\) -m addrtype ! --dst-type LOCAL -j REJECT$/);
  });

  // What the guides promise depends on our setup files staying as they are.
  // Dedicated IPs use the same WireGuard file, so the same steps fit them.
  it("match the setup files they describe", () => {
    const wg = renderConfig("W7uMzZ6Z9OBqvTxObD2O3K/ilO0yldnn3l4R7YgTz9w=", {
      endpoint: "203.0.113.10:51820",
      server_public_key: "hSDwCYkwp1R0i33ctD73Wg2/Og0mOBr066SpjqqbTmo=",
      preshared_key: "W7uMzZ6Z9OBqvTxObD2O3K/ilO0yldnn3l4R7YgTz9w=",
      address: "10.64.0.2/32",
      dns: "10.64.0.1",
    });
    // WireGuard for Windows turns its kill switch on for one peer with a /0;
    // wg-quick's kill switch lines rely on the fwmark a /0 gives the tunnel.
    expect(wg.match(/^\[Peer\]$/gm)).toHaveLength(1);
    expect(wg).toContain("AllowedIPs = 0.0.0.0/0, ::/0");
    // OpenVPN keeps the tunnel up while it reconnects.
    const ovpn = renderOvpn({
      remote: "203.0.113.10",
      port: 443,
      server_fingerprint: Array(32).fill("AB").join(":"),
      username: "t_0123456789abcdef",
      password: "secret-0123456789abcdef",
    });
    expect(ovpn.split("\n")).toContain("persist-tun");
  });
});
