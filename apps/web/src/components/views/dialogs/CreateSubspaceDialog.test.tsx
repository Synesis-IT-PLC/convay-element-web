/*
Copyright 2026 Synesis IT PLC

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE files in the repository root for full details.
*/

// @vitest-environment happy-dom

import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { JoinRule, MatrixError, Room } from "matrix-js-sdk/src/matrix";
import userEvent from "@testing-library/user-event";
import { render, screen, waitFor } from "test-utils-rtl";
import { stubClient } from "test-utils";

import CreateSubspaceDialog from "./CreateSubspaceDialog";
import ErrorDialog from "./ErrorDialog";
import Modal from "../../../Modal";
import SettingsStore from "../../../settings/SettingsStore";
import { UIFeature } from "../../../settings/UIFeature";
import { SDKContextClass } from "../../../contexts/SDKContextClass";
import DMRoomMap from "../../../utils/DMRoomMap";

describe("<CreateSubspaceDialog />", () => {
    let space: Room;

    beforeEach(() => {
        const client = stubClient();
        DMRoomMap.makeShared(client);
        space = new Room("!space:server", client, client.getSafeUserId());
        vi.spyOn(space, "getJoinRule").mockReturnValue(JoinRule.Public);
        vi.spyOn(SDKContextClass.instance.spaceStore, "getChildSpaces").mockReturnValue([]);
    });

    afterEach(() => {
        vi.restoreAllMocks();
    });

    function turnOff(...features: string[]): void {
        const getValue = SettingsStore.getValue.bind(SettingsStore);
        vi.spyOn(SettingsStore, "getValue").mockImplementation(((name: string, ...rest: any[]) =>
            features.includes(name) ? false : getValue(name as any, ...rest)) as any);
    }

    function renderDialog(onFinished = vi.fn()): void {
        render(<CreateSubspaceDialog space={space} onAddExistingSpaceClick={vi.fn()} onFinished={onFinished} />);
    }

    it("starts public, with an address, under a public space", () => {
        renderDialog();
        expect(screen.getByText("Public space")).toBeInTheDocument();
        expect(screen.getByLabelText("Address")).toBeInTheDocument();
    });

    it("does not offer a public space when public spaces are turned off", async () => {
        turnOff(UIFeature.AllowCreatingPublicSpaces);
        renderDialog();

        expect(screen.queryByText("Public space")).not.toBeInTheDocument();
        await userEvent.click(screen.getByRole("button", { name: "Space visibility" }));
        expect(screen.queryByRole("option", { name: /Public space/ })).not.toBeInTheDocument();
        expect(screen.queryByLabelText("Address")).not.toBeInTheDocument();
    });

    it("does not ask for an address when room addresses are turned off", () => {
        turnOff(UIFeature.RoomAddresses);
        renderDialog();
        expect(screen.getByText("Public space")).toBeInTheDocument();
        expect(screen.queryByLabelText("Address")).not.toBeInTheDocument();
    });

    it("does not give a public space an address when room addresses are turned off", async () => {
        turnOff(UIFeature.RoomAddresses);
        vi.mocked(space.client.createRoom).mockResolvedValue({ room_id: "!new:server" });
        renderDialog();

        await userEvent.type(screen.getByLabelText("Name"), "Team");
        await userEvent.click(screen.getByRole("button", { name: "Add" }));

        await waitFor(() => expect(space.client.createRoom).toHaveBeenCalled());
        expect(vi.mocked(space.client.createRoom).mock.calls[0][0].room_alias_name).toBeUndefined();
    });

    it("says why the organization refused the new space", async () => {
        turnOff(UIFeature.AllowCreatingPublicSpaces);
        vi.mocked(space.client.createRoom).mockRejectedValue(
            new MatrixError(
                { "errcode": "M_FORBIDDEN", "error": "server text", "com.convay.error": "CONVAY_NOT_IN_ORGANIZATION" },
                403,
            ),
        );
        const createDialog = vi.spyOn(Modal, "createDialog").mockReturnValue({
            close: vi.fn(),
            finished: Promise.resolve([]),
        } as any);
        const onFinished = vi.fn();
        renderDialog(onFinished);

        await userEvent.type(screen.getByLabelText("Name"), "Team");
        await userEvent.click(screen.getByRole("button", { name: "Add" }));

        await waitFor(() =>
            expect(createDialog).toHaveBeenCalledWith(ErrorDialog, {
                title: "Failed to create space",
                description: "This room is not in your organization, or it does not exist",
            }),
        );
        expect(onFinished).not.toHaveBeenCalled();
        expect(screen.getByRole("button", { name: "Add" })).not.toHaveAttribute("aria-disabled", "true");
    });
});
