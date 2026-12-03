/*
Copyright 2026 Synesis IT PLC

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE files in the repository root for full details.
*/

import { describe, it, expect } from "vitest";
import { MatrixError } from "matrix-js-sdk/src/matrix";

import { CONVAY_ERROR_FIELD, inviteRefusalText } from "./refusals";

function refusal(code: unknown): MatrixError {
    return new MatrixError({ errcode: "M_FORBIDDEN", error: "Not allowed", [CONVAY_ERROR_FIELD]: code }, 403);
}

describe("inviteRefusalText", () => {
    it.each([
        ["CONVAY_NOT_IN_ORGANIZATION", "This person is not in your organization, or the user ID does not exist."],
        [
            "CONVAY_NO_ORGANIZATION",
            "You are not a member of an organization, so you cannot invite people or start chats.",
        ],
        ["CONVAY_UNAVAILABLE", "Your organization could not be checked. Please try again later."],
    ])("translates %s", (code, text) => {
        expect(inviteRefusalText(refusal(code))).toBe(text);
    });

    it.each([
        ["another tenancy refusal", refusal("CONVAY_ROOM_SETTING_NOT_ALLOWED")],
        ["an unknown code", refusal("SOMETHING_ELSE")],
        ["a code that is not text", refusal(7)],
        ["a refusal without the field", new MatrixError({ errcode: "M_FORBIDDEN" }, 403)],
        ["an error that is not from the server", new Error("CONVAY_NOT_IN_ORGANIZATION")],
        ["nothing", undefined],
    ])("leaves %s alone", (_, error) => {
        expect(inviteRefusalText(error)).toBeUndefined();
    });
});
