/*
 * Copyright 2024 New Vector Ltd.
 * Copyright 2024 The Matrix.org Foundation C.I.C.
 *
 * SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
 * Please see LICENSE files in the repository root for full details.
 */

import React from "react";
import { render, screen, waitFor, act, fireEvent } from "jest-matrix-react";
import { AuthType } from "matrix-js-sdk/src/interactive-auth";
import userEvent from "@testing-library/user-event";
import { type Policy } from "matrix-js-sdk/src/matrix";

import {
    EmailIdentityAuthEntry,
    MasUnlockCrossSigningAuthEntry,
    PasswordAuthEntry,
    TermsAuthEntry,
} from "../../../../../src/components/views/auth/InteractiveAuthEntryComponents";
import { createTestClient } from "../../../../test-utils";
import SdkConfig from "../../../../../src/SdkConfig";
import * as LoginApi from "../../../../../src/utils/authenticateViaLoginApi";
import * as MatrixPassword from "../../../../../src/utils/matrixPassword";

describe("<EmailIdentityAuthEntry/>", () => {
    const renderIdentityAuth = () => {
        const matrixClient = createTestClient();

        return render(
            <EmailIdentityAuthEntry
                matrixClient={matrixClient}
                loginType={AuthType.Email}
                onPhaseChange={jest.fn()}
                submitAuthDict={jest.fn()}
                fail={jest.fn()}
                clientSecret="my secret"
                inputs={{ emailAddress: "alice@example.xyz" }}
            />,
        );
    };

    test("should render", () => {
        const { container } = renderIdentityAuth();
        expect(container).toMatchSnapshot();
    });

    test("should clear the requested state when the button tooltip is hidden", async () => {
        renderIdentityAuth();

        // After a click on the resend button, the button should display the resent label
        screen.getByRole("button", { name: "Resend" }).click();
        await waitFor(() => expect(screen.queryByRole("button", { name: "Resent!" })).toBeInTheDocument());
        expect(screen.queryByRole("button", { name: "Resend" })).toBeNull();

        const resentButton = screen.getByRole("button", { name: "Resent!" });
        // Hover briefly the button and wait for the tooltip to be displayed
        await userEvent.hover(resentButton);
        await waitFor(() => expect(screen.getByRole("tooltip", { name: "Resent!" })).toBeInTheDocument());

        // On unhover, it should display again the resend button
        await act(() => userEvent.unhover(resentButton));
        await waitFor(() => expect(screen.queryByRole("button", { name: "Resend" })).toBeInTheDocument());
    });
});

describe("<MasUnlockCrossSigningAuthEntry/>", () => {
    const renderAuth = (props = {}) => {
        const matrixClient = createTestClient();

        return render(
            <MasUnlockCrossSigningAuthEntry
                matrixClient={matrixClient}
                loginType={AuthType.Email}
                onPhaseChange={jest.fn()}
                submitAuthDict={jest.fn()}
                fail={jest.fn()}
                clientSecret="my secret"
                stageParams={{ url: "https://example.com" }}
                {...props}
            />,
        );
    };

    test("should render", () => {
        const { container } = renderAuth();
        expect(container).toMatchSnapshot();
    });

    test("should open idp in new tab on click", async () => {
        const spy = jest.spyOn(global.window, "open");
        renderAuth();

        fireEvent.click(screen.getByRole("button", { name: "Continue to account" }));
        expect(spy).toHaveBeenCalledWith("https://example.com", "_blank");
    });

    test("should retry uia request on click", async () => {
        const submitAuthDict = jest.fn();
        renderAuth({ submitAuthDict });

        fireEvent.click(screen.getByRole("button", { name: "Retry" }));
        expect(submitAuthDict).toHaveBeenCalledWith({});
    });
});

describe("<TermsAuthEntry/>", () => {
    const renderAuth = (policy: Policy, props = {}) => {
        const matrixClient = createTestClient();

        return render(
            <TermsAuthEntry
                matrixClient={matrixClient}
                loginType={AuthType.Email}
                onPhaseChange={jest.fn()}
                submitAuthDict={jest.fn()}
                fail={jest.fn()}
                clientSecret="my secret"
                stageParams={{
                    policies: {
                        test_policy: policy,
                    },
                }}
                {...props}
            />,
        );
    };

    test("should render", () => {
        const { container } = renderAuth({
            version: "alpha",
            en: {
                name: "Test Policy",
                url: "https://example.com/en",
            },
        });
        expect(container).toMatchSnapshot();
    });
});

describe("<PasswordAuthEntry/>", () => {
    const submitAuthDict = jest.fn();

    const renderPasswordAuth = () => {
        const matrixClient = createTestClient();
        matrixClient.credentials = { userId: "@aliceatexample.com:matrix.org" };
        jest.spyOn(matrixClient, "getSafeUserId").mockReturnValue("@aliceatexample.com:matrix.org");

        return render(
            <PasswordAuthEntry
                matrixClient={matrixClient}
                loginType={AuthType.Password}
                onPhaseChange={jest.fn()}
                submitAuthDict={submitAuthDict}
                fail={jest.fn()}
                clientSecret="my secret"
            />,
        );
    };

    beforeEach(() => {
        submitAuthDict.mockReset();
        localStorage.clear();
        SdkConfig.reset();
        jest.spyOn(LoginApi, "authenticateViaLoginApi").mockResolvedValue(true);
        jest.spyOn(MatrixPassword, "getMatrixPassword").mockReturnValue("matrix-secret");
    });

    afterEach(() => {
        jest.restoreAllMocks();
        SdkConfig.reset();
        localStorage.clear();
    });

    it("shows and hides the password without submitting the form", async () => {
        renderPasswordAuth();

        const passwordField = screen.getByLabelText("Password");
        await userEvent.type(passwordField, "convay-secret");
        expect(passwordField).toHaveAttribute("type", "password");

        await userEvent.click(screen.getByRole("button", { name: "Show" }));
        expect(passwordField).toHaveAttribute("type", "text");
        expect(passwordField).toHaveValue("convay-secret");

        await userEvent.click(screen.getByRole("button", { name: "Hide" }));
        expect(passwordField).toHaveAttribute("type", "password");
        expect(submitAuthDict).not.toHaveBeenCalled();
    });

    it("submits MATRIX_PASSWORD and the Matrix localpart after Convay password verification", async () => {
        SdkConfig.put({ login_api: "https://example.test/login" });
        localStorage.setItem("mx_user_email", "alice@example.com");
        renderPasswordAuth();

        await userEvent.type(screen.getByLabelText("Password"), "convay-secret");
        await userEvent.click(screen.getByRole("button", { name: "Continue" }));

        await waitFor(() => expect(submitAuthDict).toHaveBeenCalledTimes(1));
        expect(LoginApi.authenticateViaLoginApi).toHaveBeenCalledWith("alice@example.com", "convay-secret");
        expect(submitAuthDict).toHaveBeenCalledWith({
            type: AuthType.Password,
            identifier: {
                type: "m.id.user",
                user: "aliceatexample.com",
            },
            password: "matrix-secret",
        });
    });

    it("does not submit Matrix auth when MATRIX_PASSWORD is missing", async () => {
        SdkConfig.put({ login_api: "https://example.test/login" });
        localStorage.setItem("mx_user_email", "alice@example.com");
        jest.spyOn(MatrixPassword, "getMatrixPassword").mockReturnValue(undefined);
        renderPasswordAuth();

        await userEvent.type(screen.getByLabelText("Password"), "convay-secret");
        await userEvent.click(screen.getByRole("button", { name: "Continue" }));

        expect(
            await screen.findByText("Matrix password is not configured. Restart the app after setting MATRIX_PASSWORD."),
        ).toBeInTheDocument();
        expect(submitAuthDict).not.toHaveBeenCalled();
    });
});
