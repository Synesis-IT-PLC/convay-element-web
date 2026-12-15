# Convay deployment config

`config.json` here is the one config of the Convay Chat deployment (EW-11). `pnpm build` copies it into
`webapp/config.json`, so the build artifact carries its config and a deployment copies the artifact as it is.

- **One config for every organization.** Nothing in it is per organization or per customer: an organization's name
  and branding arrive at runtime from the server (EW-09, EW-10). Adding an organization needs no change here.
- **Convay settings go here.** Values that later ports bring back (the branding API, sign-in, push notifications)
  are added to this file, not to `.env` files or per-customer configs.
- **Links people share.** `permalink_prefix` is this deployment's own address, so invite and room links open Convay
  Chat and not the public matrix.to site. Change it together with the address Chat web is served from.
- **No secrets.** The file is public: the browser downloads it.
- **Tenancy switches.** `src/utils/tenancy/deploymentConfig.test.ts` checks that what tenancy does not allow stays
  off. The e2e tests in `playwright/e2e/tenancy` run with this file's setting defaults.
- **Local development.** A `config.json` in `apps/web` (not committed) takes the place of this one. A production
  build stops when it finds one, so a leftover file cannot ship in place of this config; set `CONVAY_LOCAL_CONFIG=1`
  to build with it on purpose.

## Browser protections (S-19)

`caddy/element-headers.caddy` sets the Element host's headers: a content security policy on every page, transport
security, referrer policy, framing and a permissions policy. The app's page may load and send nothing except to the
homeserver; `jitsi.html` may frame only Element's public Jitsi server; every other page and file keeps its scripts
on the host. Upstream's rageshake decoder page is left out of the build and answers 404.
The snippet is imported inside Element's site block in `/etc/caddy/Caddyfile`, in place of a hand-written
`header { ... }` block:

```
import /etc/caddy/convay-element-headers.caddy https://matrix-v1-166.convay.com Content-Security-Policy-Report-Only 86400
```

Try the policy with `Content-Security-Policy-Report-Only` and a one-day HSTS max-age first: the browser console then
reports what the policy would block without blocking it. Once nothing is reported, switch to
`Content-Security-Policy` and `31536000`. The tenancy e2e tests serve every page with its policy enforced and fail
on any violation in any frame; they include a file download and the PDF viewer, which run in sandboxed frames.

After a deploy or a Caddyfile change, check what the server actually sends:

```
caddy/check-headers.sh https://element-v1-166.convay.com
```

The policy blocks content from anywhere but the homeserver, so a widget or an image from another site does not
load. A new source the app needs is added to the snippet, and the tests rerun.
