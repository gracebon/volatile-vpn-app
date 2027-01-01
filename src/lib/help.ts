// Every explanation the app gives, in one place: the short tips beside labels
// and choices, and the FAQ they lead to. One source, so a tip and its FAQ answer
// never disagree.
import { KILL_SWITCH_FAQ, SPLIT_TUNNEL_FAQ } from "./deviceGuides";

export interface FaqItem {
  /** Its address: #/faq/<id>. */
  id: string;
  q: string;
  /** Paragraphs on their own lines; a line starting "- " is a bullet. */
  a: string;
}

export interface FaqGroup {
  title: string;
  items: FaqItem[];
}

/** The whole FAQ, by topic. `devices` is the most devices a plan covers, once prices load. */
export function faqGroups(devices: number | null): FaqGroup[] {
  return [
    {
      title: "Getting started",
      items: [
        {
          id: "account",
          q: "Do I need an account?",
          a: "Yes, to use the VPN, but it doesn't need an email. Sign up with an account key: 24 digits that are the only way in, with nothing that ties them to you. Or use an email, if you'd like to be able to reset a password. The Dedicated IP add-on goes further: you activate it anonymously, so nothing we keep ties it to your account.",
        },
        {
          id: "devices",
          q: "Which devices can I use?",
          a: `Anything that runs the free WireGuard app: iPhone, iPad, Android, Mac, Windows and Linux. In blocked-network mode, you use the free OpenVPN Connect app instead, or OpenVPN on Linux. ${
            devices ? `You can use up to ${devices} devices on one plan.` : "You can use several on one plan."
          }`,
        },
        {
          id: "device-choices",
          q: "What do the choices mean when I add a device?",
          a: "There are four, and the recommended ones suit most people.\n- Blocking: Shield blocks ads, trackers and malware, the Family filter also blocks adult and gambling sites, or you can block nothing.\n- Connection: Standard is the fastest, and blocked-network mode is for networks that block VPNs.\n- Servers: one server, or Double VPN through two servers in different countries.\n- Location: the country websites see you in, or Fastest available to let us pick.\nYou can change blocking any time on the device's card. For a different connection, servers or location, add the device again and remove the old one.",
        },
        {
          id: "new-setup",
          q: "Why does a device say it needs a new setup?",
          a: "Its settings changed: you turned blocking on or off, it moved to another server, or its server's settings changed. The device keeps its old settings until you scan the new code or import the new file. Then press \"I've set it up again\" on its card.",
        },
        {
          id: "backup",
          q: "What happens if I clear my browser?",
          a: "Your device keys are stored in your browser, not on our servers. Download a backup from your account page, and you can restore everything on any device.",
        },
      ],
    },
    {
      title: "Device options",
      items: [
        {
          id: "shield",
          q: "What does Shield block?",
          a: "Ads, trackers and malware, in your apps as well as your browser. When something asks for a blocked address, Shield answers that it doesn't exist, so it never loads, and we keep no record of what was asked. It works by address, so it can't block ads that come from the same address as what you're watching or reading, like YouTube's, and a few trackers hidden behind a site's own address can get through. Apps and browsers that use their own DNS skip Shield, like a browser's secure DNS or Android's Private DNS when you've chosen a provider there. Shield is on for new devices and dedicated IPs. If a site or app doesn't work, turn it off on that device's card and set the device up again.",
        },
        {
          id: "family",
          q: "What does the Family filter block?",
          a: "Everything Shield blocks, plus adult and gambling sites, and the common ways around a filter, like other VPNs and well-known encrypted DNS services. You choose it for each device, so a child's tablet can have it while your own phone doesn't. It can't catch every adult or gambling site, since new ones appear every day, and it can't filter what's inside big sites like search engines, social media and video sites. Someone who knows how can still get around it, so use it together with the parental controls on the device. As with Shield, we keep no record of what was blocked.",
        },
        {
          id: "blocked-network",
          q: "Does it work on networks that block VPNs?",
          a: "Usually, yes. When you add a device, choose blocked-network mode. It connects with OpenVPN over TCP port 443, the port secure websites use, so a network that only lets web traffic through lets it through too. A network that inspects traffic closely can still spot it and block it. It's slower than WireGuard, so use it where you need it. It's quantum-resistant too.",
        },
        {
          id: "double-vpn",
          q: "What is Double VPN, and should I use it?",
          a: "Double VPN sends your traffic through two of our servers in different countries. The first sees your address but not the sites you visit, and the second sees the sites but not your address, so no single server sees both. It's a little slower, so turn it on when you want that extra step rather than for everything. It works with the standard connection, not blocked-network mode.",
        },
        {
          id: "location",
          q: "Which location should I pick?",
          a: "Websites and apps see your connection coming from the country you pick. A country near you is usually fastest, so Fastest available is a good choice when it doesn't matter. Pick another country to reach what's offered there. With Double VPN, the location is where your traffic leaves from, and we pick a server in another country for it to come in through.",
        },
        { id: "kill-switch", ...KILL_SWITCH_FAQ },
        { id: "split-tunnelling", ...SPLIT_TUNNEL_FAQ },
      ],
    },
    {
      title: "Plans and payment",
      items: [
        {
          id: "pay",
          q: "How can I pay?",
          a: "Prices are in US dollars. Where we support your local currency, you can pay in it by bank transfer. Everywhere else, you pay in USDT on the TRON (TRC-20) or BNB Smart Chain (BEP-20) network. Checkout shows which you can use.",
        },
        {
          id: "renew",
          q: "Does my plan renew automatically?",
          a: "No. Every plan is paid once and simply ends when its time is up. It runs to the end of its last day (midnight UTC), so it lasts up to a day longer than the time you bought. Nothing is charged again unless you choose to buy more time, at the same price.",
        },
        {
          id: "price",
          q: "Will the price go up after the first year?",
          a: "No. These are our regular prices, not an introductory discount. Many VPNs charge two or three times more once the first term ends; we don't.",
        },
        {
          id: "refund",
          q: "Can I get my money back?",
          a: "Within 14 days of paying, ask from your account page and we'll refund the part you haven't used: what you paid for your plan, less the days you've used at the 1-month price, and any Dedicated IP credit still in your account. If our service is down for a long time because of us, we add the lost days to your plan.",
        },
        {
          id: "older-orders",
          q: "Why do older orders leave my account?",
          a: "Once 14 days have passed since you paid, you can no longer ask for a refund, so we remove the link between the order and your account. We keep the order only as an accounting record, as the law requires: what was bought, the price, the payment reference, any refund and the day it was paid. It has no account, no time of day, and nothing you wrote when asking for a refund.\n- If you've asked for a refund, the order stays until we've sent it.\n- An order waiting for payment stays until 14 days after it's paid.\n- A cancelled order leaves 14 days after it was made.\nIf you'll need an order's number later, note it while it's here. Your plan keeps only the day it ends, not the time you paid, but on a day with few orders the day alone could still point to your account. To keep a payment fully apart from your account, pay with plan vouchers.",
        },
        {
          id: "plan-vouchers",
          q: "Can I keep my payment apart from my account?",
          a: "Yes. Pay with plan vouchers: your device pays from a separate account it makes, with no email, and you add the vouchers to your own account whenever you like. Our server checks each voucher is genuine, but can't tell which payment it came from. Your bank and our payment provider still see the payment itself, as with any payment.",
        },
      ],
    },
    {
      title: "Dedicated IP",
      items: [
        {
          id: "dedicated-ip",
          q: "How is your Dedicated IP different?",
          a: "Most VPNs give you an address on a server you share with other customers, and tie it to your account or email. Ours is a whole server that only you use, for 30 days at a time. You activate it with a voucher our server signs without seeing, so we can't link it to your account, even if we're asked to. Your devices come in through one of our shared servers, so your internet provider never sees you connect to the address that's yours alone.",
        },
        {
          id: "dedicated-way-in",
          q: "What is a Dedicated IP's way in?",
          a: "The address your Dedicated IP's setup connects to. Websites see your Dedicated IP, and if your device connected to it directly, your internet provider would see you connect to that same address, which only you use, and could tell someone who asks them. So by default your setup connects to one of our shared servers, used by many people, which passes your connection on to your Dedicated IP still encrypted: that server can't read it and holds no key for it. Choose Direct for the shortest path, or if no shared server is available. One limit: the shared server's host could match the times you connect with the times your Dedicated IP is used. Changing the way in means setting your device up again.",
        },
        {
          id: "dedicated-required",
          q: "Is a dedicated IP required?",
          a: "No. It's an optional add-on. Your plan already includes every shared location, and many people never need anything more.",
        },
        {
          id: "dedicated-private",
          q: "Is a dedicated IP more private than a shared one?",
          a: "Not by itself. A shared address hides you among many people, while a dedicated one is yours alone, so websites can recognise it each time. We can't link it to your account, but use the shared locations whenever you want to blend in.",
        },
      ],
    },
    {
      title: "Privacy",
      items: [
        {
          id: "logs",
          q: "Do you keep logs?",
          a: "No. Our servers keep everything in memory and record nothing about what you do online. We only keep what's needed to run your account, like your email address and plan.",
        },
        {
          id: "quantum",
          q: "What does quantum-resistant mean?",
          a: "It means our connections add protection designed to hold up against quantum computers, which could one day break the encryption most of the internet uses today. It's on by default for every connection: WireGuard, blocked-network mode and the links between our own servers.",
        },
      ],
    },
  ];
}

/** "/faq" → null (every question), "/faq/<id>" → that question, anything else → undefined (not the FAQ page). */
export function faqTopic(path: string): string | null | undefined {
  if (path === "/faq") return null;
  return path.startsWith("/faq/") ? path.slice("/faq/".length) : undefined;
}

/** The questions the home page shows; the rest are a link away. */
export const TOP_QUESTIONS = ["account", "logs", "shield", "devices", "blocked-network", "pay", "refund", "renew", "dedicated-ip"];

/** Every FAQ item, in order. */
export function faqItems(devices: number | null): FaqItem[] {
  return faqGroups(devices).flatMap((g) => g.items);
}

export type HelpTopic =
  | "blocking"
  | "connection"
  | "servers"
  | "location"
  | "newSetup"
  | "killSwitch"
  | "dedicatedIp"
  | "wayIn"
  | "voucher"
  | "planVoucher"
  | "accountKey"
  | "backup"
  | "paidOnce"
  | "payment"
  | "olderOrders";

/** The tip beside a label or choice: what it is, in a sentence or two, and the FAQ answer with the rest. */
export const HELP: Record<HelpTopic, { term: string; tip: string; faq: string }> = {
  blocking: {
    term: "blocking",
    tip: "What this device blocks, on our servers, in every app. Shield stops ads, trackers and malware; the Family filter also blocks adult and gambling sites. Neither catches everything, and you can change it any time on the device's card.",
    faq: "shield",
  },
  connection: {
    term: "the connection",
    tip: "Standard uses WireGuard: the fastest, and right for most networks. Choose blocked-network mode only where VPNs are blocked, like some offices, schools and hotels. It's slower and uses the free OpenVPN Connect app.",
    faq: "blocked-network",
  },
  servers: {
    term: "Double VPN",
    tip: "One server is fastest and suits most people. Double VPN goes through two of our servers in different countries, so no single server sees both who you are and what you visit. It's a little slower.",
    faq: "double-vpn",
  },
  location: {
    term: "the location",
    tip: "Websites and apps see your connection coming from this country. A nearby country is usually fastest; pick another to reach what's offered there.",
    faq: "location",
  },
  newSetup: {
    term: "a new setup",
    tip: "This device's settings changed, and it keeps the old ones until you scan the new code or import the new file. Then press \"I've set it up again\".",
    faq: "new-setup",
  },
  killSwitch: {
    term: "the kill switch",
    tip: "It stops apps using the internet without the VPN. It's a setting on your device or in its VPN app, and the steps show where to find it.",
    faq: "kill-switch",
  },
  dedicatedIp: {
    term: "a Dedicated IP",
    tip: "A whole server with an address only you use, 30 days at a time. You activate it with a voucher we can't link to your account.",
    faq: "dedicated-ip",
  },
  wayIn: {
    term: "the way in",
    tip: "Where your setup connects. Through a shared server, your internet provider sees an address used by many people instead of your Dedicated IP. Direct is the shortest path.",
    faq: "dedicated-way-in",
  },
  voucher: {
    term: "a voucher",
    tip: "A code that pays for 30 days of a Dedicated IP. You activate it without signing in, so we never learn whose it is.",
    faq: "dedicated-ip",
  },
  planVoucher: {
    term: "plan vouchers",
    tip: "Codes that each pay for time on a plan, bought from a separate account your browser makes. Add them to your own account whenever you like, and we can't tell which payment they came from.",
    faq: "plan-vouchers",
  },
  accountKey: {
    term: "an account key",
    tip: "24 digits that are your account's only way in: no email, no name. Keep it somewhere safe, because no one can recover an account whose key is lost.",
    faq: "account",
  },
  backup: {
    term: "a backup",
    tip: "Your device keys and Dedicated IPs are kept only in this browser. A backup file restores them on another device, or after the browser is cleared.",
    faq: "backup",
  },
  paidOnce: {
    term: "paid-once plans",
    tip: "You pay once for the whole time. Nothing renews or charges again unless you choose to buy more.",
    faq: "renew",
  },
  payment: {
    term: "payment methods",
    tip: "Pay by bank transfer in your local currency where we support it, or in USDT from anywhere. A bank transfer shows your name to your bank and our payment provider; USDT shows only a wallet address.",
    faq: "pay",
  },
  olderOrders: {
    term: "older orders",
    tip: "Once the 14 days for a refund are over, we remove the link between an order and your account, and keep the order only as an accounting record. An order with a refund you've asked for stays until we've sent it.",
    faq: "older-orders",
  },
};
