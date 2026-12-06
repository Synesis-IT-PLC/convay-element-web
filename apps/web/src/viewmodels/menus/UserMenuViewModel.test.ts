/*
 * Copyright 2026 Element Creations Ltd.
 *
 * SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
 * Please see LICENSE files in the repository root for full details.
 */

// @vitest-environment happy-dom

import { MatrixError, type MatrixClient } from "matrix-js-sdk/src/matrix";
import { vi, describe, it, expect, beforeEach, afterEach, type MockedObject } from "vitest";
import { waitFor } from "test-utils-rtl";
import {
    getMockClientWithEventEmitter,
    mockClientMethodsServer,
    mockClientMethodsUser,
    TestSDKContext,
    tearDownAfterTest,
} from "test-utils";

import { UserMenuViewModel } from "./UserMenuViewModel";
import { MatrixDispatcher } from "../../dispatcher/dispatcher";
import { SDKContextClass } from "../../contexts/SDKContextClass";
import SdkConfig from "../../SdkConfig";
import { Action } from "../../dispatcher/actions";
import { UserTab } from "../../components/views/dialogs/UserTab";
import Modal from "../../Modal";
import FeedbackDialog from "../../components/views/dialogs/FeedbackDialog";
import { type OwnProfileStore } from "../../stores/OwnProfileStore";
import { ORGANIZATION_STORAGE_KEY } from "../../utils/tenancy/organization";

describe("UserMenuViewModel", () => {
    let dispatcher: MatrixDispatcher;
    let client: MockedObject<MatrixClient>;
    let mockOwnProfileStore: OwnProfileStore;
    let sdkContext: TestSDKContext;

    beforeEach(() => {
        dispatcher = new MatrixDispatcher();
        client = getMockClientWithEventEmitter({
            ...mockClientMethodsUser(),
            ...mockClientMethodsServer(),
            getAuthMetadata: vi.fn(),
            getExtendedProfileProperty: vi.fn().mockResolvedValue(undefined),
            setExtendedProfileProperty: vi.fn().mockResolvedValue(undefined),
            deleteExtendedProfileProperty: vi.fn().mockResolvedValue(undefined),
            getSyncState: vi.fn().mockReturnValue("SYNCING"),
        });
        sdkContext = new TestSDKContext();
        // @ts-ignore UserMenuViewModel uses SDKContext in the constructor
        SDKContextClass.instance = sdkContext;
        sdkContext._client = client;

        mockOwnProfileStore = {
            displayName: "Sally Sanderson",
            userStatus: undefined,
            getHttpAvatarUrl: vi.fn().mockReturnValue("https://foo.dummy/avatar.png"),
            on: vi.fn(),
            off: vi.fn(),
        } as unknown as OwnProfileStore;
    });
    afterEach(() => {
        vi.resetAllMocks();
        SdkConfig.reset();
        SDKContextClass.instance.onLoggedOut();
    });

    it("should generate a menu options for a logged in client", () => {
        const vm = new UserMenuViewModel({ ownProfileStore: mockOwnProfileStore }, dispatcher, client, true);
        tearDownAfterTest(vm);
        vm.setOpen(true);
        expect(vm.getSnapshot().userId).toEqual("@alice:domain");
        expect(vm.getSnapshot().displayName).toEqual("Sally Sanderson");
        expect(vm.getSnapshot().avatarUrl).toEqual("https://foo.dummy/avatar.png");
        expect(vm.getSnapshot().showAvatar).toEqual(true);
        expect(vm.getSnapshot().expanded).toEqual(false);
    });

    it("should not call the auth metadata endpoint", () => {
        const vm = new UserMenuViewModel({ ownProfileStore: mockOwnProfileStore }, dispatcher, client, true);
        tearDownAfterTest(vm);
        vm.setOpen(true);
        expect(client.getAuthMetadata).not.toHaveBeenCalled();
        expect(vm.getSnapshot()).not.toHaveProperty("manageAccountHref");
    });

    it("should generate a menu options for a guest", () => {
        client.isGuest.mockReturnValue(true);
        const vm = new UserMenuViewModel({ ownProfileStore: mockOwnProfileStore }, dispatcher, client, true);
        tearDownAfterTest(vm);
        vm.setOpen(true);
        expect(vm.getSnapshot().displayName).toEqual("Sally Sanderson");
        expect(vm.getSnapshot().showAvatar).toEqual(false);
        expect(vm.getSnapshot().showUserStatus).toEqual(false);
    });

    it("should generate a menu options that include feedback", () => {
        SdkConfig.put({ bug_report_endpoint_url: "https://example.org" });
        const vm = new UserMenuViewModel({ ownProfileStore: mockOwnProfileStore }, dispatcher, client, true);
        tearDownAfterTest(vm);
        vm.setOpen(true);
        expect(vm.getSnapshot().actions.openFeedback).toEqual(true);
    });

    it("should generate a menu options that includes a home page", () => {
        SdkConfig.put({ embedded_pages: { home_url: "https://example.org" } });
        const vm = new UserMenuViewModel({ ownProfileStore: mockOwnProfileStore }, dispatcher, client, true);
        tearDownAfterTest(vm);
        vm.setOpen(true);
        expect(vm.getSnapshot().actions.openHomePage).toEqual(true);
    });

    it("can toggle menu", () => {
        const vm = new UserMenuViewModel({ ownProfileStore: mockOwnProfileStore }, dispatcher, client, true);
        tearDownAfterTest(vm);
        vm.setOpen(true);
        expect(vm.getSnapshot().open).toEqual(true);
        vm.setOpen(false);
        expect(vm.getSnapshot().open).toEqual(false);
    });

    it("can toggle expanded state", () => {
        const vm = new UserMenuViewModel({ ownProfileStore: mockOwnProfileStore }, dispatcher, client, true);
        tearDownAfterTest(vm);
        vm.setExpanded(true);
        expect(vm.getSnapshot().expanded).toEqual(true);
        vm.setExpanded(false);
        expect(vm.getSnapshot().expanded).toEqual(false);
    });

    it("can open the home menu", async () => {
        SdkConfig.put({ embedded_pages: { home_url: "https://example.org" } });
        const vm = new UserMenuViewModel({ ownProfileStore: mockOwnProfileStore }, dispatcher, client, true);
        tearDownAfterTest(vm);
        const dispatcherSpy = vi.fn();
        dispatcher.register(dispatcherSpy);
        vm.setOpen(true);
        vm.openHomePage();
        await waitFor(() =>
            expect(dispatcherSpy).toHaveBeenCalledWith({
                action: Action.ViewHomePage,
            }),
        );
    });

    it("can open the 'link new device' settings menu", async () => {
        const vm = new UserMenuViewModel({ ownProfileStore: mockOwnProfileStore }, dispatcher, client, true);
        tearDownAfterTest(vm);
        const dispatcherSpy = vi.fn();
        dispatcher.register(dispatcherSpy);
        vm.setOpen(true);
        vm.linkNewDevice();
        await waitFor(() =>
            expect(dispatcherSpy).toHaveBeenCalledWith({
                action: Action.ViewUserSettings,
                initialTabId: UserTab.SessionManager,
                props: { showMsc4108QrCode: true },
            }),
        );
    });

    it("can open the 'security' settings menu", async () => {
        const vm = new UserMenuViewModel({ ownProfileStore: mockOwnProfileStore }, dispatcher, client, true);
        tearDownAfterTest(vm);
        const dispatcherSpy = vi.fn();
        dispatcher.register(dispatcherSpy);
        vm.setOpen(true);
        vm.openSecurity();
        await waitFor(() =>
            expect(dispatcherSpy).toHaveBeenCalledWith({
                action: Action.ViewUserSettings,
                initialTabId: UserTab.Security,
            }),
        );
    });

    it("can open the 'feedback' settings menu", async () => {
        vi.spyOn(Modal, "createDialog");
        SdkConfig.put({ bug_report_endpoint_url: "https://example.org" });
        const vm = new UserMenuViewModel({ ownProfileStore: mockOwnProfileStore }, dispatcher, client, true);
        tearDownAfterTest(vm);
        const dispatcherSpy = vi.fn();
        dispatcher.register(dispatcherSpy);
        vm.setOpen(true);
        vm.openFeedback();
        expect(Modal.createDialog).toHaveBeenCalledWith(FeedbackDialog);
    });

    it("can open the settings menu", async () => {
        const vm = new UserMenuViewModel({ ownProfileStore: mockOwnProfileStore }, dispatcher, client, true);
        tearDownAfterTest(vm);
        const dispatcherSpy = vi.fn();
        dispatcher.register(dispatcherSpy);
        vm.setOpen(true);
        vm.openSettings();
        await waitFor(() =>
            expect(dispatcherSpy).toHaveBeenCalledWith({
                action: Action.ViewUserSettings,
            }),
        );
    });

    it("can clear a user status", async () => {
        client.getExtendedProfileProperty.mockResolvedValue({ emoji: "🧪", text: "Testing" });
        const vm = new UserMenuViewModel({ ownProfileStore: mockOwnProfileStore }, dispatcher, client, true);
        tearDownAfterTest(vm);
        vm.setOpen(true);
        vm.clearStatus();
        await waitFor(() =>
            expect(client.deleteExtendedProfileProperty).toHaveBeenCalledWith("org.matrix.msc4426.status"),
        );
    });

    it("should be able to open the createAccount screen as a guest", async () => {
        client.isGuest.mockReturnValue(true);
        const dispatcherSpy = vi.fn();
        dispatcher.register(dispatcherSpy);
        const vm = new UserMenuViewModel({ ownProfileStore: mockOwnProfileStore }, dispatcher, client, true);
        tearDownAfterTest(vm);
        vm.setOpen(true);
        vm.createAccount();
        await waitFor(() =>
            expect(dispatcherSpy).toHaveBeenCalledWith({
                action: "start_registration",
            }),
        );
    });

    it("should be able to open the onSignIn screen as a guest", async () => {
        client.isGuest.mockReturnValue(true);
        const dispatcherSpy = vi.fn();
        dispatcher.register(dispatcherSpy);
        const vm = new UserMenuViewModel({ ownProfileStore: mockOwnProfileStore }, dispatcher, client, true);
        tearDownAfterTest(vm);
        vm.setOpen(true);
        vm.signIn();
        await waitFor(() =>
            expect(dispatcherSpy).toHaveBeenCalledWith({
                action: "start_login",
            }),
        );
    });
    describe("the user's organization (Convay tenancy, EW-09)", () => {
        let authedRequest: ReturnType<typeof vi.fn>;
        const memberships = (...list: Array<{ name: string | null; role?: string; tenant_status?: string }>) => ({
            user_id: "@user:example.org",
            memberships: list.map((m, i) => ({
                tenant_id: `org-${i}`,
                name: m.name,
                role: m.role ?? "member",
                tenant_status: m.tenant_status ?? "active",
            })),
        });

        beforeEach(() => {
            authedRequest = vi.fn();
            // The mocked client has no HTTP API; the organization is the only request made through it here.
            (client as unknown as { http: unknown }).http = { authedRequest };
            window.localStorage.removeItem(ORGANIZATION_STORAGE_KEY);
            // The organization is kept only while this user is the one signed in.
            window.localStorage.setItem("mx_user_id", client.getSafeUserId());
        });

        it("shows the name of the organization the user is a member of", async () => {
            authedRequest.mockResolvedValue(
                memberships({ name: "Guest Org", role: "guest" }, { name: "Alpha Ltd" }, { name: "Other" }),
            );
            const vm = new UserMenuViewModel({ ownProfileStore: mockOwnProfileStore }, dispatcher, client, true);
            tearDownAfterTest(vm);

            await waitFor(() => expect(vm.getSnapshot().organizationName).toEqual("Alpha Ltd"));
            expect(authedRequest.mock.calls[0][1]).toEqual("/memberships");
        });

        it("shows it at once on the next page load, from storage", async () => {
            authedRequest.mockResolvedValue(memberships({ name: "Alpha Ltd" }));
            const first = new UserMenuViewModel({ ownProfileStore: mockOwnProfileStore }, dispatcher, client, true);
            tearDownAfterTest(first);
            await waitFor(() => expect(first.getSnapshot().organizationName).toEqual("Alpha Ltd"));

            authedRequest.mockReturnValue(new Promise(() => {}));
            const next = new UserMenuViewModel({ ownProfileStore: mockOwnProfileStore }, dispatcher, client, true);
            tearDownAfterTest(next);
            expect(next.getSnapshot().organizationName).toEqual("Alpha Ltd");
        });

        it("does not show an organization stored for another user", () => {
            window.localStorage.setItem(
                ORGANIZATION_STORAGE_KEY,
                JSON.stringify({ userId: "@someone-else:example.org", id: "org-x", name: "Not yours" }),
            );
            authedRequest.mockReturnValue(new Promise(() => {}));
            const vm = new UserMenuViewModel({ ownProfileStore: mockOwnProfileStore }, dispatcher, client, true);
            tearDownAfterTest(vm);

            expect(vm.getSnapshot().organizationName).toBeUndefined();
        });

        it.each([
            ["no membership", memberships()],
            ["only a guest membership", memberships({ name: "Guest Org", role: "guest" })],
            ["a suspended organization", memberships({ name: "Alpha Ltd", tenant_status: "suspended" })],
            ["an organization with no name yet", memberships({ name: null })],
        ])("shows no organization for %s", async (_, response) => {
            authedRequest.mockResolvedValue(response);
            const vm = new UserMenuViewModel({ ownProfileStore: mockOwnProfileStore }, dispatcher, client, true);
            tearDownAfterTest(vm);

            await waitFor(() => expect(authedRequest).toHaveBeenCalled());
            await Promise.resolve();
            expect(vm.getSnapshot().organizationName).toBeUndefined();
        });

        it("shows a new name when the menu is opened again", async () => {
            authedRequest.mockResolvedValue(memberships({ name: "Alpha Ltd" }));
            const vm = new UserMenuViewModel({ ownProfileStore: mockOwnProfileStore }, dispatcher, client, true);
            tearDownAfterTest(vm);
            await waitFor(() => expect(vm.getSnapshot().organizationName).toEqual("Alpha Ltd"));

            authedRequest.mockResolvedValue(memberships({ name: "Alpha Trading Ltd" }));
            vm.setOpen(true);
            await waitFor(() => expect(vm.getSnapshot().organizationName).toEqual("Alpha Trading Ltd"));
        });

        it("keeps the stored organization on a server without the module", async () => {
            authedRequest.mockResolvedValueOnce(memberships({ name: "Alpha Ltd" }));
            const vm = new UserMenuViewModel({ ownProfileStore: mockOwnProfileStore }, dispatcher, client, true);
            tearDownAfterTest(vm);
            await waitFor(() => expect(vm.getSnapshot().organizationName).toEqual("Alpha Ltd"));

            authedRequest.mockRejectedValue(new MatrixError({ errcode: "M_UNRECOGNIZED" }, 404));
            vm.setOpen(true);
            await waitFor(() => expect(authedRequest).toHaveBeenCalledTimes(2));
            await Promise.resolve();
            expect(vm.getSnapshot().organizationName).toEqual("Alpha Ltd");
        });

        it("does not ask for a guest", () => {
            client.isGuest.mockReturnValue(true);
            const vm = new UserMenuViewModel({ ownProfileStore: mockOwnProfileStore }, dispatcher, client, true);
            tearDownAfterTest(vm);

            expect(authedRequest).not.toHaveBeenCalled();
        });
    });
});
