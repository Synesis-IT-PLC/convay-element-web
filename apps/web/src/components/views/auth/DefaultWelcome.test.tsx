/*
Copyright 2026 Synesis IT PLC

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE files in the repository root for full details.
*/

// @vitest-environment happy-dom

import React from "react";
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen } from "test-utils-rtl";

import DefaultWelcome from "./DefaultWelcome";
import SettingsStore from "../../../settings/SettingsStore";
import { UIFeature } from "../../../settings/UIFeature";
import { type ValidatedServerConfig } from "../../../utils/ValidatedServerConfig";

describe("<DefaultWelcome />", () => {
    const serverConfig = { hsUrl: "https://hs.example" } as ValidatedServerConfig;

    afterEach(() => {
        vi.restoreAllMocks();
    });

    it("offers Create account when registration is on", () => {
        render(<DefaultWelcome serverConfig={serverConfig} />);

        expect(screen.getByRole("link", { name: "Sign in" })).toBeInTheDocument();
        expect(screen.getByRole("link", { name: "Create account" })).toBeInTheDocument();
    });

    it("does not offer Create account when registration is off (Convay tenancy, EW-01)", () => {
        const realGetValue = SettingsStore.getValue.bind(SettingsStore);
        // @ts-ignore narrowing the mock to the one setting under test
        vi.spyOn(SettingsStore, "getValue").mockImplementation((name: string, ...rest: unknown[]) =>
            // @ts-ignore pass-through for every other setting
            name === UIFeature.Registration ? false : realGetValue(name, ...rest),
        );

        render(<DefaultWelcome serverConfig={serverConfig} />);

        expect(screen.getByRole("link", { name: "Sign in" })).toBeInTheDocument();
        expect(screen.queryByRole("link", { name: "Create account" })).not.toBeInTheDocument();
    });
});
