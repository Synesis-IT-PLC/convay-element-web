/*
Copyright 2026 Synesis IT PLC

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE files in the repository root for full details.
*/

// @vitest-environment happy-dom

import { afterEach, describe, expect, it, vi } from "vitest";
import { MatrixError, Room } from "matrix-js-sdk/src/matrix";

import { stubClient } from "test-utils";
import Modal from "../Modal";
import ErrorDialog from "../components/views/dialogs/ErrorDialog";
import { upgradeRoom } from "./RoomUpgrade";

describe("upgradeRoom", () => {
    afterEach(() => {
        vi.restoreAllMocks();
    });

    function refusedUpgrade(error: Error): Room {
        const client = stubClient();
        client.upgradeRoom = vi.fn().mockRejectedValue(error);
        vi.spyOn(Modal, "createDialog").mockReturnValue({ close: vi.fn(), finished: Promise.resolve([]) } as any);
        return new Room("!room:server", client, client.getSafeUserId());
    }

    it("explains an upgrade refused by the organization", async () => {
        const error = new MatrixError(
            { "errcode": "M_FORBIDDEN", "error": "server text", "com.convay.error": "CONVAY_UPGRADE_NOT_ALLOWED" },
            403,
        );
        const room = refusedUpgrade(error);

        await expect(upgradeRoom(room, "12", false, true, false)).rejects.toBe(error);

        expect(Modal.createDialog).toHaveBeenCalledWith(ErrorDialog, {
            title: "Error upgrading room",
            description:
                "This upgrade would take the room out of your organization, or carry over its room directory listing or address",
        });
    });

    it("keeps the general message for any other failure", async () => {
        const room = refusedUpgrade(new MatrixError({ errcode: "M_UNKNOWN", error: "server text" }, 500));

        await expect(upgradeRoom(room, "12", false, true, false)).rejects.toBeInstanceOf(MatrixError);

        expect(Modal.createDialog).toHaveBeenCalledWith(ErrorDialog, {
            title: "Error upgrading room",
            description: "Double check that your server supports the room version chosen and try again.",
        });
    });
});
