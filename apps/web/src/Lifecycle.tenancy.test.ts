/*
Copyright 2026 Synesis IT PLC

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE files in the repository root for full details.
*/

// @vitest-environment happy-dom

// Convay multi-tenancy rules in Lifecycle: no guest registration (EW-05), and no
// identity server from an earlier session when identity-server features are off
// (EW-03).

import { vi, describe, it, expect, beforeEach, afterEach } from "vitest";
import * as MatrixJs from "matrix-js-sdk/src/matrix";
import { mockPlatformPeg } from "test-utils";

import * as Lifecycle from "./Lifecycle";
import { MatrixClientPeg } from "./MatrixClientPeg";
import Modal from "./Modal";
import SettingsStore from "./settings/SettingsStore";
import { UIFeature } from "./settings/UIFeature";
import * as StorageAccess from "./utils/StorageAccess";
import * as createMatrixClientModule from "./utils/createMatrixClient";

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
});
