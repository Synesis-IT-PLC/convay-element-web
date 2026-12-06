/*
Copyright 2026 Synesis IT PLC

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE files in the repository root for full details.
*/

import { closeReleaseAnnouncementIfExists } from "@element-hq/element-web-playwright-common";
import { type Page } from "@playwright/test";

import { test, expect, tenancySkipReason } from "../../plugins/tenancy";
import { logIntoElement, logOutOfElement } from "../crypto/utils";

/** Everything the page keeps in local storage, session storage and IndexedDB, as one string. */
async function storedData(page: Page): Promise<string> {
    return page.evaluate(async () => {
        const parts = [JSON.stringify({ ...window.localStorage }), JSON.stringify({ ...window.sessionStorage })];
        for (const { name } of await indexedDB.databases()) {
            if (!name) continue;
            const db = await new Promise<IDBDatabase>((resolve, reject) => {
                const request = indexedDB.open(name);
                request.onsuccess = () => resolve(request.result);
                request.onerror = () => reject(request.error);
            });
            for (const store of Array.from(db.objectStoreNames)) {
                const records = await new Promise<unknown[]>((resolve, reject) => {
                    const request = db.transaction(store).objectStore(store).getAll();
                    request.onsuccess = () => resolve(request.result);
                    request.onerror = () => reject(request.error);
                });
                // Typed arrays and other binary values come out as "{}", which is fine: names and IDs are text.
                parts.push(`${name}/${store}: ${JSON.stringify(records)}`);
            }
            db.close();
        }
        return parts.join("\n");
    });
}

// EW-12: one browser, used by people of two organizations one after the other.
test.describe("Organization switch", () => {
    test.skip(tenancySkipReason !== null, tenancySkipReason ?? "");
    test.use({ displayName: "Alex Member" });

    test("signing in as someone from another organization leaves nothing of the previous user", async ({
        page,
        app,
        user,
        organizations,
    }) => {
        // Alex, in Alpha, has a room with a message in it.
        const roomId = await app.client.createRoom({ name: "Alpha plans" });
        await app.viewRoomByName("Alpha plans");
        await closeReleaseAnnouncementIfExists(page, "Introducing Sections");
        await app.client.sendMessage(roomId, "Shipment moves on Tuesday");
        await expect(page.getByText("Shipment moves on Tuesday")).toBeVisible();
        await page.getByRole("button", { name: "User menu" }).click();
        await expect(page.getByTestId("organization")).toHaveText("Alpha Trading");
        await page.keyboard.press("Escape");
        // The browser holds Alex's session, room and organization, which shows the check after the switch can see
        // them. The room's name is not saved yet: the sync store is written a while after the sync.
        const before = await storedData(page);
        for (const previous of [user.userId, roomId, organizations.alpha.id]) {
            expect(before).toContain(previous);
        }

        await logOutOfElement(page, true);
        await logIntoElement(page, organizations.outsider);
        await expect(page.getByRole("navigation", { name: "Room list" })).toBeVisible();

        // Bashir, in Beta, sees his own organization and nothing of Alex's.
        await page.getByRole("button", { name: "User menu" }).click();
        await expect(page.getByTestId("organization")).toHaveText("Beta Logistics");
        await expect(page.getByRole("menu", { name: "User menu" })).toContainText(organizations.outsider.userId);
        await page.keyboard.press("Escape");
        await expect(page.getByText("Alpha plans")).not.toBeVisible();
        await expect(page.getByText("Alex Member")).not.toBeVisible();

        // Nothing kept in the browser names Alex, Alpha or the room.
        const stored = await storedData(page);
        expect(stored).toContain(organizations.outsider.userId);
        for (const previous of [user.userId, roomId, "Alpha plans", "Alpha Trading", organizations.alpha.id]) {
            expect(stored, `stored data mentions ${previous}`).not.toContain(previous);
        }
    });
});
