/*
Copyright 2026 Synesis IT PLC

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE files in the repository root for full details.
*/

import { test, expect, tenancySkipReason } from "../../plugins/tenancy";
import { convaySignIn, signInElsewhere, standInForConvay } from "../../plugins/tenancy/convay";
import { type ConvaySynapseContainer } from "../../testcontainers/convay-tenancy";

// Its own file: a homeserver setting needs a worker of its own.
test.use({
    displayName: "Alice",
    config: convaySignIn,
    // As on a Convay deployment: nobody has a password to confirm with.
    synapseConfig: { password_config: { enabled: false } },
});

test.describe("Confirming with Convay, with passwords turned off (S-09)", () => {
    test.skip(tenancySkipReason !== null, tenancySkipReason ?? "");

    test("removing another device", async ({ page, app, context, homeserver, _homeserver, user }) => {
        const convay = _homeserver as ConvaySynapseContainer;
        const visits = await standInForConvay(context, convay, () => user.userId);
        const other = await signInElsewhere(homeserver.baseUrl, convay, user.userId);

        await app.settings.openUserSettings("Devices");
        const tab = page.locator(".mx_SettingsTab");
        const otherDevice = tab.locator(".mx_FilteredDeviceList_listItem").filter({ hasText: other });
        await otherDevice.getByRole("button", { name: "Show details" }).click();
        await otherDevice.getByRole("button", { name: "Remove this session" }).click();
        await page.getByRole("dialog").getByRole("button", { name: "Remove 1 device" }).click();

        const dialog = page.getByRole("dialog").last();
        await expect(dialog.getByText("Confirm your identity with Convay to continue.")).toBeVisible();
        await expect(dialog.getByLabel("Password")).toHaveCount(0);
        const popup = page.waitForEvent("popup");
        await dialog.getByRole("button", { name: "Continue with Convay" }).click();
        await (await popup).waitForEvent("close");

        await expect(tab.getByText("Other devices")).not.toBeVisible();
        expect(visits).toHaveLength(1);
    });

    test("resetting the cryptographic identity", async ({ page, app, context, _homeserver, user }) => {
        const visits = await standInForConvay(context, _homeserver as ConvaySynapseContainer, () => user.userId);
        // The first upload of cross-signing keys needs no confirmation.
        await app.client.bootstrapCrossSigning(user);
        const masterKey = (): Promise<string> =>
            app.client.evaluate(async (cli) => {
                const userId = cli.getSafeUserId();
                const keys = await cli.downloadKeysForUsers([userId]);
                return Object.values(keys.master_keys![userId].keys)[0];
            });
        const before = await masterKey();

        const encryptionTab = await app.settings.openUserSettings("Encryption");
        await encryptionTab.getByRole("button", { name: "Reset digital identity" }).click();
        await encryptionTab.getByRole("button", { name: "Continue" }).click();

        const popup = page.waitForEvent("popup");
        await page.getByRole("button", { name: "Continue with Convay" }).click();
        await (await popup).waitForEvent("close");

        await expect(async () => expect(await masterKey()).not.toEqual(before)).toPass();
        expect(visits).toHaveLength(1);
    });
});
