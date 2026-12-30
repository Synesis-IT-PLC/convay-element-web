/*
Copyright 2026 New Vector Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE files in the repository root for full details.
*/

import { maskEmail, maskUrl, maskUsername } from "../../../src/utils/maskForLog";

describe("maskForLog", () => {
    it.each([
        ["crux.hare6284@example.com", "crux***@example.com"],
        ["alice@example.com", "alic***@example.com"],
        // Showing 4 letters would show the whole name
        ["kate@example.com", "***@example.com"],
        ["not-an-email", "not-***"],
        ["", "(none)"],
        [null, "(none)"],
        [undefined, "(none)"],
    ])("maskEmail(%s) -> %s", (email, expected) => {
        expect(maskEmail(email)).toBe(expected);
    });

    it.each([
        ["crux.hare6284atexample.com", "crux***"],
        ["@crux.hare6284atexample.com:matrix.org", "@crux***:matrix.org"],
        ["@crux.hare6284atexample.com:localhost:8008", "@crux***:localhost:8008"],
        ["@bob:matrix.org", "@***:matrix.org"],
        ["bob", "***"],
        [undefined, "(none)"],
    ])("maskUsername(%s) -> %s", (username, expected) => {
        expect(maskUsername(username)).toBe(expected);
    });

    it.each([
        ["https://login.example.com:8092/v1/authenticate?key=secret", "https://logi***/***"],
        ["not a url", "***"],
        [undefined, "(none)"],
    ])("maskUrl(%s) -> %s", (url, expected) => {
        expect(maskUrl(url)).toBe(expected);
    });
});
