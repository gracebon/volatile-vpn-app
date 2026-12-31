// Kill switch and split tunnelling, in the apps our customers use. Both are
// the device's own settings, or its VPN app's: we say where they are and what
// they do, and the device does the rest. Each setting is named exactly as the
// app shows it. Checked on 31 December 2026 against:
//
// - WireGuard for Android, its source (git.zx2c4.com/wireguard-android):
//   strings.xml ("All Applications", "Exclude", "Exclude private IPs"), and
//   TunnelManager.restoreState, which Always-on VPN calls: it switches back on
//   the tunnels that were on.
// - WireGuard for iPhone, iPad and Mac, its source (git.zx2c4.com/wireguard-apple,
//   unchanged since February 2023): Localizable.strings ("On-Demand Activation",
//   "Cellular", "Wi-Fi", "Ethernet", "Exclude private IPs"). It has no kill switch.
// - WireGuard for Windows: docs/netquirk.md ("Firewall Considerations for /0
//   Allowed IPs": one peer with a /0 turns the kill switch on, and it blocks
//   everything else, the local network included) and ui/editdialog.go.
// - wg-quick: man wg-quick, EXAMPLES, the kill switch lines (IPv4 only there;
//   it says to add matching ip6tables lines for IPv6).
// - Android: developer.android.com/develop/connectivity/vpn, "Blocked
//   connections": with Block connections without VPN on, apps left out of the
//   VPN lose their connection. mullvad.net/blog/android-leaks-connectivity-check-traffic:
//   Android's own connection checks still go outside the VPN.
// - Apple: support.apple.com/guide/deployment/depae3d361d0: per-app VPN on
//   iPhone and iPad needs device management.
// - OpenVPN Connect: openvpn.net/connect-docs/ app-settings-ios, -android,
//   -macos and -windows ("Seamless Tunnel", "Launch Options", "Connect on
//   Launch", "Allow LAN Access", "Battery Saver"), the Always-on VPN tutorial,
//   and the Android FAQ (Battery Saver with Seamless Tunnel).
// - OpenVPN 3, OpenVPN Connect's core (tun/client/tunprop.hpp), and OpenVPN's
//   manual: a `route ... net_gateway` line keeps that address outside the
//   tunnel. The manual's --persist-tun keeps the tunnel, and its routes, up
//   while OpenVPN reconnects. But OpenVPN 2.7's do_close_tun (init.c, the
//   same in 2.7.0 and master) runs the DNS down step before it checks
//   persist-tun, so DNS goes back to the computer's own until it reconnects.
import type { Platform } from "./wallet";

/** How a device connects: WireGuard, or OpenVPN in blocked-network mode. */
export type GuideConnection = "wireguard" | "openvpn";

/** One kind of thing a device can keep outside the VPN, or a plain "it can't". */
export interface SplitItem {
  title: string;
  text: string;
  /** Lines to add to the setup file, shown as code. */
  code?: string;
}

export interface DeviceGuide {
  /** The app the settings are in, as the customer knows it. */
  app: string;
  killSwitch: {
    /** What this device can do, in one or two sentences. */
    lead: string;
    /** Numbered steps; none where the app has no setting for it. */
    steps: string[];
    /** Lines the steps add to the setup file, shown after them. */
    code?: string;
    notes: string[];
  };
  split: SplitItem[];
  /** What a new setup (a new code or file) needs again. */
  again: string;
}

export const GUIDE_TITLE = "Kill switch and split tunnelling";

export const GUIDE_INTRO =
  "These are settings on your device and in its VPN app, not on our servers. Here's where to find them.";

export const SPLIT_LEAD = "Keep chosen apps or sites outside the VPN.";

/** Said wherever split tunnelling is: what's left out isn't ours to protect. */
export const SPLIT_WARNING =
  "Anything you leave out uses your normal connection, outside our protection, so Shield and the Family filter don't cover it either.";

/** For the landing page's list of what every plan includes. */
export const GUIDE_FEATURE = {
  title: "Kill switch help",
  text: "Steps for your device's own kill switch, and for keeping chosen apps or sites outside the VPN, where your device allows it.",
};

export const KILL_SWITCH_FAQ = {
  q: "Is there a kill switch?",
  a: "It depends on your device, since the kill switch is part of your device or its VPN app, not our servers. On Android, turn on Always-on VPN and Block connections without VPN. WireGuard for Windows turns its own kill switch on for our setups. In blocked-network mode, OpenVPN Connect's Seamless Tunnel blocks the internet while it reconnects. WireGuard on iPhone, iPad and Mac has no kill switch, so turn on On-Demand there: it switches the tunnel back on whenever you're online. Each device's steps are on your Devices page.",
};

export const SPLIT_TUNNEL_FAQ = {
  q: "Can I keep some apps or sites outside the VPN?",
  a: "Yes, where your device allows it. On Android, the WireGuard app can leave chosen apps out. iPhone and iPad can't, as Apple allows that only on devices an organisation manages, and WireGuard on Mac, Windows and Linux and OpenVPN Connect don't offer it. On every device, you can leave out chosen addresses, such as your home network so you can reach a printer. Anything you leave out uses your normal connection, outside our protection, so Shield and the Family filter don't cover it. Each device's steps are on your Devices page.",
};

// wg-quick's kill switch from its manual, with the IPv6 lines it asks for:
// our setups send IPv6 into the tunnel too.
const WG_QUICK_KILL_SWITCH = [
  "PostUp = iptables -I OUTPUT ! -o %i -m mark ! --mark $(wg show %i fwmark) -m addrtype ! --dst-type LOCAL -j REJECT",
  "PostUp = ip6tables -I OUTPUT ! -o %i -m mark ! --mark $(wg show %i fwmark) -m addrtype ! --dst-type LOCAL -j REJECT",
  "PreDown = iptables -D OUTPUT ! -o %i -m mark ! --mark $(wg show %i fwmark) -m addrtype ! --dst-type LOCAL -j REJECT",
  "PreDown = ip6tables -D OUTPUT ! -o %i -m mark ! --mark $(wg show %i fwmark) -m addrtype ! --dst-type LOCAL -j REJECT",
].join("\n");

// A home network and one site, the second from the addresses kept for examples.
const OPENVPN_ROUTES = ["route 192.168.1.0 255.255.255.0 net_gateway", "route 203.0.113.5 255.255.255.255 net_gateway"].join(
  "\n",
);

const NO_APPS_ON_APPLE = "iPhone and iPad can't leave chosen apps out of a VPN. Apple allows that only on devices an organisation manages.";

const ON_DEMAND_NOTE =
  "While the tunnel is on, your traffic stops if our server stops answering, rather than going around the VPN. While it's off, apps connect without it.";

const SOME_PHONES = "Some phones name these settings a little differently.";

const OPENVPN_CONNECT_NOTE = "It doesn't block anything after you disconnect: apps then connect without the VPN.";

const OPENVPN_SITES: SplitItem = {
  title: "Sites",
  text: "Advanced: before you import the file, add a route line for each address to leave out, like these for a home network and for one site.",
  code: OPENVPN_ROUTES,
};

const OPENVPN_AGAIN = "Seamless Tunnel stays on for every file. Route lines need adding again to any new file you download.";

export const DEVICE_GUIDES: Record<GuideConnection, Record<Platform, DeviceGuide>> = {
  wireguard: {
    iphone: {
      app: "WireGuard",
      killSwitch: {
        lead: "WireGuard on iPhone and iPad has no kill switch. On-Demand is the closest: it switches the tunnel back on by itself whenever you're online.",
        steps: [
          "Open WireGuard and tap your tunnel.",
          "Tap Edit. Under On-Demand Activation, turn on Wi-Fi and Cellular.",
          "Tap Save.",
        ],
        notes: [ON_DEMAND_NOTE],
      },
      split: [
        { title: "Apps", text: NO_APPS_ON_APPLE },
        {
          title: "Home network",
          text: "To reach a printer or TV at home, tap your tunnel, then Edit, turn on Exclude private IPs, and tap Save.",
        },
        {
          title: "Sites",
          text: "Advanced: in the same place, change Allowed IPs to list only the addresses that should use the VPN. Anything left off goes around it.",
        },
      ],
      again: "After you import a new setup, set these again for the new tunnel.",
    },
    android: {
      app: "WireGuard",
      killSwitch: {
        lead: "Android has its own kill switch: Block connections without VPN.",
        steps: [
          "Switch your tunnel on in WireGuard. Always-on VPN brings back the tunnel that was last on.",
          "Open Settings, then Network & internet (or Connections), then VPN.",
          "Tap the gear next to WireGuard. Turn on Always-on VPN, then Block connections without VPN.",
        ],
        notes: [SOME_PHONES, "Android's own connection checks can still go outside the VPN when it joins a network."],
      },
      split: [
        {
          title: "Apps",
          text: "In WireGuard, tap your tunnel, then the pencil. Tap All Applications, tick the apps under Exclude, tap Exclude, then the save icon. Apps you leave out can't connect while Block connections without VPN is on.",
        },
        { title: "Home network", text: "On the same screen, tick Exclude private IPs to reach a printer or TV at home." },
        {
          title: "Sites",
          text: "Advanced: on the same screen, change Allowed IPs to list only the addresses that should use the VPN. Anything left off goes around it.",
        },
      ],
      again: "After you import a new setup, switch the new tunnel on and set these again for it.",
    },
    mac: {
      app: "WireGuard",
      killSwitch: {
        lead: "WireGuard for Mac has no kill switch. On-Demand is the closest: it switches the tunnel back on by itself whenever you're online.",
        steps: ["Open WireGuard and select your tunnel.", "Click Edit, then tick Ethernet and Wi-Fi next to On-Demand.", "Click Save."],
        notes: [ON_DEMAND_NOTE],
      },
      split: [
        { title: "Apps", text: "WireGuard for Mac can't leave chosen apps out." },
        { title: "Home network", text: "To reach a printer or TV at home, click Edit, tick Exclude private IPs, and click Save." },
        {
          title: "Sites",
          text: "Advanced: in the same place, change the AllowedIPs line to list only the addresses that should use the VPN. Anything left off goes around it.",
        },
      ],
      again: "After you import a new setup, set these again for the new tunnel.",
    },
    windows: {
      app: "WireGuard",
      killSwitch: {
        lead: "WireGuard for Windows turns its kill switch on by itself for setups like ours, which send all your traffic through the VPN.",
        steps: [
          "Open WireGuard and select your tunnel.",
          "Click Edit, and check that Block untunneled traffic (kill-switch) is ticked.",
          "Click Save if you changed anything.",
        ],
        notes: ["It works while the tunnel is active. It also stops this PC reaching other devices at home, like a printer."],
      },
      split: [
        { title: "Apps", text: "WireGuard for Windows can't leave chosen apps out." },
        {
          title: "Home network",
          text: "The kill switch blocks it. To reach a printer or TV at home, untick Block untunneled traffic, which turns the kill switch off.",
        },
        {
          title: "Sites",
          text: "Advanced: with the kill switch off, change the AllowedIPs line to list only the addresses that should use the VPN.",
        },
      ],
      again: "After you import a new setup, check these again for the new tunnel.",
    },
    linux: {
      app: "wg-quick",
      killSwitch: {
        lead: "While the tunnel is up, wg-quick sends everything except your local network through it. If our server stops answering, that traffic stops rather than going around the VPN.",
        steps: [
          "For a stricter kill switch, open the file you downloaded in a text editor.",
          "Under [Interface], add the lines below, from man wg-quick with IPv6 added. They need iptables.",
          "Run sudo wg-quick down, then up, with the file.",
        ],
        code: WG_QUICK_KILL_SWITCH,
        notes: ["After sudo wg-quick down, traffic goes out normally again."],
      },
      split: [
        { title: "Apps", text: "wg-quick can't leave chosen apps out." },
        {
          title: "Home network",
          text: "It already stays outside the VPN, unless you add the kill switch lines, which block it.",
        },
        {
          title: "Sites",
          text: "Advanced: change the AllowedIPs line in the file to list only the addresses that should use the VPN.",
        },
      ],
      again: "Lines you add to the file need adding again to any new file you download.",
    },
  },
  openvpn: {
    iphone: {
      app: "OpenVPN Connect",
      killSwitch: {
        lead: "OpenVPN Connect's Seamless Tunnel blocks the internet while the app reconnects, for example when you move from Wi-Fi to mobile data.",
        steps: ["Open OpenVPN Connect and tap the menu.", "Tap Settings.", "Turn on Seamless Tunnel."],
        notes: [OPENVPN_CONNECT_NOTE],
      },
      split: [{ title: "Apps", text: NO_APPS_ON_APPLE }, OPENVPN_SITES],
      again: OPENVPN_AGAIN,
    },
    android: {
      app: "OpenVPN Connect",
      killSwitch: {
        lead: "Android has its own kill switch, Block connections without VPN, and OpenVPN Connect's Seamless Tunnel covers the moments it reconnects.",
        steps: [
          "In OpenVPN Connect, tap the menu, then Settings, and turn on Seamless Tunnel.",
          "Open Android's Settings, then Network & internet (or Connections), then VPN.",
          "Tap the gear next to OpenVPN Connect. Turn on Always-on VPN, then Block connections without VPN.",
        ],
        notes: [
          SOME_PHONES,
          "With Battery Saver on in OpenVPN Connect as well, apps can't reach the internet while the screen is off.",
        ],
      },
      split: [
        {
          title: "Apps",
          text: "OpenVPN Connect can't leave chosen apps out. The Standard connection can: WireGuard on Android lets you exclude apps.",
        },
        {
          title: "Home network",
          text: "In OpenVPN Connect's Settings, under Advanced, turn on Allow LAN Access to reach a printer or TV at home.",
        },
        OPENVPN_SITES,
      ],
      again: OPENVPN_AGAIN,
    },
    mac: {
      app: "OpenVPN Connect",
      killSwitch: {
        lead: "OpenVPN Connect's Seamless Tunnel blocks the internet while the app reconnects, for example when your Mac changes network.",
        steps: [
          "Open OpenVPN Connect, click the menu, then Settings.",
          "Turn on Seamless Tunnel.",
          "To connect whenever your Mac starts, turn on Launch Options and Connect on Launch too.",
        ],
        notes: [OPENVPN_CONNECT_NOTE],
      },
      split: [{ title: "Apps", text: "OpenVPN Connect can't leave chosen apps out." }, OPENVPN_SITES],
      again: OPENVPN_AGAIN,
    },
    windows: {
      app: "OpenVPN Connect",
      killSwitch: {
        lead: "OpenVPN Connect's Seamless Tunnel blocks the internet while the app reconnects, for example when your PC changes network.",
        steps: [
          "Open OpenVPN Connect, select the menu, then Settings.",
          "Turn on Seamless Tunnel.",
          "To reconnect after a restart, set Launch Options to Restore connection.",
        ],
        notes: [OPENVPN_CONNECT_NOTE],
      },
      split: [{ title: "Apps", text: "OpenVPN Connect can't leave chosen apps out." }, OPENVPN_SITES],
      again: OPENVPN_AGAIN,
    },
    linux: {
      app: "OpenVPN",
      killSwitch: {
        lead: "OpenVPN has no kill switch setting. While it runs, your file keeps your traffic in the tunnel when the connection drops, rather than letting it go around the VPN while OpenVPN reconnects.",
        steps: [],
        notes: [
          "While it reconnects, OpenVPN hands DNS back to your computer, so name lookups can go to your network's own DNS until it's connected again.",
          "After you press Ctrl+C, traffic goes out normally again.",
        ],
      },
      split: [
        { title: "Apps", text: "OpenVPN can't leave chosen apps out." },
        { title: "Home network", text: "It already stays outside the VPN." },
        {
          title: "Sites",
          text: "Advanced: add a route line to the file for each address to leave out, like this one for a single site.",
          code: "route 203.0.113.5 255.255.255.255 net_gateway",
        },
      ],
      again: "Route lines need adding again to any new file you download.",
    },
  },
};

/** The guide for a device: its platform, in the app its connection uses. */
export function deviceGuide(platform: Platform, connection: GuideConnection = "wireguard"): DeviceGuide {
  return DEVICE_GUIDES[connection][platform];
}

/**
 * The platform this browser seems to run on: the first choice where a setup
 * doesn't say which device it's for (a Dedicated IP), and the customer can
 * pick another. An iPad asking for desktop sites says "Macintosh" but has a
 * touch screen. Chromebooks take Android VPN apps from Google Play.
 */
export function guessPlatform(userAgent: string, touchPoints = 0): Platform {
  if (/iPhone|iPad|iPod/.test(userAgent) || (/Macintosh/.test(userAgent) && touchPoints > 1)) return "iphone";
  if (/Android|CrOS/.test(userAgent)) return "android";
  if (/Macintosh|Mac OS X/.test(userAgent)) return "mac";
  if (/Linux|X11/.test(userAgent)) return "linux";
  return "windows";
}
