/*
 * Copyright 2025 New Vector Ltd.
 *
 * SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
 * Please see LICENSE files in the repository root for full details.
 */

import React from "react";
import { type MatrixClient } from "matrix-js-sdk/src/matrix";
import { sleep } from "matrix-js-sdk/src/utils";
import { render, screen, waitFor } from "jest-matrix-react";
import userEvent from "@testing-library/user-event";

import SdkConfig from "../../../../../../src/SdkConfig";
import * as LoginApi from "../../../../../../src/utils/authenticateViaLoginApi";
import * as MatrixPassword from "../../../../../../src/utils/matrixPassword";
import { ResetIdentityPanel } from "../../../../../../src/components/views/settings/encryption/ResetIdentityPanel";
import { createTestClient, withClientContextRenderOptions } from "../../../../../test-utils";

describe("<ResetIdentityPanel />", () => {
    let matrixClient: MatrixClient;

    beforeEach(() => {
        matrixClient = createTestClient();
        matrixClient.getCrypto()!.userHasCrossSigningKeys = jest.fn().mockResolvedValue(true);
        mockPrivateKeysCachedLocally(true);
    });

    afterEach(() => {
        jest.restoreAllMocks();
        SdkConfig.reset();
        localStorage.clear();
    });

    describe("when login_api is configured", () => {
        beforeEach(() => {
            SdkConfig.put({ login_api: "https://example.test/login" });
            localStorage.setItem("mx_user_email", "alice@example.com");
            jest.spyOn(MatrixPassword, "getMatrixPassword").mockReturnValue("matrix-secret");
        });

        it("should ask for the password before resetting", async () => {
            jest.spyOn(LoginApi, "authenticateViaLoginApi").mockResolvedValue(true);
            const user = userEvent.setup();
            const onReset = jest.fn();
            render(
                <ResetIdentityPanel variant="compromised" onReset={onReset} onCancelClick={jest.fn()} />,
                withClientContextRenderOptions(matrixClient),
            );

            await user.click(screen.getByRole("button", { name: "Continue" }));
            await user.type(await screen.findByLabelText("Password"), "convay-secret");
            expect(matrixClient.getCrypto()!.resetEncryption).not.toHaveBeenCalled();

            await user.click(screen.getByRole("button", { name: "Continue" }));
            await waitFor(() => expect(onReset).toHaveBeenCalledTimes(1));
            expect(LoginApi.authenticateViaLoginApi).toHaveBeenCalledWith("alice@example.com", "convay-secret");
            expect(matrixClient.getCrypto()!.resetEncryption).toHaveBeenCalledTimes(1);
        });

        it("should not reset anything if the password is wrong", async () => {
            jest.spyOn(LoginApi, "authenticateViaLoginApi").mockResolvedValue(false);
            const user = userEvent.setup();
            const onCancelClick = jest.fn();
            render(
                <ResetIdentityPanel variant="compromised" onReset={jest.fn()} onCancelClick={onCancelClick} />,
                withClientContextRenderOptions(matrixClient),
            );

            await user.click(screen.getByRole("button", { name: "Continue" }));
            await user.type(await screen.findByLabelText("Password"), "wrong");
            await user.click(screen.getByRole("button", { name: "Continue" }));

            expect(await screen.findByRole("alert")).toHaveTextContent("Incorrect password");
            await user.click(screen.getByRole("button", { name: "Cancel" }));
            expect(onCancelClick).toHaveBeenCalled();
            expect(matrixClient.getCrypto()!.resetEncryption).not.toHaveBeenCalled();
        });
    });

    function mockPrivateKeysCachedLocally(cached: boolean): void {
        jest.spyOn(matrixClient.getCrypto()!, "getCrossSigningStatus").mockResolvedValue({
            publicKeysOnDevice: true,
            privateKeysInSecretStorage: false,
            privateKeysCachedLocally: {
                masterKey: cached,
                selfSigningKey: cached,
                userSigningKey: cached,
            },
        });
    }

    it("should reset the encryption when the continue button is clicked", async () => {
        const user = userEvent.setup();

        const onReset = jest.fn();
        const { asFragment } = render(
            <ResetIdentityPanel variant="compromised" onReset={onReset} onCancelClick={jest.fn()} />,
            withClientContextRenderOptions(matrixClient),
        );
        expect(asFragment()).toMatchSnapshot();

        // We need to pause the reset so that we can check that it's providing
        // feedback to the user that something is happening.
        const { promise: resetEncryptionPromise, resolve: resolveResetEncryption } = Promise.withResolvers<void>();
        jest.spyOn(matrixClient.getCrypto()!, "resetEncryption").mockReturnValue(resetEncryptionPromise);

        const continueButton = screen.getByRole("button", { name: "Continue" });
        await user.click(continueButton);
        expect(asFragment()).toMatchSnapshot();
        resolveResetEncryption!();
        await sleep(0);

        expect(matrixClient.getCrypto()!.resetEncryption).toHaveBeenCalled();
        expect(onReset).toHaveBeenCalled();
    });

    it("should show an error and re-enable Continue when reset fails", async () => {
        const user = userEvent.setup();
        const onReset = jest.fn();
        render(
            <ResetIdentityPanel variant="compromised" onReset={onReset} onCancelClick={jest.fn()} />,
            withClientContextRenderOptions(matrixClient),
        );

        jest.spyOn(matrixClient.getCrypto()!, "resetEncryption").mockRejectedValue(new Error("auth failed"));

        await user.click(screen.getByRole("button", { name: "Continue" }));

        expect(await screen.findByRole("alert")).toHaveTextContent("Failed to reset identity. Please try again.");
        expect(onReset).not.toHaveBeenCalled();
        expect(screen.getByRole("button", { name: "Continue" })).toBeEnabled();
    });

    it("should show an error when the new private keys are missing after the reset", async () => {
        const user = userEvent.setup();
        const onReset = jest.fn();
        mockPrivateKeysCachedLocally(false);
        render(
            <ResetIdentityPanel variant="compromised" onReset={onReset} onCancelClick={jest.fn()} />,
            withClientContextRenderOptions(matrixClient),
        );

        await user.click(screen.getByRole("button", { name: "Continue" }));

        expect(await screen.findByRole("alert")).toHaveTextContent(
            "The new identity keys are missing from this device.",
        );
        expect(matrixClient.getCrypto()!.resetEncryption).toHaveBeenCalled();
        expect(onReset).not.toHaveBeenCalled();
        expect(screen.getByRole("button", { name: "Continue" })).toBeEnabled();
    });

    it("should display the 'forgot recovery key' variant correctly", async () => {
        const onReset = jest.fn();
        const { asFragment } = render(
            <ResetIdentityPanel variant="forgot" onReset={onReset} onCancelClick={jest.fn()} />,
            withClientContextRenderOptions(matrixClient),
        );
        expect(asFragment()).toMatchSnapshot();
    });

    it("should display the 'sync failed' variant correctly", async () => {
        const onReset = jest.fn();
        const { asFragment } = render(
            <ResetIdentityPanel variant="sync_failed" onReset={onReset} onCancelClick={jest.fn()} />,
            withClientContextRenderOptions(matrixClient),
        );
        expect(asFragment()).toMatchSnapshot();
    });
});
