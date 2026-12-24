/*
Copyright 2024 New Vector Ltd.
Copyright 2019, 2020 The Matrix.org Foundation C.I.C.
Copyright 2018, 2019 New Vector Ltd

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE files in the repository root for full details.
*/

import { type AuthDict, type IAuthData, type MatrixClient, MatrixError } from "matrix-js-sdk/src/matrix";
import { AuthType } from "matrix-js-sdk/src/interactive-auth";

import { SSOAuthEntry } from "./components/views/auth/InteractiveAuthEntryComponents";
import Modal from "./Modal";
import { _t } from "./languageHandler";
import InteractiveAuthDialog from "./components/views/dialogs/InteractiveAuthDialog";
import { getMatrixPassword } from "./utils/matrixPassword";

function describeUiAuth(authData: AuthDict | null): Record<string, unknown> {
    const matrixPassword = getMatrixPassword();
    const auth = (authData ?? {}) as Record<string, unknown>;
    const identifier = auth.identifier as { user?: string } | undefined;
    const password = typeof auth.password === "string" ? auth.password : undefined;
    return {
        hasAuth: authData !== null,
        type: auth.type,
        user: identifier?.user ?? auth.user,
        hasSession: Boolean(auth.session),
        passwordLength: password?.length ?? 0,
        passwordMatchesMatrixPassword: Boolean(matrixPassword && password === matrixPassword),
    };
}

function describeUiAuthError(error: unknown): Record<string, unknown> {
    if (!(error instanceof MatrixError)) {
        return { message: error instanceof Error ? error.message : String(error) };
    }
    return {
        httpStatus: error.httpStatus,
        errcode: error.errcode,
        error: error.error,
        flows: error.data?.flows,
        completed: error.data?.completed,
        hasSession: Boolean(error.data?.session),
    };
}

/**
 * Ensures that cross signing keys are created and uploaded for the user.
 * The homeserver may require user-interactive auth to upload the keys, in
 * which case the user will be prompted to authenticate.
 *
 * This function does not set up backups of the created cross-signing keys
 * (or message keys): the cross-signing keys are stored locally and will be
 * lost requiring a crypto reset, if the user logs out or loses their session.
 *
 * @param cli The Matrix Client to use
 */
export async function createCrossSigning(cli: MatrixClient): Promise<void> {
    const cryptoApi = cli.getCrypto();
    if (!cryptoApi) {
        throw new Error("No crypto API found!");
    }

    await cryptoApi.bootstrapCrossSigning({
        authUploadDeviceSigningKeys: (makeRequest) => uiAuthCallback(cli, makeRequest),
    });
}

/**
 * Upload the cross-signing keys, handling user-interactive auth if the homeserver requires it.
 *
 * @param matrixClient The Matrix Client to use
 * @param makeRequest Function which makes the upload request with the given auth data
 * @param passwordAuth Password auth collected from the user in advance. If the homeserver accepts a password on its
 *     own, this is submitted straight away instead of prompting the user.
 */
export async function uiAuthCallback(
    matrixClient: MatrixClient,
    makeRequest: (authData: AuthDict | null) => Promise<void>,
    passwordAuth?: AuthDict,
): Promise<void> {
    const loggedMakeRequest = async (authData: AuthDict | null): Promise<void> => {
        console.log("[uia] device signing upload request", describeUiAuth(authData));
        try {
            await makeRequest(authData);
            console.log("[uia] device signing upload succeeded");
        } catch (error) {
            console.warn("[uia] device signing upload failed", describeUiAuthError(error));
            throw error;
        }
    };

    try {
        await loggedMakeRequest(null);
    } catch (error) {
        if (!(error instanceof MatrixError) || !error.data || !error.data.flows) {
            // Not a UIA response
            throw error;
        }

        const { flows, session } = error.data as IAuthData;
        const acceptsPasswordOnly = flows?.some(({ stages }) => stages.length === 1 && stages[0] === AuthType.Password);
        if (passwordAuth && acceptsPasswordOnly) {
            await loggedMakeRequest({ ...passwordAuth, session });
            return;
        }

        const dialogAesthetics = {
            [SSOAuthEntry.PHASE_PREAUTH]: {
                title: _t("auth|uia|sso_title"),
                body: _t("auth|uia|sso_preauth_body"),
                continueText: _t("auth|sso"),
                continueKind: "primary",
            },
            [SSOAuthEntry.PHASE_POSTAUTH]: {
                title: _t("encryption|confirm_encryption_setup_title"),
                body: _t("encryption|confirm_encryption_setup_body"),
                continueText: _t("action|confirm"),
                continueKind: "primary",
            },
        };

        const { finished } = Modal.createDialog(InteractiveAuthDialog, {
            title: "",
            matrixClient,
            makeRequest: loggedMakeRequest,
            authData: error.data as IAuthData,
            aestheticsForStagePhases: {
                [SSOAuthEntry.LOGIN_TYPE]: dialogAesthetics,
                [SSOAuthEntry.UNSTABLE_LOGIN_TYPE]: dialogAesthetics,
            },
        });
        const [confirmed] = await finished;
        if (!confirmed) {
            throw new Error("Cross-signing key upload auth canceled");
        }
    }
}
