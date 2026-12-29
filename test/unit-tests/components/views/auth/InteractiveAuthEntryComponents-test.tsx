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
import { logger } from "matrix-js-sdk/src/logger";
import { type Policy, ThreepidMedium } from "matrix-js-sdk/src/matrix";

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
import * as VerifyMatrixPassword from "../../../../../src/utils/verifyMatrixPassword";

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

    const renderPasswordAuth = (userId = "@aliceatexample.com:matrix.org", registeredEmails: string[] = []) => {
        const matrixClient = createTestClient();
        matrixClient.credentials = { userId };
        jest.spyOn(matrixClient, "getSafeUserId").mockReturnValue(userId);
        jest.spyOn(matrixClient, "getThreePids").mockResolvedValue({
            threepids: registeredEmails.map((address) => ({
                medium: ThreepidMedium.Email,
                address,
                added_at: 0,
                validated_at: 0,
            })),
        });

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
        jest.spyOn(VerifyMatrixPassword, "verifyMatrixPassword").mockResolvedValue(true);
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
        expect(VerifyMatrixPassword.verifyMatrixPassword).toHaveBeenCalledTimes(1);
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
        jest.spyOn(VerifyMatrixPassword, "verifyMatrixPassword").mockResolvedValue(false);
        renderPasswordAuth();

        await userEvent.type(screen.getByLabelText("Password"), "convay-secret");
        await userEvent.click(screen.getByRole("button", { name: "Continue" }));

        expect(await screen.findByRole("alert")).toHaveTextContent(
            "We can't confirm your identity because this app isn't set up correctly. Please contact your administrator.",
        );
        expect(submitAuthDict).not.toHaveBeenCalled();
    });

    it("does not submit Matrix auth or check MATRIX_PASSWORD when the Convay password is wrong", async () => {
        SdkConfig.put({ login_api: "https://example.test/login" });
        localStorage.setItem("mx_user_email", "alice@example.com");
        jest.spyOn(LoginApi, "authenticateViaLoginApi").mockResolvedValue(false);
        renderPasswordAuth();

        await userEvent.type(screen.getByLabelText("Password"), "wrong");
        await userEvent.click(screen.getByRole("button", { name: "Continue" }));

        expect(await screen.findByRole("alert")).toHaveTextContent("Incorrect password");
        expect(VerifyMatrixPassword.verifyMatrixPassword).not.toHaveBeenCalled();
        expect(submitAuthDict).not.toHaveBeenCalled();
    });

    it("does not submit Matrix auth when the homeserver rejects MATRIX_PASSWORD", async () => {
        SdkConfig.put({ login_api: "https://example.test/login" });
        localStorage.setItem("mx_user_email", "alice@example.com");
        jest.spyOn(VerifyMatrixPassword, "verifyMatrixPassword").mockResolvedValue(false);
        renderPasswordAuth();

        await userEvent.type(screen.getByLabelText("Password"), "convay-secret");
        await userEvent.click(screen.getByRole("button", { name: "Continue" }));

        expect(await screen.findByRole("alert")).toHaveTextContent(
            "We can't confirm your identity because this app isn't set up correctly. Please contact your administrator.",
        );
        expect(submitAuthDict).not.toHaveBeenCalled();
    });

    it("does not submit Matrix auth when the homeserver can't be reached", async () => {
        SdkConfig.put({ login_api: "https://example.test/login" });
        localStorage.setItem("mx_user_email", "alice@example.com");
        jest.spyOn(VerifyMatrixPassword, "verifyMatrixPassword").mockRejectedValue(new Error("offline"));
        jest.spyOn(logger, "error").mockImplementation(() => {});
        renderPasswordAuth();

        await userEvent.type(screen.getByLabelText("Password"), "convay-secret");
        await userEvent.click(screen.getByRole("button", { name: "Continue" }));

        expect(await screen.findByRole("alert")).toHaveTextContent(
            "We couldn't reach the server to confirm your identity. Please try again.",
        );
        expect(submitAuthDict).not.toHaveBeenCalled();
    });

    describe("choosing the email to check the password with", () => {
        const AMBIGUOUS_USER_ID = "@userateducation.gov.bd:matrix.org";

        const submitAndGetEmail = async (userId: string, registeredEmails: string[]): Promise<string> => {
            SdkConfig.put({ login_api: "https://example.test/login" });
            renderPasswordAuth(userId, registeredEmails);
            await userEvent.type(screen.getByLabelText("Password"), "convay-secret");
            await userEvent.click(screen.getByRole("button", { name: "Continue" }));
            await waitFor(() => expect(LoginApi.authenticateViaLoginApi).toHaveBeenCalledTimes(1));
            return jest.mocked(LoginApi.authenticateViaLoginApi).mock.calls[0][0];
        };

        it("uses the registered email rather than guessing from an ambiguous username", async () => {
            expect(await submitAndGetEmail(AMBIGUOUS_USER_ID, ["user@education.gov.bd"])).toBe("user@education.gov.bd");
        });

        it("uses the registered email rather than a wrong guess saved earlier", async () => {
            localStorage.setItem("mx_user_email", "userateduc@ion.gov.bd");
            expect(await submitAndGetEmail(AMBIGUOUS_USER_ID, ["user@education.gov.bd"])).toBe("user@education.gov.bd");
        });

        it("trusts a stored email that the user logged in with, even if it looks like a guess", async () => {
            localStorage.setItem("mx_user_email", "fatema@example.com");
            expect(await submitAndGetEmail("@fatemaatexample.com:matrix.org", [])).toBe("fatema@example.com");
        });

        it("keeps the stored email if the registered one doesn't belong to the username", async () => {
            localStorage.setItem("mx_user_email", "user@education.gov.bd");
            expect(await submitAndGetEmail(AMBIGUOUS_USER_ID, ["other@example.com"])).toBe("user@education.gov.bd");
        });

        it("uses the email derived from the username rather than an unrelated registered email", async () => {
            expect(await submitAndGetEmail("@aliceatexample.com:matrix.org", ["alice@work.example"])).toBe(
                "alice@example.com",
            );
        });

        it("derives the email from the username if there is no other source", async () => {
            expect(await submitAndGetEmail("@aliceatexample.com:matrix.org", [])).toBe("alice@example.com");
        });

        it("uses a registered email if the username wasn't created from an email", async () => {
            expect(await submitAndGetEmail("@alice:matrix.org", ["alice@work.example"])).toBe("alice@work.example");
        });
    });
});
