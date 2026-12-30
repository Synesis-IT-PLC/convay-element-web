/*
 * Copyright 2025 New Vector Ltd.
 *
 * SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
 * Please see LICENSE files in the repository root for full details.
 */

import React from "react";
import { logger } from "matrix-js-sdk/src/logger";
import { type MatrixClient, MatrixError } from "matrix-js-sdk/src/matrix";
import { sleep } from "matrix-js-sdk/src/utils";
import { act, render, screen, waitFor } from "jest-matrix-react";
import userEvent, { type UserEvent } from "@testing-library/user-event";

import SdkConfig from "../../../../../../src/SdkConfig";
import * as LoginApi from "../../../../../../src/utils/authenticateViaLoginApi";
import * as MatrixPassword from "../../../../../../src/utils/matrixPassword";
import * as VerifyMatrixPassword from "../../../../../../src/utils/verifyMatrixPassword";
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
            jest.spyOn(VerifyMatrixPassword, "verifyMatrixPassword").mockResolvedValue(true);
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

        it("should not reset anything if the homeserver rejects MATRIX_PASSWORD", async () => {
            jest.spyOn(LoginApi, "authenticateViaLoginApi").mockResolvedValue(true);
            jest.spyOn(VerifyMatrixPassword, "verifyMatrixPassword").mockResolvedValue(false);
            const user = userEvent.setup();
            const onReset = jest.fn();
            render(
                <ResetIdentityPanel variant="compromised" onReset={onReset} onCancelClick={jest.fn()} />,
                withClientContextRenderOptions(matrixClient),
            );

            await user.click(screen.getByRole("button", { name: "Continue" }));
            await user.type(await screen.findByLabelText("Password"), "convay-secret");
            await user.click(screen.getByRole("button", { name: "Continue" }));

            expect(await screen.findByRole("alert")).toHaveTextContent(
                "We can't confirm your identity because this app isn't set up correctly.",
            );
            expect(VerifyMatrixPassword.verifyMatrixPassword).toHaveBeenCalledWith(matrixClient);
            expect(matrixClient.getCrypto()!.resetEncryption).not.toHaveBeenCalled();
            expect(onReset).not.toHaveBeenCalled();
        });

        it("should still reset when effects run twice in strict mode", async () => {
            jest.spyOn(LoginApi, "authenticateViaLoginApi").mockResolvedValue(true);
            const onReset = jest.fn();
            render(
                <React.StrictMode>
                    <ResetIdentityPanel variant="compromised" onReset={onReset} onCancelClick={jest.fn()} />
                </React.StrictMode>,
                withClientContextRenderOptions(matrixClient),
            );

            await submitPassword(userEvent.setup());

            await waitFor(() => expect(onReset).toHaveBeenCalledTimes(1));
            expect(matrixClient.getCrypto()!.resetEncryption).toHaveBeenCalledTimes(1);
        });

        describe("and the user leaves while the password is being checked", () => {
            it("should not reset or contact the homeserver if cancelled during the login_api check", async () => {
                const loginApiCheck = Promise.withResolvers<boolean>();
                jest.spyOn(LoginApi, "authenticateViaLoginApi").mockReturnValue(loginApiCheck.promise);
                const user = userEvent.setup();
                const onReset = jest.fn();
                const { unmount } = render(
                    <ResetIdentityPanel variant="compromised" onReset={onReset} onCancelClick={() => unmount()} />,
                    withClientContextRenderOptions(matrixClient),
                );

                await submitPassword(user);
                await waitFor(() => expect(LoginApi.authenticateViaLoginApi).toHaveBeenCalled());
                await user.click(screen.getByRole("button", { name: "Cancel" }));
                await finishCheck(loginApiCheck);

                expect(VerifyMatrixPassword.verifyMatrixPassword).not.toHaveBeenCalled();
                expectNoReset(onReset);
            });

            it("should not reset if cancelled during the homeserver check", async () => {
                const { user, homeserverCheck, onReset, unmount } = await startHomeserverCheck(() => unmount());

                await user.click(screen.getByRole("button", { name: "Cancel" }));
                await finishCheck(homeserverCheck);

                expectNoReset(onReset);
            });

            it("should not reset if cancelled but the panel stays on screen", async () => {
                const { user, homeserverCheck, onReset } = await startHomeserverCheck(jest.fn());

                await user.click(screen.getByRole("button", { name: "Cancel" }));
                await finishCheck(homeserverCheck);

                expectNoReset(onReset);
            });

            it("should not reset if the panel is closed without clicking Cancel", async () => {
                const { homeserverCheck, onReset, unmount } = await startHomeserverCheck(jest.fn());

                unmount();
                await finishCheck(homeserverCheck);

                expectNoReset(onReset);
            });

            /** Renders the panel and submits the password, leaving the homeserver's check of it unfinished. */
            async function startHomeserverCheck(onCancelClick: () => void): Promise<{
                user: UserEvent;
                homeserverCheck: PromiseWithResolvers<boolean>;
                onReset: jest.Mock;
                unmount: () => void;
            }> {
                const homeserverCheck = Promise.withResolvers<boolean>();
                jest.spyOn(LoginApi, "authenticateViaLoginApi").mockResolvedValue(true);
                jest.spyOn(VerifyMatrixPassword, "verifyMatrixPassword").mockReturnValue(homeserverCheck.promise);
                const user = userEvent.setup();
                const onReset = jest.fn();
                const { unmount } = render(
                    <ResetIdentityPanel variant="compromised" onReset={onReset} onCancelClick={onCancelClick} />,
                    withClientContextRenderOptions(matrixClient),
                );

                await submitPassword(user);
                await waitFor(() => expect(VerifyMatrixPassword.verifyMatrixPassword).toHaveBeenCalled());
                return { user, homeserverCheck, onReset, unmount };
            }

            /** Lets the check succeed, and gives a reset that shouldn't happen the time to start. */
            async function finishCheck(check: PromiseWithResolvers<boolean>): Promise<void> {
                await act(async () => {
                    check.resolve(true);
                    await sleep(50);
                });
            }

            function expectNoReset(onReset: jest.Mock): void {
                expect(matrixClient.getCrypto()!.resetEncryption).not.toHaveBeenCalled();
                expect(onReset).not.toHaveBeenCalled();
            }
        });

        async function submitPassword(user: UserEvent): Promise<void> {
            await user.click(screen.getByRole("button", { name: "Continue" }));
            await user.type(await screen.findByLabelText("Password"), "convay-secret");
            await user.click(screen.getByRole("button", { name: "Continue" }));
        }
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

        const error = new Error("auth failed");
        jest.spyOn(matrixClient.getCrypto()!, "resetEncryption").mockRejectedValue(error);
        const logError = jest.spyOn(logger, "error");

        await user.click(screen.getByRole("button", { name: "Continue" }));

        // The details go to the console, not the screen
        expect((await screen.findByRole("alert")).textContent).toBe("Failed to reset identity. Please try again.");
        expect(logError).toHaveBeenCalledWith("Failed to reset identity", error);
        expect(onReset).not.toHaveBeenCalled();
        expect(screen.getByRole("button", { name: "Continue" })).toBeEnabled();
    });

    it("should tell the user to sign in again when the homeserver has other keys for this device", async () => {
        const user = userEvent.setup();
        const onReset = jest.fn();
        render(
            <ResetIdentityPanel variant="compromised" onReset={onReset} onCancelClick={jest.fn()} />,
            withClientContextRenderOptions(matrixClient),
        );

        const error = new MatrixError(
            {
                errcode: "M_UNKNOWN",
                error: 'One time key signed_curve25519:AAAAAAAAAA0 already exists. Old key: {"key":"old"}; new key: {}',
            },
            400,
            "https://matrix.example.com/_matrix/client/v3/keys/upload",
        );
        jest.spyOn(matrixClient.getCrypto()!, "resetEncryption").mockRejectedValue(error);
        const logError = jest.spyOn(logger, "error");

        await user.click(screen.getByRole("button", { name: "Continue" }));

        expect((await screen.findByRole("alert")).textContent).toBe(
            "This session is out of sync. Please sign out and sign in again.",
        );
        expect(logError).toHaveBeenCalledWith("Failed to reset identity", error);
        expect(onReset).not.toHaveBeenCalled();
    });

    it("should show the generic error for another 400 from the key upload", async () => {
        const user = userEvent.setup();
        render(
            <ResetIdentityPanel variant="compromised" onReset={jest.fn()} onCancelClick={jest.fn()} />,
            withClientContextRenderOptions(matrixClient),
        );

        const error = new MatrixError(
            { errcode: "M_UNKNOWN", error: "Invalid signature" },
            400,
            "https://matrix.example.com/_matrix/client/v3/keys/upload",
        );
        jest.spyOn(matrixClient.getCrypto()!, "resetEncryption").mockRejectedValue(error);

        await user.click(screen.getByRole("button", { name: "Continue" }));

        expect((await screen.findByRole("alert")).textContent).toBe("Failed to reset identity. Please try again.");
    });

    it("should not report a failed reset if the callback for a successful reset fails", async () => {
        const user = userEvent.setup();
        const callbackError = new Error("callback failed");
        const onReset = jest.fn().mockImplementation(() => {
            throw callbackError;
        });
        const logError = jest.spyOn(logger, "error");
        render(
            <ResetIdentityPanel variant="compromised" onReset={onReset} onCancelClick={jest.fn()} />,
            withClientContextRenderOptions(matrixClient),
        );

        await user.click(screen.getByRole("button", { name: "Continue" }));

        await waitFor(() => expect(onReset).toHaveBeenCalledTimes(1));
        expect(logError).toHaveBeenCalledWith("Identity reset, but the callback for it failed", callbackError);
        expect(screen.queryByRole("alert")).toBeNull();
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

        expect((await screen.findByRole("alert")).textContent).toBe("Failed to reset identity. Please try again.");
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
