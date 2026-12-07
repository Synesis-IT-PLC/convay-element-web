/*
Copyright 2026 Synesis IT PLC

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE files in the repository root for full details.
*/

import { type BrowserContext, type Page } from "@playwright/test";

import { test, expect, tenancySkipReason } from "../../plugins/tenancy";
import { type ConvaySynapseContainer } from "../../testcontainers/convay-tenancy";

/** Convay's assertion page in these tests; the browser never reaches it, the test answers for it. */
const CONVAY_PAGE = "https://convay.test/chat/assertion";

/**
 * The app config that turns sign-in with Convay on. Chat web's own config key, which the shared Playwright config
 * type does not list.
 */
const convaySignIn = { convay_sign_in: { assertion_url: CONVAY_PAGE } } as Record<string, unknown>;

/** What the stand-in for Convay's page saw and sent back. */
interface ConvayVisit {
    challenge: string;
    state: string;
    redirectUri: string;
    assertion: string;
}

/**
 * Answers for Convay's assertion page as Convay would for `userId`: signs an assertion bound to the challenge and
 * sends the browser back to `redirect_uri` with it in the fragment.
 */
async function standInForConvay(
    context: BrowserContext,
    homeserver: ConvaySynapseContainer,
    userId: () => string,
): Promise<ConvayVisit[]> {
    const visits: ConvayVisit[] = [];
    await context.route(`${CONVAY_PAGE}?*`, async (route) => {
        const asked = new URL(route.request().url()).searchParams;
        const visit = {
            challenge: asked.get("challenge")!,
            state: asked.get("state")!,
            redirectUri: asked.get("redirect_uri")!,
            assertion: homeserver.assertionSigner.sign(userId(), asked.get("challenge")!),
        };
        visits.push(visit);
        const back = new URLSearchParams({ convay_assertion: visit.assertion, convay_state: visit.state });
        await route.fulfill({ status: 302, headers: { location: `${visit.redirectUri}#${back}` } });
    });
    return visits;
}

/** Everything the page logs to the console, as one string. */
function consoleOf(page: Page): () => string {
    const lines: string[] = [];
    page.on("console", (message) => lines.push(message.text()));
    return () => lines.join("\n");
}

/** What the page keeps in local and session storage, as one string. */
async function webStorageOf(page: Page): Promise<string> {
    return page.evaluate(() => JSON.stringify({ ...localStorage }) + JSON.stringify({ ...sessionStorage }));
}

test.describe("Signing in with Convay (S-04)", () => {
    test.skip(tenancySkipReason !== null, tenancySkipReason ?? "");
    test.use({ config: convaySignIn });

    test("Continue with Convay signs in, and leaves the assertion nowhere", async ({
        page,
        context,
        _homeserver,
        organizations,
    }) => {
        const homeserver = _homeserver as ConvaySynapseContainer;
        const visits = await standInForConvay(context, homeserver, () => organizations.colleague.userId);
        const logged = consoleOf(page);

        await page.goto("/#/login");
        await page.getByRole("button", { name: "Continue with Convay" }).click();

        await expect(page.getByRole("navigation", { name: "Room list" })).toBeVisible();
        expect(await page.evaluate(() => localStorage.getItem("mx_user_id"))).toBe(organizations.colleague.userId);

        // Convay was asked with a challenge, never the verifier, and sent the browser back to the app.
        expect(visits).toHaveLength(1);
        const [visit] = visits;
        expect(visit.challenge).toMatch(/^[A-Za-z0-9_-]{43}$/);
        expect(visit.redirectUri).toBe(new URL("/", page.url()).toString());

        // The assertion is gone from the address bar, storage and the console.
        expect(page.url()).not.toContain("convay_assertion");
        const stored = await webStorageOf(page);
        expect(stored).not.toContain(visit.assertion);
        expect(stored).not.toContain("mx_convay_sign_in");
        expect(logged()).not.toContain(visit.assertion);
        expect(logged()).not.toContain(visit.assertion.split(".")[1]);
    });

    test("a sign-in link made elsewhere signs nobody in", async ({ page, _homeserver, organizations }) => {
        const homeserver = _homeserver as ConvaySynapseContainer;
        // A genuine assertion for a real member, but this tab never asked for it.
        const assertion = homeserver.assertionSigner.sign(organizations.colleague.userId, "A".repeat(43));
        const logins: string[] = [];
        page.on("request", (request) => {
            if (request.method() === "POST" && request.url().includes("/login")) logins.push(request.url());
        });
        const logged = consoleOf(page);

        await page.goto(`/#convay_assertion=${assertion}&convay_state=attacker`);

        const dialog = page.getByRole("dialog");
        await expect(dialog).toContainText("Signing in with Convay did not finish");
        expect(logins).toEqual([]);
        expect(page.url()).not.toContain("convay_assertion");
        expect(logged()).not.toContain(assertion);

        // Try again starts a sign-in of this tab's own at Convay.
        let startedAt = "";
        await page.context().route(`${CONVAY_PAGE}?*`, async (route) => {
            startedAt = route.request().url();
            await route.abort();
        });
        await dialog.getByRole("button", { name: "Try again" }).click();
        await expect.poll(() => startedAt).toContain("challenge=");
    });

    test("an address Convay sent back works once", async ({ page, context, _homeserver, organizations }) => {
        const homeserver = _homeserver as ConvaySynapseContainer;
        const visits = await standInForConvay(context, homeserver, () => organizations.colleague.userId);

        await page.goto("/#/login");
        await page.getByRole("button", { name: "Continue with Convay" }).click();
        await expect(page.getByRole("navigation", { name: "Room list" })).toBeVisible();

        // The same return address again, in a fresh tab of the same browser.
        const [visit] = visits;
        const again = await context.newPage();
        const back = new URLSearchParams({ convay_assertion: visit.assertion, convay_state: visit.state });
        await again.goto(`/#${back}`);
        await expect(again.getByRole("dialog")).toContainText("Signing in with Convay did not finish");
    });
});

test.describe("Confirming with Convay (S-09)", () => {
    test.skip(tenancySkipReason !== null, tenancySkipReason ?? "");
    test.use({ displayName: "Alice", config: convaySignIn });

    test("removing another device is confirmed with Convay in a popup", async ({
        page,
        app,
        context,
        homeserver,
        _homeserver,
        user,
    }) => {
        const visits = await standInForConvay(context, _homeserver as ConvaySynapseContainer, () => user.userId);
        await homeserver.loginUser(user.userId, user.password!);
        const logged = consoleOf(page);

        await app.settings.openUserSettings("Devices");
        const tab = page.locator(".mx_SettingsTab");
        const otherDevice = tab.locator(".mx_FilteredDeviceList_listItem").first();
        await otherDevice.getByRole("button", { name: "Show details" }).click();
        await otherDevice.getByRole("button", { name: "Remove this session" }).click();

        await page.getByRole("dialog").getByRole("button", { name: "Remove 1 device" }).click();

        // The prompt offers Convay, not a password, though this user has one.
        const dialog = page.getByRole("dialog").last();
        await expect(dialog.getByText("Confirm your identity with Convay to continue.")).toBeVisible();
        await expect(dialog.getByLabel("Password")).not.toBeVisible();

        const popup = page.waitForEvent("popup");
        await dialog.getByRole("button", { name: "Continue with Convay" }).click();
        await (await popup).waitForEvent("close");

        await expect(tab.getByText("Other devices")).not.toBeVisible();
        expect(visits).toHaveLength(1);
        expect(visits[0].redirectUri).toBe(new URL("/convay-confirm.html", page.url()).toString());
        expect(await webStorageOf(page)).not.toContain(visits[0].assertion);
        expect(logged()).not.toContain(visits[0].assertion);
    });
});
