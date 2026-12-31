/*
Copyright 2026 New Vector Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE files in the repository root for full details.
*/

import fetchMock from "@fetch-mock/jest";
import { type MatrixClient } from "matrix-js-sdk/src/matrix";

import SdkConfig from "../../../src/SdkConfig";
import {
    applyPendingLoginApiSession,
    clearPendingLoginApiSession,
    isGuessedEmail,
    loginViaLoginApi,
    possibleEmailsFromMatrixUserId,
    setPendingLoginApiSession,
} from "../../../src/utils/authenticateViaLoginApi";

describe("authenticateViaLoginApi", () => {
    beforeEach(() => {
        localStorage.clear();
        clearPendingLoginApiSession();
    });

    describe("possibleEmailsFromMatrixUserId", () => {
        it.each([
            ["@aliceatexample.com:server", ["alice@example.com"]],
            ["@userateducation.gov.bd:server", ["user@education.gov.bd", "userateduc@ion.gov.bd"]],
            ["@patakiatgmail.com:server", ["p@akiatgmail.com", "pataki@gmail.com"]],
            // Not created from an email
            ["@alice:server", []],
            ["@kate:server", []],
            [null, []],
        ])("%s -> %s", (userId, expected) => {
            expect(possibleEmailsFromMatrixUserId(userId)).toEqual(expected);
        });
    });

    it("masks the email and login_api in the console, and never logs the password or token", async () => {
        const log = jest.spyOn(console, "log").mockImplementation(() => {});
        SdkConfig.put({ login_api: "https://login.example.com/authenticate" });
        fetchMock.post("https://login.example.com/authenticate", { accessToken: "convay-token" });

        await expect(loginViaLoginApi("crux.hare@example.com", "convay-secret")).resolves.toEqual({
            ok: true,
            accessToken: "convay-token",
        });

        const output = JSON.stringify(log.mock.calls);
        expect(output).toContain("crux***@example.com");
        expect(output).toContain("https://logi***/***");
        for (const secret of ["crux.hare", "login.example.com", "convay-secret", "convay-token"]) {
            expect(output).not.toContain(secret);
        }

        log.mockRestore();
        SdkConfig.reset();
    });

    describe("isGuessedEmail", () => {
        it.each([
            ["userateduc@ion.gov.bd", "@userateducation.gov.bd:server", true],
            // Could also be the real email, but it can't be told apart from the guess
            ["user@education.gov.bd", "@userateducation.gov.bd:server", false],
            // The name contains "at", so this could be a guess, even though it's right
            ["fatema@example.com", "@fatemaatexample.com:server", true],
            ["alice@example.com", "@aliceatexample.com:server", false],
        ])("%s for %s -> %s", (email, userId, expected) => {
            expect(isGuessedEmail(email, userId)).toBe(expected);
        });
    });

    describe("applyPendingLoginApiSession", () => {
        const clientFor = (userId: string): MatrixClient => ({ getUserId: () => userId }) as unknown as MatrixClient;

        it("saves the email the user logged in with", () => {
            setPendingLoginApiSession({ email: "user@education.gov.bd" });
            applyPendingLoginApiSession(clientFor("@userateducation.gov.bd:server"));
            expect(localStorage.getItem("mx_user_email")).toBe("user@education.gov.bd");
        });

        it.each([
            // The name contains "at", but the last "at" is still the right place to split
            ["@fatemaatexample.com:server", "fatema@example.com"],
            ["@aliceatexample.com:server", "alice@example.com"],
            // A guess, which the password check knows not to trust
            ["@userateducation.gov.bd:server", "userateduc@ion.gov.bd"],
        ])("saves the email derived from the username %s, which remote logout needs", (userId, email) => {
            applyPendingLoginApiSession(clientFor(userId));
            expect(localStorage.getItem("mx_user_email")).toBe(email);
        });

        it("saves nothing if the username wasn't created from an email", () => {
            applyPendingLoginApiSession(clientFor("@alice:server"));
            expect(localStorage.getItem("mx_user_email")).toBeNull();
        });
    });
});
