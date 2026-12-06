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
- **Local development.** A `config.json` in `apps/web` (not committed) takes the place of this one.
