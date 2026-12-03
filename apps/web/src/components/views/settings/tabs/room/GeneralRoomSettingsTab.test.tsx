/*
Copyright 2026 Synesis IT PLC

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE files in the repository root for full details.
*/

// @vitest-environment happy-dom

import React from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { render, screen } from "test-utils-rtl";
import { stubClient } from "test-utils";
import { Room, Visibility } from "matrix-js-sdk/src/matrix";

import GeneralRoomSettingsTab from "./GeneralRoomSettingsTab";
import MatrixClientContext from "../../../../../contexts/MatrixClientContext";
import SettingsStore from "../../../../../settings/SettingsStore";
import { UIFeature } from "../../../../../settings/UIFeature";
import DMRoomMap from "../../../../../utils/DMRoomMap";

describe("<GeneralRoomSettingsTab />", () => {
    afterEach(() => {
        vi.restoreAllMocks();
    });

    function renderTab(): void {
        const client = stubClient();
        DMRoomMap.makeShared(client);
        vi.mocked(client.getRoomDirectoryVisibility).mockResolvedValue({ visibility: Visibility.Private });
        vi.mocked(client.getLocalAliases).mockResolvedValue({ aliases: [] });
        const room = new Room("!room:server", client, client.getSafeUserId());
        render(
            <MatrixClientContext.Provider value={client}>
                <GeneralRoomSettingsTab room={room} />
            </MatrixClientContext.Provider>,
        );
    }

    it("shows room addresses", () => {
        renderTab();
        expect(screen.getByRole("heading", { name: "Room Addresses" })).toBeInTheDocument();
    });

    it("does not show room addresses when they are turned off", () => {
        const getValue = SettingsStore.getValue.bind(SettingsStore);
        vi.spyOn(SettingsStore, "getValue").mockImplementation(((name: string, ...rest: any[]) =>
            name === UIFeature.RoomAddresses ? false : getValue(name as any, ...rest)) as any);

        renderTab();

        expect(screen.queryByRole("heading", { name: "Room Addresses" })).not.toBeInTheDocument();
        expect(screen.getByRole("heading", { name: "General" })).toBeInTheDocument();
    });
});
