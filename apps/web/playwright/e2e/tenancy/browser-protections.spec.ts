/*
Copyright 2026 Synesis IT PLC

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE files in the repository root for full details.
*/

import { closeReleaseAnnouncementIfExists } from "@element-hq/element-web-playwright-common";
import { type Page } from "@playwright/test";

import { type ElementAppPage } from "../../pages/ElementAppPage";
import { getSampleFilePath } from "../../sample-files";
import { test, expect, tenancySkipReason } from "../../plugins/tenancy";

/** Creates an encrypted room, views it and sends a file into it from the composer. */
async function sendFile(page: Page, app: ElementAppPage, file: string): Promise<void> {
    await app.client.createRoom({
        name: "Shipping",
        initial_state: [{ type: "m.room.encryption", state_key: "", content: { algorithm: "m.megolm.v1.aes-sha2" } }],
    });
    await app.viewRoomByName("Shipping");
    await closeReleaseAnnouncementIfExists(page, "Introducing Sections");
    await app.composerUploadFiles("room", getSampleFilePath(file));
    await expect(page.locator(".mx_EventTile").last().getByRole("status")).toHaveAccessibleName(
        "Your message was sent",
    );
}

// S-19: the parts of Element that run in their own pages, under the Element host's policies for them. The fixture
// fails a test on any policy violation in any frame.
test.describe("Browser protections", () => {
    test.skip(tenancySkipReason !== null, tenancySkipReason ?? "");

    test("an encrypted file is downloaded through the sandboxed download page", async ({ page, app, user }) => {
        await sendFile(page, app, "schedule.pdf");

        const download = page.waitForEvent("download");
        const tile = page.locator(".mx_EventTile").last();
        await tile.hover();
        await tile.getByTestId("event-tile-slot-actionBar").getByRole("button", { name: "Download" }).click();
        expect((await download).suggestedFilename()).toBe("schedule.pdf");
    });

    test("a PDF opens in the sandboxed viewer", async ({ page, app, user }) => {
        await sendFile(page, app, "schedule.pdf");

        const tile = page.locator(".mx_EventTile").last();
        await tile.hover();
        await tile.getByRole("button", { name: "Open PDF" }).click();
        const viewer = page.getByRole("complementary").frameLocator("iframe");
        await expect(viewer.getByText("Delivery schedule")).toBeVisible();
    });
});
