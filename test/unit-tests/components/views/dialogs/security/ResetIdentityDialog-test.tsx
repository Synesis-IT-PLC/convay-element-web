/*
Copyright 2024 New Vector Ltd.
Copyright 2018-2022 The Matrix.org Foundation C.I.C.

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE files in the repository root for full details.
*/

import React, { act } from "react";
import { render, screen } from "jest-matrix-react";
import userEvent from "@testing-library/user-event";
import { type CryptoApi } from "matrix-js-sdk/src/crypto-api";
import { type Mocked } from "jest-mock";
import { logger } from "matrix-js-sdk/src/logger";
import { type MatrixClient } from "matrix-js-sdk/src/matrix";
import { sleep } from "matrix-js-sdk/src/utils";

import { getMockClientWithEventEmitter } from "../../../../../test-utils";
import SdkConfig from "../../../../../../src/SdkConfig";
import BaseDialog from "../../../../../../src/components/views/dialogs/BaseDialog";
import { ResetIdentityDialog } from "../../../../../../src/components/views/dialogs/ResetIdentityDialog";

describe("ResetIdentityDialog", () => {
    afterEach(() => {
        jest.resetAllMocks();
        jest.restoreAllMocks();
        SdkConfig.reset();
    });

    it("should call onReset and onFinished when we click Continue", async () => {
        const client = mockClient();

        const onFinished = jest.fn();
        const onReset = jest.fn();
        const dialog = render(<ResetIdentityDialog onFinished={onFinished} onReset={onReset} variant="compromised" />);

        await act(async () => dialog.getByRole("button", { name: "Continue" }).click());

        expect(onReset).toHaveBeenCalled();
        expect(onFinished).toHaveBeenCalled();

        expect(client.getCrypto()?.resetEncryption).toHaveBeenCalled();
    });

    it("should still close if the onReset callback fails", async () => {
        mockClient();
        const onFinished = jest.fn();
        const onReset = jest.fn().mockImplementation(() => {
            throw new Error("callback failed");
        });
        jest.spyOn(logger, "error").mockImplementation(() => {});
        const dialog = render(<ResetIdentityDialog onFinished={onFinished} onReset={onReset} variant="compromised" />);

        await act(async () => dialog.getByRole("button", { name: "Continue" }).click());

        expect(onReset).toHaveBeenCalledTimes(1);
        expect(onFinished).toHaveBeenCalledTimes(1);
    });

    it("should call onFinished when we click Cancel", async () => {
        const client = mockClient();

        const onFinished = jest.fn();
        const onReset = jest.fn();
        const dialog = render(<ResetIdentityDialog onFinished={onFinished} onReset={onReset} variant="compromised" />);

        await act(async () => dialog.getByRole("button", { name: "Cancel" }).click());

        expect(onFinished).toHaveBeenCalled();

        expect(onReset).not.toHaveBeenCalled();
        expect(client.getCrypto()?.resetEncryption).not.toHaveBeenCalled();
    });

    it("should have an accessible name", () => {
        mockClient();
        render(<ResetIdentityDialog onFinished={jest.fn()} onReset={jest.fn()} variant="compromised" />);

        const title = "Are you sure you want to reset your identity?";
        expect(screen.getByRole("dialog", { name: title })).toBeInTheDocument();
        expect(screen.getByRole("heading", { name: title })).toBeInTheDocument();
    });

    it("should be possible to type the password when opened on top of another dialog", async () => {
        SdkConfig.put({ login_api: "https://example.test/login" });
        mockClient();
        const user = userEvent.setup();

        // Like the settings dialog, this has a focus lock, which takes the focus back from anything outside it that
        // doesn't have a focus lock of its own.
        render(
            <BaseDialog title="Settings">
                <button>Setting</button>
            </BaseDialog>,
        );
        render(<ResetIdentityDialog onFinished={jest.fn()} onReset={jest.fn()} variant="compromised" />);

        await user.click(screen.getByRole("button", { name: "Continue" }));
        const passwordField = await screen.findByLabelText("Password");
        await user.click(passwordField);
        // Focus locks act asynchronously, so give the other dialog a chance to take the focus back
        await act(() => sleep(50));
        expect(passwordField).toHaveFocus();

        await user.keyboard("convay-secret");
        expect(passwordField).toHaveValue("convay-secret");
    });
});

function mockClient(): Mocked<MatrixClient> {
    const mockCrypto = {
        userHasCrossSigningKeys: jest.fn().mockResolvedValue(true),
        resetEncryption: jest.fn().mockResolvedValue(null),
        getCrossSigningStatus: jest.fn().mockResolvedValue({
            publicKeysOnDevice: true,
            privateKeysInSecretStorage: false,
            privateKeysCachedLocally: { masterKey: true, selfSigningKey: true, userSigningKey: true },
        }),
    } as unknown as Mocked<CryptoApi>;

    return getMockClientWithEventEmitter({
        getCrypto: jest.fn().mockReturnValue(mockCrypto),
        generateClientSecret: jest.fn().mockReturnValue("client_secret"),
    });
}
