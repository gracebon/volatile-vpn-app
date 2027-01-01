# Volatile VPN web app

This is the source code of the web app at [volatile-vpn.pages.dev](https://volatile-vpn.pages.dev): the site where you
create an account, set up your devices and manage your Dedicated IP. We publish it so you can check what the app does
with your keys, your vouchers and your data, and confirm that the live site runs exactly this code.

## What you can check here

| Our promise | Where it's kept |
|---|---|
| Your devices' keys are made in your browser, and only the public half is sent to us. | `src/lib/wireguard.ts` makes them. `src/lib/api.ts` holds every request the app sends. |
| You can have an account without an email. | `src/lib/accountKey.ts` |
| A Dedicated IP is activated with a voucher we can't link to your account. | `src/lib/voucher.ts` blinds each voucher in your browser before our server signs it ([RFC 9474](https://www.rfc-editor.org/rfc/rfc9474)), so the server never sees the voucher it signs. |
| By default, a Dedicated IP's device connects through a shared server, so your internet provider doesn't see you connect to the address that's yours alone. | `src/lib/wayIn.ts` picks the setup's endpoint: a shared server's address unless you choose Direct. The shared server passes the connection on still encrypted, and holds no key for it. |
| Plan vouchers keep a payment apart from the account that uses it. | `src/lib/planVouchers.ts` pays from a separate account your browser makes, and its vouchers are blinded the same way. |
| Vouchers, Dedicated IP access, and your devices' names and private keys stay on your device. | `src/lib/wallet.ts` keeps them in your browser, and in a backup file only you download. |
| Your browser loads only this site's own files, fonts included, and talks only to our API: no font services, analytics or trackers. | `vite.csp.ts` sets the page policy that allows nothing else; `test/display.test.ts` checks the fonts. |
| The installed app's offline copy holds only this site's own files, and never sees your requests to anyone else. | `vite.pwa.ts` writes the service worker at build time; `test/pwa.test.ts` checks it. |

## Check that the live site runs this code

You need git and Node.js 22 or later.

```bash
git clone https://github.com/gracebon/volatile-vpn-app
cd volatile-vpn-app
npm ci
npm run build
npm run verify
```

`npm run verify` downloads every file the live site serves and compares it with your build, byte for byte. If we've
released a newer version since, check out its tag first.

The build bakes in three values from `.env.production`: our server's address, its publishable key, and the site's own
address, which link previews read. All three are public by design, since they ship inside the site's files.

## Run the tests

`npm test` runs the tests that don't need our servers: account keys, payment amounts, the wallet, the fonts and
prices, and the installable app's offline copy.

## What isn't here

Our servers' code stays private: the service your browser talks to, the VPN servers and the systems that build them,
our abuse protections, the staff console and our operations tools. They hold how we run the service, and publishing
them would help people attack it. Publishing server code also can't prove what a server actually runs; only an
independent audit can check that.

## Licence

The [PolyForm Noncommercial License 1.0.0](LICENSE): you may read this code, build it, check it against the live site
and use it for noncommercial purposes. Commercial use isn't allowed.

## Found a problem?

If you find a security issue, please tell us through the chat on the site rather than in public, so we can fix it first.
