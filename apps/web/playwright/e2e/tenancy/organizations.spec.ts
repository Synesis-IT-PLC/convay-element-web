/*
Copyright 2026 Synesis IT PLC

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE files in the repository root for full details.
*/

import { closeReleaseAnnouncementIfExists } from "@element-hq/element-web-playwright-common";
import { type Locator, type Page } from "@playwright/test";

import { type ElementAppPage } from "../../pages/ElementAppPage";
import { type Credentials } from "../../plugins/homeserver";
import { test, expect, tenancySkipReason } from "../../plugins/tenancy";
import { Filter } from "../../pages/Spotlight";

const NOT_IN_ORGANIZATION_PERSON = "This person is not in your organization, or the user ID does not exist";
const NO_ORGANIZATION = "You are not a member of an organization yet. Ask your organization's admin to add you";
const NOT_IN_ORGANIZATION_ROOM = "This room is not in your organization, or it does not exist";

/** Creates a room as `owner` through the client-server API, and gives its ID. */
async function createRoomAs(owner: Credentials, name: string): Promise<string> {
    const response = await fetch(`${owner.homeserverBaseUrl}/_matrix/client/v3/createRoom`, {
        method: "POST",
        headers: { "Authorization": `Bearer ${owner.accessToken}`, "Content-Type": "application/json" },
        body: JSON.stringify({ name, preset: "private_chat" }),
    });
    expect(response.ok).toBe(true);
    return ((await response.json()) as { room_id: string }).room_id;
}

/** Creates a room as the signed-in user and views it. */
async function createAndViewRoom(page: Page, app: ElementAppPage, name: string): Promise<void> {
    await app.client.createRoom({ name });
    await app.viewRoomByName(name);
    // The announcement of room list sections covers the right panel.
    await closeReleaseAnnouncementIfExists(page, "Introducing Sections");
}

/** Opens the invite dialog of the room being viewed. */
async function openInviteDialog(page: Page, app: ElementAppPage): Promise<Locator> {
    const rightPanel = await app.openRoomInfoPanel();
    await rightPanel.getByRole("menuitem", { name: "Invite" }).click();
    return page.getByRole("dialog");
}

/** Opens the start chat dialog from the room list. */
async function openStartChatDialog(page: Page): Promise<Locator> {
    await page
        .getByRole("navigation", { name: "Room list" })
        .getByLabel("Room options")
        .getByRole("button", { name: "New" })
        .click();
    await page.getByRole("menuitem", { name: "Start chat" }).click();
    return page.locator(".mx_InviteDialog_other");
}

/** Confirms an invite of a new contact. */
async function confirmInvite(dialog: Locator): Promise<void> {
    await expect(dialog.getByRole("heading", { name: "Invite new contacts to this chat?" })).toBeVisible();
    await dialog.getByRole("button", { name: "Invite" }).click();
}

/** Confirms a chat with a new contact. */
async function confirmNewChat(page: Page): Promise<void> {
    await expect(page.getByRole("heading", { name: "Start a chat with this new contact?" })).toBeVisible();
    await page.getByRole("button", { name: "Continue" }).click();
}

// Q-03: two organizations on a Synapse running the Convay tenancy module. The signed-in user is in Alpha with a
// colleague; Beta has an outsider.
test.describe("Organizations", () => {
    test.skip(tenancySkipReason !== null, tenancySkipReason ?? "");
    test.use({ displayName: "Alex Member" });

    test("people search finds colleagues and nobody from another organization", async ({
        app,
        user,
        organizations,
    }) => {
        const spotlight = await app.openSpotlight();
        await spotlight.filter(Filter.People);

        await spotlight.search("Amara");
        await expect(spotlight.results.filter({ hasText: "Amara Colleague" })).toBeVisible();

        await spotlight.search("Bashir");
        await expect(spotlight.dialog.getByText("No results")).toBeVisible();
        await expect(spotlight.results.filter({ hasText: "Bashir Outsider" })).toHaveCount(0);
    });

    test("the invite dialog suggests colleagues only and says why an outsider is refused", async ({
        page,
        app,
        user,
        organizations,
    }) => {
        await createAndViewRoom(page, app, "Alpha Room");
        const dialog = await openInviteDialog(page, app);
        const input = dialog.getByTestId("invite-dialog-input");

        await input.fill("Amara");
        await expect(dialog.getByRole("option", { name: /Amara Colleague/ })).toBeVisible();

        // Once the colleague's suggestion has gone, the outsider's would have shown by now.
        await input.fill("Bashir");
        await expect(dialog.getByRole("option", { name: /Amara Colleague/ })).toHaveCount(0);
        await expect(dialog.getByRole("option", { name: /Bashir Outsider/ })).toHaveCount(0);

        // Typed in full, the outsider's ID can still be picked; the server refuses the invite.
        await input.fill(organizations.outsider.userId);
        await input.press("Enter");
        await dialog.getByRole("button", { name: "Invite" }).click();
        await confirmInvite(dialog);
        await expect(dialog.getByText(NOT_IN_ORGANIZATION_PERSON)).toBeVisible();
    });

    test("a colleague picked from the suggestions is invited", async ({ page, app, user, organizations }) => {
        await createAndViewRoom(page, app, "Alpha Room");
        const dialog = await openInviteDialog(page, app);
        await dialog.getByTestId("invite-dialog-input").fill("Amara");
        await dialog.getByRole("option", { name: /Amara Colleague/ }).click();
        await dialog.getByRole("button", { name: "Invite" }).click();
        await confirmInvite(dialog);
        await expect(page.getByText("Alex Member invited Amara Colleague")).toBeVisible();
    });

    test("a chat with an outsider is refused with the reason", async ({ page, app, user, organizations }) => {
        const dialog = await openStartChatDialog(page);
        const input = dialog.getByTestId("invite-dialog-input");
        await input.fill(organizations.outsider.userId);
        await input.press("Enter");
        await dialog.getByRole("button", { name: "Go" }).click();
        await confirmNewChat(page);

        // The chat is created on the first message.
        await app.getComposerField().fill("Hello");
        await app.getComposerField().press("Enter");
        await expect(page.getByText(NOT_IN_ORGANIZATION_PERSON)).toBeVisible();
    });

    test("a chat with a colleague starts", async ({ page, app, user, organizations }) => {
        const dialog = await openStartChatDialog(page);
        await dialog.getByTestId("invite-dialog-input").fill("Amara");
        await dialog.getByRole("option", { name: /Amara Colleague/ }).click();
        await dialog.getByRole("button", { name: "Go" }).click();
        await confirmNewChat(page);

        await app.getComposerField().fill("Hello");
        await app.getComposerField().press("Enter");
        await expect(page.getByText("Alex Member invited Amara Colleague")).toBeVisible();
    });

    test("a link to another organization's room says it is not available", async ({
        page,
        app,
        user,
        organizations,
    }) => {
        const roomId = await createRoomAs(organizations.outsider, "Beta Room");
        await app.viewRoomById(roomId);
        await expect(page.getByRole("heading", { name: NOT_IN_ORGANIZATION_ROOM })).toBeVisible();
        await expect(page.getByRole("button", { name: /Join/ })).toHaveCount(0);
        await expect(page.getByText("Beta Room")).toHaveCount(0);
    });

    test("someone in no organization is told so when creating a room", async ({ page, app, user, organizations }) => {
        await organizations.admin.removeMember(organizations.alpha.id, user.userId);
        const dialog = await app.openCreateRoomDialog();
        await dialog.getByRole("textbox", { name: "Name" }).fill("Lone Room");
        await dialog.getByRole("button", { name: "Create room" }).click();
        await expect(page.getByRole("dialog").getByText(NO_ORGANIZATION)).toBeVisible();
    });
});
