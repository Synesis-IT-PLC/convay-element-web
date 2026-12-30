/*
 * Copyright 2024-2025 New Vector Ltd.
 *
 * SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
 * Please see LICENSE files in the repository root for full details.
 */

import { Button, InlineSpinner, VisualList, VisualListItem } from "@vector-im/compound-web";
import CheckIcon from "@vector-im/compound-design-tokens/assets/web/icons/check";
import InfoIcon from "@vector-im/compound-design-tokens/assets/web/icons/info";
import ErrorIcon from "@vector-im/compound-design-tokens/assets/web/icons/error-solid";
import React, { type JSX, useEffect, useRef, useState } from "react";
import { AuthType, type AuthDict, type IAuthData } from "matrix-js-sdk/src/interactive-auth";
import { logger } from "matrix-js-sdk/src/logger";
import { MatrixError } from "matrix-js-sdk/src/matrix";

import { _t } from "../../../../languageHandler";
import SdkConfig from "../../../../SdkConfig";
import InteractiveAuth, { type InteractiveAuthCallback } from "../../../structures/InteractiveAuth";
import { EncryptionCard } from "./EncryptionCard";
import { EncryptionCardButtons } from "./EncryptionCardButtons";
import { EncryptionCardEmphasisedContent } from "./EncryptionCardEmphasisedContent";
import { useMatrixClientContext } from "../../../../contexts/MatrixClientContext";
import { resetIdentity } from "../../../../utils/crypto/resetIdentity";

interface ResetIdentityBodyProps {
    /**
     * Called when the identity is reset.
     */
    onReset: () => void;

    /**
     * Called when the cancel button is clicked.
     */
    onCancelClick: () => void;

    /**
     * The variant of the panel to show. We show more warnings in the 'compromised' variant (no use in showing a user
     * this warning if they have to reset because they no longer have their key)
     */
    variant: ResetIdentityBodyVariant;
}

/**
 * The variant of the panel to show.  This affects the message displayed to the user.
 *
 * "compromised" is shown when the user chose 'Reset cryptographic identity' explicitly in settings, usually because
 * they believe their identity has been compromised.
 *
 * "sync_failed" is shown when the user tried to recover their identity but the process failed, probably because
 * the required information is missing from recovery.
 *
 * "forgot" is shown when the user chose 'Forgot recovery key?' during `SetupEncryptionToast`.
 *
 * "confirm" is shown when the user chose 'Reset all' during `SetupEncryptionBody`.
 *
 * "no_verification_method" is shown when the device is unverified and has no way of
 * obtaining the existing keys, and hence the identity needs to be reset to have
 * a cross-signed device.
 */
export type ResetIdentityBodyVariant = "compromised" | "forgot" | "sync_failed" | "confirm" | "no_verification_method";

/**
 * The step of the reset that the user is on.
 *
 * "password" is only used when `login_api` is configured. Otherwise, the user is asked to authenticate during the reset.
 */
type Step = "confirm" | "password" | "in_progress";

/** Makes {@link InteractiveAuth} show the password stage without asking the homeserver which stages it supports. */
const PASSWORD_AUTH_DATA: IAuthData = { flows: [{ stages: [AuthType.Password] }], params: {} };

/** Hands the auth data entered by the user back to us, instead of making a request with it. */
const returnAuth = async (auth: AuthDict | null): Promise<AuthDict | null> => auth;

/**
 * User interface component allowing the user to reset their cryptographic identity.
 *
 * Used by {@link ResetIdentityPanel}.
 */
export function ResetIdentityBody({ onCancelClick, onReset, variant }: ResetIdentityBodyProps): JSX.Element {
    const matrixClient = useMatrixClientContext();

    const [step, setStep] = useState<Step>("confirm");
    const [error, setError] = useState<string | null>(null);

    // Whilst the reset is running, we disable the "Continue" button so it can't be
    // clicked again, and warn the user not to close the window.
    const inProgress = step === "in_progress";

    // Whether the user left before the reset started, with the cancel button or by closing the screen in another way.
    // The password check carries on in the background, so this stops it from starting the reset when it finishes.
    const cancelledRef = useRef(false);
    useEffect(() => {
        // Strict mode runs the cleanup once straight after mounting, so this has to be set back.
        cancelledRef.current = false;
        return () => {
            cancelledRef.current = true;
        };
    }, []);

    const onFailed = (e: unknown): void => {
        // The details are only for the console: they can be long, and mean nothing to the user.
        logger.error("Failed to reset identity", e);
        setError(
            isDeviceOutOfSync(e)
                ? _t("settings|encryption|advanced|reset_failed_out_of_sync")
                : _t("settings|encryption|advanced|reset_failed"),
        );
        setStep("confirm");
    };

    const startReset = async (passwordAuth?: AuthDict): Promise<void> => {
        setStep("in_progress");
        try {
            await resetIdentity(matrixClient, passwordAuth);
        } catch (e) {
            onFailed(e);
            return;
        }
        // Outside the `try`, so that an error in the callback isn't reported as a failed reset. The reset is done, so
        // just log such an error rather than leave it unhandled, with the screen stuck on the spinner.
        try {
            onReset();
        } catch (e) {
            logger.error("Identity reset, but the callback for it failed", e);
        }
    };

    const onContinueClick = async (): Promise<void> => {
        cancelledRef.current = false;
        setError(null);
        if (SdkConfig.get("login_api")) {
            // Ask for the password before anything is reset: see `resetIdentity` for why. The password stage checks the
            // Convay password with `login_api`, and then `MATRIX_PASSWORD` with the homeserver, so a wrong password is
            // found before the old key backup and secret storage are deleted.
            setStep("password");
        } else {
            await startReset();
        }
    };

    const onPasswordAuthFinished: InteractiveAuthCallback<AuthDict | null> = async (success, result): Promise<void> => {
        if (cancelledRef.current) return;
        if (success) {
            await startReset(result as AuthDict);
        } else {
            onFailed(result);
        }
    };

    const onPasswordCancelClick = (): void => {
        cancelledRef.current = true;
        onCancelClick();
    };

    if (step === "password") {
        // This is shown in place rather than in a dialog, because opening another dialog would unmount this component
        // when it is itself inside one, and so lose track of the reset being in progress.
        return (
            <EncryptionCard Icon={ErrorIcon} destructive={true} title={titleForVariant(variant)}>
                <InteractiveAuth
                    matrixClient={matrixClient}
                    authData={PASSWORD_AUTH_DATA}
                    makeRequest={returnAuth}
                    onAuthFinished={onPasswordAuthFinished}
                />
                <EncryptionCardButtons>
                    <Button kind="tertiary" onClick={onPasswordCancelClick}>
                        {_t("action|cancel")}
                    </Button>
                </EncryptionCardButtons>
            </EncryptionCard>
        );
    }

    return (
        <EncryptionCard Icon={ErrorIcon} destructive={true} title={titleForVariant(variant)}>
            <EncryptionCardEmphasisedContent>
                <VisualList>
                    <VisualListItem Icon={CheckIcon} success={true}>
                        {_t("settings|encryption|advanced|breadcrumb_first_description")}
                    </VisualListItem>
                    <VisualListItem Icon={InfoIcon}>
                        {_t("settings|encryption|advanced|breadcrumb_second_description")}
                    </VisualListItem>
                    <VisualListItem Icon={InfoIcon}>
                        {_t("settings|encryption|advanced|breadcrumb_third_description")}
                    </VisualListItem>
                </VisualList>
                {variant === "compromised" && <span>{_t("settings|encryption|advanced|breadcrumb_warning")}</span>}
            </EncryptionCardEmphasisedContent>
            {error && (
                <EncryptionCardEmphasisedContent>
                    <span role="alert">{error}</span>
                </EncryptionCardEmphasisedContent>
            )}
            <EncryptionCardButtons>
                <Button destructive={true} disabled={inProgress} onClick={onContinueClick}>
                    {inProgress ? (
                        <>
                            <InlineSpinner /> {_t("settings|encryption|advanced|reset_in_progress")}
                        </>
                    ) : (
                        _t("action|continue")
                    )}
                </Button>
                {inProgress ? (
                    <EncryptionCardEmphasisedContent>
                        <span className="mx_ResetIdentityPanel_warning">
                            {_t("settings|encryption|advanced|do_not_close_warning")}
                        </span>
                    </EncryptionCardEmphasisedContent>
                ) : (
                    <Button kind="tertiary" onClick={onCancelClick}>
                        {_t("action|cancel")}
                    </Button>
                )}
            </EncryptionCardButtons>
        </EncryptionCard>
    );
}

/**
 * Whether the reset failed because the homeserver holds different one-time keys for this device than we do.
 *
 * This happens if the local crypto store was recreated but the device ID stayed the same. Trying again doesn't help: the
 * user needs a new device ID, which they get by logging in again.
 *
 * Synapse has no specific error code for this: it answers `/keys/upload` with a 400 and `M_UNKNOWN`. The message check
 * accepts any wording that says a one-time key already exists, and if the wording changes completely, the user sees the
 * generic failure message instead.
 */
function isDeviceOutOfSync(error: unknown): boolean {
    if (!(error instanceof MatrixError) || error.httpStatus !== 400) return false;
    if (error.url && !error.url.includes("/keys/upload")) return false;
    return /one[\s_-]?time[\s_-]?key\b.*\bexists\b/i.test(error.data?.error ?? "");
}

/** The title that {@link ResetIdentityBody} shows for the given variant. */
export function titleForVariant(variant: ResetIdentityBodyVariant): string {
    switch (variant) {
        case "compromised":
        case "confirm":
            return _t("settings|encryption|advanced|breadcrumb_title");
        case "sync_failed":
            return _t("settings|encryption|advanced|breadcrumb_title_sync_failed");
        case "forgot":
            return _t("settings|encryption|advanced|breadcrumb_title_forgot");
        case "no_verification_method":
            return _t("settings|encryption|advanced|breadcrumb_title_cant_confirm");
    }
}
