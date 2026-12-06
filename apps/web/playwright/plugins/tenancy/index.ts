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
 * The policy the Element host sends with each of its pages (S-19), from `convay/caddy/element-headers.caddy`.
 *
 * @param homeserverOrigins - What the snippet's first argument stands for: the homeserver's origin, or several.
 * @param appOrigin - The origin Element is served from, which Caddy fills in for `https://{host}`.
 * @returns The policy for a page's path.
 */
export function hostPolicies(homeserverOrigins: string, appOrigin: string): (path: string) => string {
    const snippet = fs.readFileSync(path.resolve(here, "../../../convay/caddy/element-headers.caddy"), "utf8");
    const policyOf = (matcher: string): string => {
        const policy = new RegExp(`^header @${matcher} \\{args\\[1\\]\\} "(.*)"$`, "m").exec(snippet)?.[1];
        if (!policy) throw new Error(`No policy for @${matcher} in element-headers.caddy`);
        return policy.replaceAll("{args[0]}", homeserverOrigins).replaceAll("https://{host}", appOrigin);
    };
    // The paths of the snippet's matchers; its unit test checks them.
    const app = policyOf("convay_app_page");
    const jitsi = policyOf("convay_jitsi_page");
    const other = policyOf("convay_other_pages");
    return (pagePath) => {
        if (pagePath === "/" || pagePath === "/index.html") return app;
        if (pagePath === "/jitsi.html") return jitsi;
        return other;
    };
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

    // S-19: every page of the app (the app itself, usercontent/ frames, jitsi.html, ...) is served with the
    // Element host's policy for it, enforced, and any violation in any frame fails the test.
    page: async ({ page, homeserver, baseURL }, use) => {
        const appOrigin = new URL(baseURL!).origin;
        // The app also reads the server name's .well-known; on the deployment that is the homeserver's own origin,
        // here the server name is "localhost" while the homeserver listens on another port.
        const policyFor = hostPolicies(`${homeserver.baseUrl} https://localhost`, appOrigin);
        const servePage = async (route: Route): Promise<void> => {
            if (route.request().resourceType() !== "document") return route.fallback();
            const response = await route.fetch();
            const policy = policyFor(new URL(route.request().url()).pathname);
            await route.fulfill({ response, headers: { ...response.headers(), "content-security-policy": policy } });
        };
        // A page Playwright fulfils counts as public to Chrome, which then holds back its requests to localhost.
        await page.context().grantPermissions(["local-network-access"]);
        await page.route((url) => url.origin === appOrigin, servePage);
        const violations: string[] = [];
        await page.exposeFunction("convayPolicyViolation", (violation: string) => violations.push(violation));
        // Runs in every frame, sandboxed ones included.
        await page.addInitScript(() => {
            document.addEventListener("securitypolicyviolation", (e) => {
                (window as unknown as { convayPolicyViolation(v: string): void }).convayPolicyViolation(
                    `${e.documentURI}: ${e.effectiveDirective} blocked ${e.blockedURI}`,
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
