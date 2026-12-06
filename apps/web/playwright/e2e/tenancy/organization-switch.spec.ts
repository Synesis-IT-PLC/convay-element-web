/*
Copyright 2026 Synesis IT PLC

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE files in the repository root for full details.
*/

import { closeReleaseAnnouncementIfExists } from "@element-hq/element-web-playwright-common";
import { type Page } from "@playwright/test";

import { type ElementAppPage } from "../../pages/ElementAppPage";
import { type Credentials } from "../../plugins/homeserver";
import { test, expect, tenancySkipReason } from "../../plugins/tenancy";
import { logIntoElement, logOutOfElement } from "../crypto/utils";

/** What the page keeps in local and session storage, and in IndexedDB, each as one string. */
async function storedData(page: Page): Promise<{ webStorage: string; indexedDb: string }> {
    return page.evaluate(async () => {
        const webStorage = JSON.stringify({ ...window.localStorage }) + JSON.stringify({ ...window.sessionStorage });
        const parts: string[] = [];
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
        return { webStorage, indexedDb: parts.join("\n") };
    });
}

const MESSAGE = "Shipment moves on Tuesday";

/**
 * Alex, in Alpha, has a room with a message in it, and the browser holds Alex's session, room and organization.
 * That shows the checks after the switch can see them, in web storage and in IndexedDB. Gives the room's ID.
 */
async function alexHasARoom(page: Page, app: ElementAppPage, alex: Credentials, alpha: string): Promise<string> {
    const roomId = await app.client.createRoom({ name: "Alpha plans" });
    await app.viewRoomByName("Alpha plans");
    await closeReleaseAnnouncementIfExists(page, "Introducing Sections");
    await app.client.sendMessage(roomId, MESSAGE);
    await expect(page.getByText(MESSAGE)).toBeVisible();
    await page.getByRole("button", { name: "User menu" }).click();
    await expect(page.getByTestId("organization")).toHaveText("Alpha Trading");
    await page.keyboard.press("Escape");

    const { webStorage } = await storedData(page);
    expect(webStorage).toContain(alex.userId);
    expect(webStorage).toContain(alpha);
    // The sync store keeps the room's members as soon as they are loaded; its other data follows later.
    await expect.poll(async () => (await storedData(page)).indexedDb).toContain(roomId);
    return roomId;
}

/** Bashir, in Beta, is signed in and sees and keeps nothing of Alex's. */
async function bashirSeesNothingOfAlex(
    page: Page,
    bashir: Credentials,
    previous: { alex: Credentials; roomId: string; alpha: string },
): Promise<void> {
    await expect(page.getByRole("navigation", { name: "Room list" })).toBeVisible();
    await page.getByRole("button", { name: "User menu" }).click();
    await expect(page.getByTestId("organization")).toHaveText("Beta Logistics");
    await expect(page.getByRole("menu", { name: "User menu" })).toContainText(bashir.userId);
    await page.keyboard.press("Escape");
    for (const text of ["Alpha plans", "Alex Member", "Alpha Trading", MESSAGE]) {
        await expect(page.getByText(text)).toHaveCount(0);
    }

    const { webStorage, indexedDb } = await storedData(page);
    expect(webStorage).toContain(bashir.userId);
    const stored = webStorage + indexedDb;
    for (const text of [
        previous.alex.userId,
        previous.roomId,
        previous.alpha,
        "Alpha plans",
        "Alpha Trading",
        MESSAGE,
    ]) {
        expect(stored, `stored data mentions ${text}`).not.toContain(text);
    }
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
        const roomId = await alexHasARoom(page, app, user, organizations.alpha.id);

        await logOutOfElement(page, true);
        await logIntoElement(page, organizations.outsider);
        const previous = { alex: user, roomId, alpha: organizations.alpha.id };
        await bashirSeesNothingOfAlex(page, organizations.outsider, previous);

        // Nothing comes back when the app is loaded again. In a new tab: the test's sign-in fixture writes Alex's
        // credentials into storage on every load of the first one.
        const newTab = await page.context().newPage();
        await newTab.goto("/");
        // Element runs in one tab at a time, and may ask to take over from the first.
        const takeOver = newTab.getByRole("button", { name: "Continue" });
        const roomList = newTab.getByRole("navigation", { name: "Room list" });
        await expect(takeOver.or(roomList)).toBeVisible();
        if (await takeOver.isVisible()) await takeOver.click();
        await bashirSeesNothingOfAlex(newTab, organizations.outsider, previous);
    });

    test("a session ended by the server leaves nothing for the next user", async ({
        page,
        app,
        user,
        organizations,
    }) => {
        const roomId = await alexHasARoom(page, app, user, organizations.alpha.id);

        // Alex's session is ended elsewhere, as when an account is removed from its organization.
        const response = await fetch(`${user.homeserverBaseUrl}/_matrix/client/v3/logout`, {
            method: "POST",
            headers: { Authorization: `Bearer ${user.accessToken}` },
        });
        expect(response.ok).toBe(true);
        await expect(page.getByRole("heading", { name: "Device removed" })).toBeVisible();
        await page.getByRole("button", { name: "OK" }).click();

        await logIntoElement(page, organizations.outsider);
        await bashirSeesNothingOfAlex(page, organizations.outsider, {
            alex: user,
            roomId,
            alpha: organizations.alpha.id,
        });
    });
});
