/*
Copyright 2026 Synesis IT PLC

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE files in the repository root for full details.
*/

import { CONFIG_JSON } from "@element-hq/element-web-playwright-common";
import { type Credentials } from "@element-hq/element-web-playwright-common/lib/utils/api.js";
import { type Route } from "@playwright/test";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { expect, test as base } from "../../element-web-test";
import { ConvaySynapseContainer, TenancyAdmin, tenancyModuleDir } from "../../testcontainers/convay-tenancy";

/** An organization made for one test. */
export interface TestOrganization {
    id: string;
    name: string;
}

/** Two organizations, Alpha and Beta, made for one test, and a person in each besides the signed-in user. */
export interface Organizations {
    admin: TenancyAdmin;
    /** The signed-in user's organization. */
    alpha: TestOrganization;
    beta: TestOrganization;
    /** A member of Alpha, the signed-in user's colleague. */
    colleague: Credentials;
    /** A member of Beta. */
    outsider: Credentials;
}

const moduleDir = tenancyModuleDir();

/**
 * Why the tenancy tests cannot run here, or null when they can. Skip them with it at the top of the spec, before any
 * fixture starts a homeserver.
 */
export const tenancySkipReason = moduleDir ? null : "No convay-chat-tenancy checkout: set CONVAY_TENANCY_DIR";

/** The setting defaults of the Convay deployment's config (EW-11), which turn off what tenancy does not allow. */
const convaySettingDefaults = JSON.parse(
    fs.readFileSync(path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../../convay/config.json"), "utf8"),
).setting_defaults as Record<string, unknown>;

const here = path.dirname(fileURLToPath(import.meta.url));

/**
 * The policy the Element host sends with the app's page (S-19), from `convay/caddy/element-headers.caddy`.
 *
 * @param homeserverOrigins - What the snippet's first argument stands for: the homeserver's origin, or several.
 */
export function appPagePolicy(homeserverOrigins: string): string {
    const snippet = fs.readFileSync(path.resolve(here, "../../../convay/caddy/element-headers.caddy"), "utf8");
    const policy = /^header @convay_app_page \{args\[1\]\} "(.*)"$/m.exec(snippet)?.[1];
    if (!policy) throw new Error("No app page policy in element-headers.caddy");
    return policy.replaceAll("{args[0]}", homeserverOrigins);
}

/**
 * Tests against a Synapse running the Convay tenancy module (Q-03). The signed-in user is a member of Alpha.
 * Without the module checkout it runs the stock Synapse; skip with {@link tenancySkipReason}.
 */
export const test = base.extend<{ organizations: Organizations }>({
    _homeserver: [
        async ({ _homeserver: container }, use) => {
            await use(moduleDir ? await ConvaySynapseContainer.create(moduleDir) : container);
        },
        { scope: "worker" },
    ],

    config: async ({ config }, use) => {
        await use({
            ...config,
            setting_defaults: { ...CONFIG_JSON.setting_defaults, ...convaySettingDefaults, ...config.setting_defaults },
        });
    },

    // S-19: the app's page is served with the Element host's policy, enforced, and any violation fails the test.
    page: async ({ page, homeserver }, use) => {
        // The app also reads the server name's .well-known; on the deployment that is the homeserver's own origin,
        // here the server name is "localhost" while the homeserver listens on another port.
        const policy = appPagePolicy(`${homeserver.baseUrl} https://localhost`);
        const servePage = async (route: Route): Promise<void> => {
            const response = await route.fetch();
            await route.fulfill({ response, headers: { ...response.headers(), "content-security-policy": policy } });
        };
        // A page Playwright fulfils counts as public to Chrome, which then holds back its requests to localhost.
        await page.context().grantPermissions(["local-network-access"]);
        await page.route("/", servePage);
        await page.route("/index.html", servePage);
        const violations: string[] = [];
        await page.exposeFunction("convayPolicyViolation", (violation: string) => violations.push(violation));
        await page.addInitScript(() => {
            document.addEventListener("securitypolicyviolation", (e) => {
                (window as unknown as { convayPolicyViolation(v: string): void }).convayPolicyViolation(
                    `${e.effectiveDirective} blocked ${e.blockedURI}`,
                );
            });
        });
        await use(page);
        expect(violations, "content security policy violations").toEqual([]);
    },

    // Depends on `context`, which configures the homeserver's request context, as the `credentials` fixture does.
    organizations: async ({ context, _homeserver, homeserver }, use, testInfo) => {
        const admin = new TenancyAdmin(homeserver.baseUrl, (_homeserver as ConvaySynapseContainer).secrets);
        const alpha = { id: `alpha-${testInfo.testId}`, name: "Alpha Trading" };
        const beta = { id: `beta-${testInfo.testId}`, name: "Beta Logistics" };
        await admin.createOrganization(alpha.id, alpha.name);
        await admin.createOrganization(beta.id, beta.name);

        const colleague = await homeserver.registerUser(`colleague_${testInfo.testId}`, "password", "Amara Colleague");
        const outsider = await homeserver.registerUser(`outsider_${testInfo.testId}`, "password", "Bashir Outsider");
        await admin.addMember(alpha.id, colleague.userId);
        await admin.addMember(beta.id, outsider.userId);
        await use({ admin, alpha, beta, colleague, outsider });
    },

    // The signed-in user joins Alpha before the app loads.
    credentials: async ({ credentials, organizations }, use) => {
        await organizations.admin.addMember(organizations.alpha.id, credentials.userId);
        await use(credentials);
    },
});

export { expect } from "../../element-web-test";
