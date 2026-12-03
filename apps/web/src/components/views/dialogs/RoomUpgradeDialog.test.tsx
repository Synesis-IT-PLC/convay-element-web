/*
Copyright 2026 Synesis IT PLC

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE files in the repository root for full details.
*/

// @vitest-environment happy-dom

import React from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { MatrixError, Room } from "matrix-js-sdk/src/matrix";
import { render, screen, waitFor } from "test-utils-rtl";
import { stubClient } from "test-utils";

import RoomUpgradeDialog from "./RoomUpgradeDialog";
import ErrorDialog from "./ErrorDialog";
import Modal from "../../../Modal";

describe("<RoomUpgradeDialog />", () => {
    afterEach(() => {
        vi.restoreAllMocks();
    });

    async function upgradeRefusedWith(error: Error): Promise<void> {
        const client = stubClient();
        client.upgradeRoom = vi.fn().mockRejectedValue(error);
        const room = new Room("!room:server", client, client.getSafeUserId());
        vi.spyOn(room, "getRecommendedVersion").mockResolvedValue({
            version: "12",
            needsUpgrade: true,
            urgent: false,
        });
        vi.spyOn(Modal, "createDialog").mockReturnValue({ close: vi.fn(), finished: Promise.resolve([]) } as any);

        render(<RoomUpgradeDialog room={room} onFinished={vi.fn()} />);
        (await screen.findByRole("button", { name: "Upgrade this room to version 12" })).click();
        await waitFor(() => expect(Modal.createDialog).toHaveBeenCalledWith(ErrorDialog, expect.anything()));
    }

    it("explains an upgrade refused by the organization", async () => {
        await upgradeRefusedWith(
            new MatrixError(
                { "errcode": "M_FORBIDDEN", "error": "server text", "com.convay.error": "CONVAY_UPGRADE_NOT_ALLOWED" },
                403,
            ),
        );
        expect(Modal.createDialog).toHaveBeenCalledWith(ErrorDialog, {
            title: "Failed to upgrade room",
            description:
                "This upgrade would take the room out of your organization, or carry over its room directory listing or address",
        });
    });

    it("still shows the server's text for any other failure", async () => {
        await upgradeRefusedWith(new MatrixError({ errcode: "M_UNKNOWN", error: "server text" }, 500));
        expect(Modal.createDialog).toHaveBeenCalledWith(ErrorDialog, {
            title: "Failed to upgrade room",
            description: "MatrixError: [500] server text",
        });
    });
});
