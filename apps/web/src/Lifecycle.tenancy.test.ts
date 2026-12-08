/*
Copyright 2026 Synesis IT PLC

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE files in the repository root for full details.
*/

// @vitest-environment happy-dom

// Convay multi-tenancy rules in Lifecycle: no guest registration (EW-05), no
// identity server from an earlier session when identity-server features are off
// (EW-03), and signing in with a Convay assertion (S-04).

import { vi, describe, it, expect, beforeEach, afterEach } from "vitest";
import * as MatrixJs from "matrix-js-sdk/src/matrix";
import { mockPlatformPeg } from "test-utils";

import * as Lifecycle from "./Lifecycle";
import * as Login from "./Login";
import SdkConfig from "./SdkConfig";
import { MatrixClientPeg } from "./MatrixClientPeg";
import Modal from "./Modal";
import SettingsStore from "./settings/SettingsStore";
import { UIFeature } from "./settings/UIFeature";
import * as StorageAccess from "./utils/StorageAccess";
import * as createMatrixClientModule from "./utils/createMatrixClient";
import { PENDING_SIGN_IN_KEY } from "./utils/tenancy/convayAssertion";
import { collectReturned, takeFromAddress } from "./utils/tenancy/convayReturn";

describe("Lifecycle tenancy rules", () => {
    beforeEach(() => {
        vi.restoreAllMocks();
        mockPlatformPeg();
        localStorage.clear();
        vi.spyOn(StorageAccess, "idbLoad").mockResolvedValue(null);
        vi.spyOn(MatrixClientPeg, "set").mockImplementation(() => {});
        vi.spyOn(Modal, "createDialog").mockReturnValue(
            // @ts-ignore allow bad mock
            { finished: Promise.resolve([true]) },
        );
    });

    afterEach(() => {
        localStorage.clear();
    });

    it("EW-05: no guest account is registered, even with guest access requested", async () => {
        const createClient = vi.spyOn(MatrixJs, "createClient");
        const createClientWithCreds = vi.spyOn(createMatrixClientModule, "createClientWithCreds");

        const started = await Lifecycle.loadSession({
            enableGuest: true,
            guestHsUrl: "https://hs.example",
        });

        expect(started).toBe(false);
        expect(MatrixClientPeg.set).not.toHaveBeenCalled();
        // No client is created, so no guest registration request is sent.
        expect(createClient).not.toHaveBeenCalled();
        expect(createClientWithCreds).not.toHaveBeenCalled();
    });

    it("EW-03: a stored identity server is ignored when identity-server features are off", async () => {
        localStorage.setItem("mx_is_url", "https://is.example");
        const realGetValue = SettingsStore.getValue.bind(SettingsStore);
        // @ts-ignore narrowing the mock to the one setting under test
        vi.spyOn(SettingsStore, "getValue").mockImplementation((name: string, ...rest: unknown[]) =>
            // @ts-ignore pass-through for every other setting
            name === UIFeature.IdentityServer ? false : realGetValue(name, ...rest),
        );

        const session = await Lifecycle.getStoredSessionVars();

        expect(session.isUrl).toBeUndefined();
        expect(localStorage.getItem("mx_is_url")).toBeNull();
    });

    it("keeps a stored identity server when identity-server features are on", async () => {
        localStorage.setItem("mx_is_url", "https://is.example");

        const session = await Lifecycle.getStoredSessionVars();

        expect(session.isUrl).toBe("https://is.example");
    });

    describe("S-04: signing in with a Convay assertion", () => {
        const assertion = [{ alg: "EdDSA" }, { sub: "@alice:example.org" }]
            .map((part) => Buffer.from(JSON.stringify(part)).toString("base64url"))
            .concat("c2ln")
            .join(".");

        function comeBack(state: string): void {
            window.history.replaceState(null, "", `/#convay_assertion=${assertion}&convay_state=${state}`);
            takeFromAddress();
        }

        beforeEach(() => {
            SdkConfig.add({ convay_sign_in: { assertion_url: "https://convay.example.com/assertion" } });
            sessionStorage.setItem(
                PENDING_SIGN_IN_KEY,
                JSON.stringify({ state: "s1", verifier: "v".repeat(64), created: Date.now() }),
            );
        });

        afterEach(() => {
            SdkConfig.reset();
            sessionStorage.clear();
            collectReturned();
        });

        it("does nothing when the app was not loaded with an assertion", async () => {
            const send = vi.spyOn(Login, "sendLoginRequest");
            expect(await Lifecycle.attemptConvayAssertionLogin("https://hs.example", undefined)).toBe(false);
            expect(send).not.toHaveBeenCalled();
            expect(Modal.createDialog).not.toHaveBeenCalled();
        });

        it("presents the assertion with the kept verifier, and stores the session", async () => {
            comeBack("s1");
            const send = vi.spyOn(Login, "sendLoginRequest").mockResolvedValue({
                homeserverUrl: "https://hs.example",
                userId: "@alice:example.org",
                deviceId: "DEV",
                accessToken: "secret-token",
            });

            expect(await Lifecycle.attemptConvayAssertionLogin("https://hs.example", undefined, "Chat web")).toBe(true);

            expect(send).toHaveBeenCalledWith("https://hs.example", undefined, "com.convay.login.assertion", {
                identifier: { type: "m.id.user", user: "@alice:example.org" },
                assertion,
                verifier: "v".repeat(64),
                initial_device_display_name: "Chat web",
            });
            expect(localStorage.getItem("mx_user_id")).toBe("@alice:example.org");
            expect(sessionStorage.getItem("mx_fresh_login")).toBe("true");
            // Nothing of the assertion or the verifier is kept.
            expect(sessionStorage.getItem(PENDING_SIGN_IN_KEY)).toBeNull();
            for (const store of [localStorage, sessionStorage]) {
                for (let i = 0; i < store.length; i++) {
                    const value = store.getItem(store.key(i)!) ?? "";
                    expect(value).not.toContain(assertion);
                    expect(value).not.toContain("v".repeat(64));
                }
            }
        });

        it("says so, without sending anything, when the link was not started in this tab", async () => {
            comeBack("not-this-tab");
            const send = vi.spyOn(Login, "sendLoginRequest");

            expect(await Lifecycle.attemptConvayAssertionLogin("https://hs.example", undefined)).toBe(false);

            expect(send).not.toHaveBeenCalled();
            expect(Modal.createDialog).toHaveBeenCalled();
        });

        function shownMessage(): unknown {
            return vi.mocked(Modal.createDialog).mock.calls.at(-1)?.[1]?.description;
        }

        it("says so when the homeserver refuses the assertion, without speaking of a password", async () => {
            comeBack("s1");
            vi.spyOn(Login, "sendLoginRequest").mockRejectedValue(
                new MatrixJs.MatrixError({ errcode: "M_FORBIDDEN", error: "Invalid username or password" }, 403),
            );

            expect(await Lifecycle.attemptConvayAssertionLogin("https://hs.example", undefined)).toBe(false);

            expect(shownMessage()).toBe(
                "The server did not accept this sign-in from Convay. Try again, and if it happens again, ask your " +
                    "organisation's administrator whether your account has access.",
            );
            expect(localStorage.getItem("mx_user_id")).toBeNull();
        });

        it("says the account is deactivated when it is", async () => {
            comeBack("s1");
            vi.spyOn(Login, "sendLoginRequest").mockRejectedValue(
                new MatrixJs.MatrixError(
                    { errcode: "M_USER_DEACTIVATED", error: "This account has been deactivated" },
                    403,
                ),
            );

            expect(await Lifecycle.attemptConvayAssertionLogin("https://hs.example", undefined)).toBe(false);

            expect(shownMessage()).toBe("This account has been deactivated.");
        });
    });
});
