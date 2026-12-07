# Convay deployment config

`config.json` here is the one config of the Convay Chat deployment (EW-11). `pnpm build` copies it into
`webapp/config.json`, so the build artifact carries its config and a deployment copies the artifact as it is.

- **One config for every organization.** Nothing in it is per organization or per customer: an organization's name
  and branding arrive at runtime from the server (EW-09, EW-10). Adding an organization needs no change here.
- **Convay settings go here.** Values that later ports bring back (the branding API, sign-in, push notifications)
  are added to this file, not to `.env` files or per-customer configs.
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

## Signing in with Convay (S-04, S-09)

People sign in to Chat with a Convay sign-in assertion: a short-lived Ed25519 JWT that Convay signs for the person
signed in to it, and the homeserver exchanges for a Chat session of its own (the tenancy module's P-11 login type
`com.convay.login.assertion`). Turn it on by adding Convay's assertion page to `config.json`:

```json
"convay_sign_in": { "assertion_url": "https://convay.example.com/chat/assertion" }
```

Only an `https` address is used (or `http` on `localhost`). Without the key, or when the homeserver does not offer
the login type, nothing changes. With both, the sign-in page leads with **Continue with Convay**, and confirmation
prompts (removing a device, resetting cross-signing) confirm through Convay instead of asking for a password.

What Convay's page is sent, and must send back (P-04):

1. Chat sends the browser to `{assertion_url}?challenge=…&state=…&redirect_uri=…`. `challenge` is
   base64url(SHA-256(verifier)), without padding, of a random verifier that stays in the browser. `redirect_uri` is
   on Chat's own origin: the app's address for a sign-in, or `…/convay-confirm.html` for a confirmation, which opens
   in a popup.
2. Convay, once it knows who the person is, signs an assertion with `sub` = their Matrix user ID, `challenge` copied
   from the request, `iss`, `aud`, `iat`, `exp` (at most 120 s later) and a unique `jti`, and redirects to
   `{redirect_uri}#convay_assertion=<JWT>&convay_state=<state as sent>`. The fragment keeps the assertion out of
   every server's logs. Convay must only redirect to the `redirect_uri`s of its own Chat deployment.
3. Chat takes the assertion out of the address and the history entry before anything else runs, checks the state
   against the one it kept in this tab, and presents the assertion with the verifier to the homeserver. Each
   assertion works once, and only with the verifier of the tab that asked for it: a copied link signs nobody in.

The homeserver's side (keys, issuer, audience, lifetime) is in the tenancy module's README under P-11. Chat keeps no
assertion, verifier or token in storage or in the console; the sign-in's state and verifier stay in this tab's
session storage only until Convay answers, and a confirmation's never leave memory. The e2e tests in
`playwright/e2e/tenancy/convay-sign-in.spec.ts` stand in for Convay's page with a key the test homeserver trusts.
