/*
Copyright 2026 New Vector Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE files in the repository root for full details.
*/

import { type AuthDict, type MatrixClient, MatrixError } from "matrix-js-sdk/src/matrix";
import { type CryptoApi } from "matrix-js-sdk/src/crypto-api";
import { type Mocked } from "jest-mock";

import Modal from "../../../../src/Modal";
import { resetIdentity } from "../../../../src/utils/crypto/resetIdentity";

describe("resetIdentity", () => {
    const passwordAuth: AuthDict = { type: "m.login.password", password: "secret" };

    let crypto: Mocked<CryptoApi>;
    let client: MatrixClient;
    /** The request to upload the new public keys */
    let upload: jest.Mock;

    function crossSigningStatus(cached: boolean): Awaited<ReturnType<CryptoApi["getCrossSigningStatus"]>> {
        return {
            publicKeysOnDevice: true,
            privateKeysInSecretStorage: false,
            privateKeysCachedLocally: { masterKey: cached, selfSigningKey: cached, userSigningKey: cached },
        };
    }

    function uiaError(stages: string[]): MatrixError {
        return new MatrixError({ flows: [{ stages }], session: "session_id" }, 401);
    }

    beforeEach(() => {
        upload = jest.fn().mockImplementation(async (auth: AuthDict | null) => {
            if (!auth) throw uiaError(["m.login.password"]);
        });
        crypto = {
            userHasCrossSigningKeys: jest.fn().mockResolvedValue(true),
            resetEncryption: jest.fn().mockImplementation((authCallback) => authCallback(upload)),
            getCrossSigningStatus: jest.fn().mockResolvedValue(crossSigningStatus(true)),
        } as unknown as Mocked<CryptoApi>;
        client = { getCrypto: () => crypto } as unknown as MatrixClient;
    });

    afterEach(() => {
        jest.restoreAllMocks();
    });

    it("should submit the password without prompting", async () => {
        const createDialog = jest.spyOn(Modal, "createDialog");

        await resetIdentity(client, passwordAuth);

        expect(upload.mock.calls).toEqual([[null], [{ ...passwordAuth, session: "session_id" }]]);
        expect(createDialog).not.toHaveBeenCalled();
        expect(crypto.resetEncryption).toHaveBeenCalledTimes(1);
    });

    it("should refresh our public keys before resetting", async () => {
        await resetIdentity(client, passwordAuth);

        expect(crypto.userHasCrossSigningKeys.mock.invocationCallOrder[0]).toBeLessThan(
            crypto.resetEncryption.mock.invocationCallOrder[0],
        );
    });

    it("should prompt if the server does not accept a password on its own", async () => {
        upload.mockRejectedValue(uiaError(["m.login.sso"]));
        const createDialog = jest
            .spyOn(Modal, "createDialog")
            .mockReturnValue({ finished: Promise.resolve([true]), close: jest.fn() });

        await resetIdentity(client, passwordAuth);

        expect(createDialog).toHaveBeenCalled();
        expect(upload.mock.calls).toEqual([[null]]);
    });

    it("should retry once if the private keys are missing", async () => {
        crypto.getCrossSigningStatus.mockResolvedValueOnce(crossSigningStatus(false));

        await resetIdentity(client, passwordAuth);

        expect(crypto.resetEncryption).toHaveBeenCalledTimes(2);
    });

    it("should throw if the private keys are still missing after the retry", async () => {
        crypto.getCrossSigningStatus.mockResolvedValue(crossSigningStatus(false));

        await expect(resetIdentity(client, passwordAuth)).rejects.toThrow("The new identity keys are missing");
        expect(crypto.resetEncryption).toHaveBeenCalledTimes(2);
    });

    it("should not retry if that would mean prompting again", async () => {
        crypto.resetEncryption.mockResolvedValue(undefined);
        crypto.getCrossSigningStatus.mockResolvedValue(crossSigningStatus(false));

        await expect(resetIdentity(client)).rejects.toThrow("The new identity keys are missing");
        expect(crypto.resetEncryption).toHaveBeenCalledTimes(1);
    });

    it("should not retry if the server rejects the password", async () => {
        upload.mockRejectedValue(uiaError(["m.login.password"]));

        await expect(resetIdentity(client, passwordAuth)).rejects.toThrow(MatrixError);
        expect(crypto.resetEncryption).toHaveBeenCalledTimes(1);
    });
});
