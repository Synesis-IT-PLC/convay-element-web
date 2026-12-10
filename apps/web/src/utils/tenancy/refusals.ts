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
 * is not translated, and on an invite or a join Synapse writes it itself.
 */
export const CONVAY_ERROR_FIELD = "com.convay.error";

/**
 * What the refused request was about: a person (an invite, or a new chat with
 * them) or a room (joining it). Only "not in your organization" depends on it.
 */
export type RefusalSubject = "person" | "room";

/**
 * A translated, plain message for a refusal by the Convay tenancy module
 * (EW-04, EW-06), or undefined when the error is not one, so the caller keeps
 * its own message. Never the server's own text.
 *
 * "Not in your organization" is also the answer for a user ID or room that
 * does not exist: the server answers both the same way, so the message
 * covers both.
 *
 * The messages have no final full stop: Element follows a per-person invite
 * error with a colon.
 *
 * @param err - The error a request was rejected with.
 * @param subject - What the request was about.
 */
export function tenancyRefusalText(err: unknown, subject: RefusalSubject): string | undefined {
    if (!(err instanceof MatrixError)) return undefined;
    switch (err.data?.[CONVAY_ERROR_FIELD]) {
        case "CONVAY_NOT_IN_ORGANIZATION":
            return subject === "room"
                ? _t("tenancy_refusal|not_in_organization_room")
                : _t("tenancy_refusal|not_in_organization_person");
        case "CONVAY_NO_ORGANIZATION":
            return _t("tenancy_refusal|no_organization");
        case "CONVAY_ORGANIZATION_NOT_HELD":
            return _t("tenancy_refusal|organization_not_held");
        case "CONVAY_ROOM_SETTING_NOT_ALLOWED":
            return _t("tenancy_refusal|room_setting_not_allowed");
        case "CONVAY_UPGRADE_NOT_ALLOWED":
            return _t("tenancy_refusal|upgrade_not_allowed");
        case "CONVAY_THIRD_PARTY_INVITE_NOT_ALLOWED":
            return _t("tenancy_refusal|third_party_invite_not_allowed");
        case "CONVAY_UNAVAILABLE":
            return _t("tenancy_refusal|unavailable");
        case "CONVAY_ORGANIZATION_STORAGE_FULL":
            return _t("tenancy_refusal|organization_storage_full");
        case "CONVAY_ORGANIZATION_ROOM_LIMIT":
            return _t("tenancy_refusal|organization_room_limit");
        default:
            return undefined;
    }
}
