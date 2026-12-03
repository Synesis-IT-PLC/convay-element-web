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

import HomePage from "./HomePage";
import MatrixClientContext from "../../contexts/MatrixClientContext";
import SettingsStore from "../../settings/SettingsStore";
import { UIFeature } from "../../settings/UIFeature";

describe("<HomePage />", () => {
    afterEach(() => {
        vi.restoreAllMocks();
    });

    function renderHomePage(): void {
        const client = stubClient();
        render(
            <MatrixClientContext.Provider value={client}>
                <HomePage />
            </MatrixClientContext.Provider>,
        );
    }

    it("offers to explore rooms", () => {
        renderHomePage();
        expect(screen.getByRole("button", { name: "Explore Public Rooms" })).toBeInTheDocument();
    });

    it("does not offer to explore rooms when the room directory is turned off", () => {
        const getValue = SettingsStore.getValue.bind(SettingsStore);
        vi.spyOn(SettingsStore, "getValue").mockImplementation(((name: string, ...rest: any[]) =>
            name === UIFeature.RoomDirectory ? false : getValue(name as any, ...rest)) as any);

        renderHomePage();

        expect(screen.queryByRole("button", { name: "Explore Public Rooms" })).not.toBeInTheDocument();
        expect(screen.getByRole("button", { name: "Send a Direct Message" })).toBeInTheDocument();
    });
});
