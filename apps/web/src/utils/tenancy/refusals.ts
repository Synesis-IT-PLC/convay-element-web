/*
Copyright 2026 Synesis IT PLC

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE files in the repository root for full details.
*/

import { MatrixError } from "matrix-js-sdk/src/matrix";

import { _t } from "../../languageHandler";

/**
 * The field of a `403 M_FORBIDDEN` error body in which the Convay tenancy
 * module names the rule that refused the request. The `error` text beside it
 * is not translated, and on an invite Synapse writes it itself.
 */
export const CONVAY_ERROR_FIELD = "com.convay.error";

/**
 * A translated message for a tenancy refusal of an invite or a new chat
 * (Convay tenancy, EW-04), or undefined when the error is not one of those.
 *
 * "Not in your organization" is also the answer for a user ID that does not
 * exist: the server answers both the same way, so the message covers both.
 *
 * @param err - The error a request was rejected with.
 */
export function inviteRefusalText(err: unknown): string | undefined {
    if (!(err instanceof MatrixError)) return undefined;
    switch (err.data?.[CONVAY_ERROR_FIELD]) {
        case "CONVAY_NOT_IN_ORGANIZATION":
            return _t("invite|error_not_in_organization");
        case "CONVAY_NO_ORGANIZATION":
            return _t("invite|error_no_organization");
        case "CONVAY_UNAVAILABLE":
            return _t("invite|error_organization_unavailable");
        default:
            return undefined;
    }
}
