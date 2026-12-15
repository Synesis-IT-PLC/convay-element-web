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
- **Local development.** A `config.json` in `apps/web` (not committed) takes the place of this one.

## Browser protections (S-19)

`caddy/element-headers.caddy` sets the Element host's headers: a content security policy on the app's page that
lets it load and send nothing except to the homeserver, transport security, referrer policy and framing. It is
imported inside Element's site block in `/etc/caddy/Caddyfile`, in place of a hand-written `header { ... }` block:

```
import /etc/caddy/convay-element-headers.caddy https://matrix-v1-166.convay.com Content-Security-Policy-Report-Only 86400
```

Try the policy with `Content-Security-Policy-Report-Only` and a one-day HSTS max-age first: the browser console then
reports what the policy would block without blocking it. Once nothing is reported, switch to
`Content-Security-Policy` and `31536000`. The tenancy e2e tests run with this policy enforced and fail on any
violation.

The policy blocks content from anywhere but the homeserver, so a widget or an image from another site does not
load. A new source the app needs is added to the snippet, and the tests rerun.
