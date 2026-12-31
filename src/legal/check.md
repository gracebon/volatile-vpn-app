# Check it yourself

Last updated 31 December 2026.

Most VPNs ask you to trust them. We'd rather you could check. The app on this site is published in full at [github.com/gracebon/volatile-vpn-app](https://github.com/gracebon/volatile-vpn-app), and anyone can confirm that this site runs exactly that code.

## What the code shows

- **Your devices' keys are made on your device, and only the public half is sent to us.** See [how the keys are made](https://github.com/gracebon/volatile-vpn-app/blob/main/src/lib/wireguard.ts) and [every request the app sends](https://github.com/gracebon/volatile-vpn-app/blob/main/src/lib/api.ts).
- **You don't need an email to have an account.** See [how account keys work](https://github.com/gracebon/volatile-vpn-app/blob/main/src/lib/accountKey.ts).
- **We can't link a Dedicated IP to your account.** Your device blinds each voucher before our server signs it, so the server never sees the voucher it signs. See [the voucher code](https://github.com/gracebon/volatile-vpn-app/blob/main/src/lib/voucher.ts), which follows the [RFC 9474](https://www.rfc-editor.org/rfc/rfc9474) standard.
- **Plan vouchers keep your payment apart from your account.** See [how they're bought and used](https://github.com/gracebon/volatile-vpn-app/blob/main/src/lib/planVouchers.ts).
- **Your vouchers, Dedicated IP access and device keys stay on your device**, and in a backup file only you download. See [what the app keeps](https://github.com/gracebon/volatile-vpn-app/blob/main/src/lib/wallet.ts).

## Check that this site runs that code

You'll need git and Node.js 22 or later. Then run:

1. `git clone https://github.com/gracebon/volatile-vpn-app`
2. `cd volatile-vpn-app`
3. `npm ci`
4. `npm run build`
5. `npm run verify`

The last step downloads every file this site serves and compares it with what you built, byte for byte. If every file matches, this site runs exactly the published code. Every version we publish is tagged, so you can check any of them.

## What publishing code can't prove

No one outside can see which code a server really runs, so publishing our servers' code wouldn't prove anything. Only an independent audit can check what our servers do, and we haven't had one yet. Until then, our [Privacy Policy](#/privacy) says exactly what our servers keep, and our [transparency report](#/transparency) lists every request for data we receive.
