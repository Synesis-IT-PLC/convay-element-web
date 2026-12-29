/*
Copyright 2026 New Vector Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE files in the repository root for full details.
*/

import fetchMock from "@fetch-mock/jest";
import { type MatrixClient } from "matrix-js-sdk/src/matrix";

import * as MatrixPassword from "../../../src/utils/matrixPassword";
import { verifyMatrixPassword } from "../../../src/utils/verifyMatrixPassword";

const LOGIN_URL = "https://matrix.example.com/_matrix/client/v3/login";
const LOGOUT_URL = "https://matrix.example.com/_matrix/client/v3/logout";

describe("verifyMatrixPassword", () => {
    const client = {
        getSafeUserId: () => "@aliceatexample.com:example.com",
        getHomeserverUrl: () => "https://matrix.example.com",
    } as unknown as MatrixClient;

    beforeEach(() => {
        jest.spyOn(MatrixPassword, "getMatrixPassword").mockReturnValue("matrix-secret");
        jest.spyOn(console, "log").mockImplementation(() => {});
        jest.spyOn(console, "warn").mockImplementation(() => {});
        jest.spyOn(console, "error").mockImplementation(() => {});
    });

    afterEach(() => {
        jest.restoreAllMocks();
    });

    it("accepts the password and logs out the device the check created", async () => {
        fetchMock.post(LOGIN_URL, { access_token: "check-token" });
        fetchMock.post(LOGOUT_URL, {});

        await expect(verifyMatrixPassword(client)).resolves.toBe(true);

        const loginBody = JSON.parse(fetchMock.callHistory.lastCall(LOGIN_URL)!.options.body as string);
        expect(loginBody).toMatchObject({
            type: "m.login.password",
            identifier: { type: "m.id.user", user: "@aliceatexample.com:example.com" },
            password: "matrix-secret",
        });
        expect(fetchMock.callHistory.lastCall(LOGOUT_URL)!.options.headers).toEqual({
            authorization: "Bearer check-token",
        });
    });

    it("rejects the password if the homeserver does", async () => {
        fetchMock.post(LOGIN_URL, { status: 403, body: { errcode: "M_FORBIDDEN" } });

        await expect(verifyMatrixPassword(client)).resolves.toBe(false);
    });

    it("still accepts the password if logging out the check's device fails", async () => {
        fetchMock.post(LOGIN_URL, { access_token: "check-token" });
        fetchMock.post(LOGOUT_URL, 500);

        await expect(verifyMatrixPassword(client)).resolves.toBe(true);
    });

    it("fails if the homeserver gives an unexpected response", async () => {
        fetchMock.post(LOGIN_URL, 502);

        await expect(verifyMatrixPassword(client)).rejects.toThrow("status 502");
    });

    it("doesn't contact the homeserver if MATRIX_PASSWORD isn't set", async () => {
        jest.spyOn(MatrixPassword, "getMatrixPassword").mockReturnValue(undefined);
        fetchMock.post(LOGIN_URL, { access_token: "check-token" });

        await expect(verifyMatrixPassword(client)).resolves.toBe(false);
        expect(fetchMock.callHistory.called(LOGIN_URL)).toBe(false);
    });

    it("never logs the password or the token", async () => {
        fetchMock.post(LOGIN_URL, { access_token: "check-token" });
        fetchMock.post(LOGOUT_URL, {});
        await verifyMatrixPassword(client);

        const output = JSON.stringify([
            jest.mocked(console.log).mock.calls,
            jest.mocked(console.warn).mock.calls,
            jest.mocked(console.error).mock.calls,
        ]);
        expect(output).toContain("@alic***:example.com");
        expect(output).not.toContain("matrix-secret");
        expect(output).not.toContain("check-token");
    });
});
