/*
Copyright 2026 Synesis IT PLC

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE files in the repository root for full details.
*/

import { describe, it, expect } from "vitest";
import { MatrixError } from "matrix-js-sdk/src/matrix";

import { CONVAY_ERROR_FIELD, tenancyRefusalText } from "./refusals";

function refusal(code: unknown): MatrixError {
    return new MatrixError({ errcode: "M_FORBIDDEN", error: "Not allowed", [CONVAY_ERROR_FIELD]: code }, 403);
}

describe("tenancyRefusalText", () => {
    it.each([
        ["person", "This person is not in your organization, or the user ID does not exist"],
        ["room", "This room is not in your organization, or it does not exist"],
    ] as const)("says what is not in the organization when the refusal is about a %s", (subject, text) => {
        expect(tenancyRefusalText(refusal("CONVAY_NOT_IN_ORGANIZATION"), subject)).toBe(text);
    });

    it.each([
        [
            "CONVAY_NO_ORGANIZATION",
            "You are not a member of an organization yet. Ask your organization's admin to add you",
        ],
        ["CONVAY_ORGANIZATION_NOT_HELD", "You are not a member of the organization this room would belong to"],
        [
            "CONVAY_ROOM_SETTING_NOT_ALLOWED",
            "Your organization only allows rooms that their members alone can find, read and join",
        ],
        [
            "CONVAY_UPGRADE_NOT_ALLOWED",
            "This upgrade would take the room out of your organization, or carry over its room directory listing or address",
        ],
        ["CONVAY_THIRD_PARTY_INVITE_NOT_ALLOWED", "Invitations by email address or phone number are not allowed"],
        ["CONVAY_UNAVAILABLE", "Your organization could not be checked. Please try again later"],
        [
            "CONVAY_ORGANIZATION_STORAGE_FULL",
            "Your organization has used all of its file storage. Ask your organization's admin about the limit",
        ],
        [
            "CONVAY_ORGANIZATION_ROOM_LIMIT",
            "Your organization has as many rooms as its plan allows. Ask your organization's admin about the limit",
        ],
    ])("translates %s the same way for a person and a room", (code, text) => {
        expect(tenancyRefusalText(refusal(code), "person")).toBe(text);
        expect(tenancyRefusalText(refusal(code), "room")).toBe(text);
    });

    it("never shows the server's own text", () => {
        expect(tenancyRefusalText(refusal("CONVAY_NOT_IN_ORGANIZATION"), "room")).not.toContain("Not allowed");
    });

    it.each([
        ["an unknown code", refusal("SOMETHING_ELSE")],
        ["a code that is not text", refusal(7)],
        ["a refusal without the field", new MatrixError({ errcode: "M_FORBIDDEN" }, 403)],
        ["an error that is not from the server", new Error("CONVAY_NOT_IN_ORGANIZATION")],
        ["nothing", undefined],
    ])("leaves %s to the caller", (_, error) => {
        expect(tenancyRefusalText(error, "person")).toBeUndefined();
    });
});
