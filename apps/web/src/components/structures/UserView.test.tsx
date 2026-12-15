/*
Copyright 2026 Synesis IT PLC

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE files in the repository root for full details.
*/

// @vitest-environment happy-dom

import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { render, waitFor } from "test-utils-rtl";
import { type MatrixClient, MatrixError } from "matrix-js-sdk/src/matrix";

import UserView from "./UserView";
import Modal from "../../Modal";
import ErrorDialog from "../views/dialogs/ErrorDialog";
import MatrixClientContext from "../../contexts/MatrixClientContext";
import ResizeNotifier from "../../utils/ResizeNotifier";

describe("UserView", () => {
    const getProfileInfo = vi.fn();
    const client = { getProfileInfo } as unknown as MatrixClient;

    beforeEach(() => {
        vi.spyOn(Modal, "createDialog").mockReturnValue({} as ReturnType<typeof Modal.createDialog>);
    });

    afterEach(() => {
        vi.restoreAllMocks();
        getProfileInfo.mockReset();
    });

    const notShared =
        "You can only see the profile of someone you share a room with. If this is a colleague, start a chat to find them.";

    it.each([
        ["a profile the server refuses", new MatrixError({ errcode: "M_FORBIDDEN", error: "raw" }, 403), notShared],
        ["a user ID with no profile", new MatrixError({ errcode: "M_NOT_FOUND", error: "raw" }, 404), notShared],
        ["a server error", new MatrixError({ errcode: "M_UNKNOWN", error: "raw" }, 500), "Operation failed"],
        ["a lost connection", new Error("raw"), "Operation failed"],
    ])("explains %s without the server's own text", async (_name, error, description) => {
        getProfileInfo.mockRejectedValue(error);
        render(
            <MatrixClientContext.Provider value={client}>
                <UserView userId="@bob:example.org" resizeNotifier={new ResizeNotifier()} />
            </MatrixClientContext.Provider>,
        );

        await waitFor(() =>
            expect(Modal.createDialog).toHaveBeenCalledWith(ErrorDialog, {
                title: "Could not load user profile",
                description,
            }),
        );
    });
});
