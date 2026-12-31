// Double VPN, as the app offers it: a device's traffic comes in through one of
// our servers and leaves from another, in another country. Its setup is one
// ordinary WireGuard file, so blocked-network mode (OpenVPN) can't take it.
import type { StoredDevice } from "./wallet";
import { countryName } from "./format";

/** How many of our servers a new device's traffic crosses, for the customer. */
export const ROUTE_CHOICES: { double: boolean; label: string; text: string }[] = [
  { double: false, label: "One server", text: "Your traffic goes through one of our servers. The fastest choice." },
  {
    double: true,
    label: "Double VPN",
    text: "Your traffic goes through two of our servers in different countries. The first sees your address but not the sites you visit; the second sees the sites but not your address. A little slower.",
  },
];

/**
 * Why Double VPN can't be chosen right now, or null when it can. `anyRoute`
 * is whether some location can end a route; null while the locations load,
 * when the server decides.
 */
export function doubleVpnUnavailable(connection: "wireguard" | "openvpn", anyRoute: boolean | null): string | null {
  if (connection === "openvpn") return "Double VPN works with the standard connection only.";
  if (anyRoute === false) return "Double VPN isn't available right now. Please check back soon.";
  return null;
}

/** What connect is told: a Double VPN device asks for its route every time, renewals too. */
export function routeRequest(d: StoredDevice): { double_vpn?: true } {
  return d.double_vpn && d.protocol !== "openvpn" ? { double_vpn: true } : {};
}

/** The device's route, for its card: where it comes in, when it uses Double VPN. */
export function routeLabel(d: StoredDevice): string | null {
  if (!d.double_vpn) return null;
  if (!d.entry_country) return "Double VPN";
  const where = d.entry_city ? `${d.entry_city}, ${countryName(d.entry_country)}` : countryName(d.entry_country);
  return `Double VPN: comes in through ${where}`;
}

/** Why a Double VPN route was refused (503 double_vpn_unavailable), for the customer. */
export function doubleVpnRefusal(country?: string | null): string {
  return country
    ? "Double VPN isn't available in that location right now. Try another location, or set this device up on one server."
    : "Double VPN isn't available right now. Please try again in a few minutes, or set this device up on one server.";
}
