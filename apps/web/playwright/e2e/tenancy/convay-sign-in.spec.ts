/*
Copyright 2026 Synesis IT PLC

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE files in the repository root for full details.
*/

import { test, expect, tenancySkipReason } from "../../plugins/tenancy";
import {
    CONVAY_PAGE,
    consoleOf,
    convaySignIn,
    loginResponsesOf,
    standInForConvay,
    webStorageOf,
} from "../../plugins/tenancy/convay";
import { type ConvaySynapseContainer } from "../../testcontainers/convay-tenancy";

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
        const loginResponses = loginResponsesOf(page);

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
        // Nor the session it was exchanged for.
        expect(loginResponses()).toHaveLength(2);
        for (const secret of loginResponses()) expect(logged()).not.toContain(secret);
    });

    test("a link carrying another homeserver, a login token or a password has no effect", async ({
        page,
        homeserver,
        organizations,
    }) => {
        const elsewhere: string[] = [];
        const logins: string[] = [];
        const flowsFrom: string[] = [];
        page.on("request", (request) => {
            const url = new URL(request.url());
            if (url.hostname.endsWith("evil.test")) elsewhere.push(request.url());
            if (!url.pathname.endsWith("/login")) return;
            if (request.method() === "POST") logins.push(request.url());
            else flowsFrom.push(url.origin);
        });
        await page.context().route("https://*.evil.test/**", (route) => route.abort());

        const params = new URLSearchParams({
            hs_url: "https://hs.evil.test",
            is_url: "https://is.evil.test",
            loginToken: "syl_ready_made_session",
            access_token: "syt_ready_made_session",
            user_id: organizations.colleague.userId,
            username: organizations.colleague.userId,
            password: "password",
        });
        await page.goto(`/?${params}#/login`);

        // Still the configured homeserver's sign-in page, and nobody signed in.
        await expect(page.getByRole("button", { name: "Continue with Convay" })).toBeVisible();
        expect(flowsFrom).toContain(new URL(homeserver.baseUrl).origin);
        expect(await page.evaluate(() => localStorage.getItem("mx_user_id"))).toBeNull();
        expect(logins).toEqual([]);
        expect(elsewhere).toEqual([]);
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

test.describe("Confirming with Convay where a password is offered too (S-09)", () => {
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
