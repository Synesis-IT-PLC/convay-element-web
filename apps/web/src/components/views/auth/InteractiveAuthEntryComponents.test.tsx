/*
 * Copyright 2024 New Vector Ltd.
 * Copyright 2024 The Matrix.org Foundation C.I.C.
 *
 * SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
 * Please see LICENSE files in the repository root for full details.
 */

// @vitest-environment happy-dom

import React from "react";
import { describe, test, expect, vi } from "vitest";
import { render, screen, waitFor, act, fireEvent } from "test-utils-rtl";
import { AuthType } from "matrix-js-sdk/src/interactive-auth";
import userEvent from "@testing-library/user-event";
import { type Policy } from "matrix-js-sdk/src/matrix";
import { createTestClient } from "test-utils";

import * as convayAssertion from "../../../utils/tenancy/convayAssertion.ts";
import getEntryComponentForLoginType, {
    ConvayAssertionAuthEntry,
    EmailIdentityAuthEntry,
    MasUnlockCrossSigningAuthEntry,
    TermsAuthEntry,
} from "./InteractiveAuthEntryComponents";

describe("<EmailIdentityAuthEntry/>", () => {
    const renderIdentityAuth = () => {
        const matrixClient = createTestClient();

        return render(
            <EmailIdentityAuthEntry
                matrixClient={matrixClient}
                loginType={AuthType.Email}
                onPhaseChange={vi.fn()}
                submitAuthDict={vi.fn()}
                fail={vi.fn()}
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
                onPhaseChange={vi.fn()}
                submitAuthDict={vi.fn()}
                fail={vi.fn()}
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
        const spy = vi.spyOn(global.window, "open").mockImplementation(() => null);
        renderAuth();

        fireEvent.click(screen.getByRole("button", { name: "Continue to account" }));
        expect(spy).toHaveBeenCalledWith("https://example.com", "_blank");
    });

    test("should retry uia request on click", async () => {
        const submitAuthDict = vi.fn();
        renderAuth({ submitAuthDict });

        fireEvent.click(screen.getByRole("button", { name: "Retry" }));
        expect(submitAuthDict).toHaveBeenCalledWith({ type: AuthType.OAuth });
    });
});

describe("<TermsAuthEntry/>", () => {
    const renderAuth = (policy: Policy, props = {}) => {
        const matrixClient = createTestClient();

        return render(
            <TermsAuthEntry
                matrixClient={matrixClient}
                loginType={AuthType.Email}
                onPhaseChange={vi.fn()}
                submitAuthDict={vi.fn()}
                fail={vi.fn()}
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

describe("<ConvayAssertionAuthEntry/> (S-09)", () => {
    const usable = { assertion: "a.b.c", verifier: "v".repeat(64), userId: "@userId:matrix.org" };

    /** A confirmation whose outcome the test decides. */
    function pendingConfirmation() {
        let settle!: { resolve: (u: typeof usable) => void; reject: (e: Error) => void };
        const result = new Promise<typeof usable>((resolve, reject) => (settle = { resolve, reject }));
        const confirmation = { result, cancel: vi.fn() };
        vi.spyOn(convayAssertion, "confirmWithConvay").mockReturnValue(confirmation);
        return { confirmation, settle };
    }

    const renderAuth = (props = {}) => {
        const submitAuthDict = vi.fn();
        const onCancel = vi.fn();
        const matrixClient = createTestClient();
        render(
            <ConvayAssertionAuthEntry
                matrixClient={matrixClient}
                loginType="com.convay.login.assertion"
                onPhaseChange={vi.fn()}
                submitAuthDict={submitAuthDict}
                fail={vi.fn()}
                clientSecret="my secret"
                onCancel={onCancel}
                {...props}
            />,
        );
        return { submitAuthDict, onCancel, matrixClient };
    };

    test("is the entry for the homeserver's Convay login type", () => {
        expect(getEntryComponentForLoginType("com.convay.login.assertion" as AuthType)).toBe(ConvayAssertionAuthEntry);
    });

    test("confirms the signed-in user with Convay and submits the assertion with its verifier", async () => {
        const { settle } = pendingConfirmation();
        const { submitAuthDict, matrixClient } = renderAuth();

        fireEvent.click(screen.getByRole("button", { name: "Continue with Convay" }));
        expect(convayAssertion.confirmWithConvay).toHaveBeenCalledWith(matrixClient.getSafeUserId());
        expect(screen.getByText("Finish confirming in the Convay window.")).toBeInTheDocument();

        settle.resolve(usable);
        await waitFor(() =>
            expect(submitAuthDict).toHaveBeenCalledWith({
                type: "com.convay.login.assertion",
                identifier: { type: "m.id.user", user: usable.userId },
                assertion: usable.assertion,
                verifier: usable.verifier,
            }),
        );
    });

    test("says so when the browser blocks the Convay window", async () => {
        const { settle } = pendingConfirmation();
        const { submitAuthDict } = renderAuth();

        fireEvent.click(screen.getByRole("button", { name: "Continue with Convay" }));
        settle.reject(new convayAssertion.PopupBlockedError("blocked"));

        expect(await screen.findByRole("alert")).toHaveTextContent("Allow pop-ups");
        expect(screen.getByRole("button", { name: "Continue with Convay" })).toBeInTheDocument();
        expect(submitAuthDict).not.toHaveBeenCalled();
    });

    test("says so when confirming does not finish", async () => {
        const { settle } = pendingConfirmation();
        renderAuth();

        fireEvent.click(screen.getByRole("button", { name: "Continue with Convay" }));
        settle.reject(new convayAssertion.ConvaySignInError("Convay confirmed someone else."));

        expect(await screen.findByRole("alert")).toHaveTextContent("Confirming with Convay did not finish");
    });

    test("Cancel stops waiting for the window first, then cancels the prompt", () => {
        const { confirmation } = pendingConfirmation();
        const { onCancel } = renderAuth();

        fireEvent.click(screen.getByRole("button", { name: "Continue with Convay" }));
        fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
        expect(confirmation.cancel).toHaveBeenCalled();
        expect(onCancel).not.toHaveBeenCalled();
        expect(screen.getByRole("button", { name: "Continue with Convay" })).toBeInTheDocument();

        fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
        expect(onCancel).toHaveBeenCalled();
    });

    test("shows the homeserver's error", () => {
        renderAuth({ errorText: "Invalid assertion" });
        expect(screen.getByRole("alert")).toHaveTextContent("Invalid assertion");
    });
});
