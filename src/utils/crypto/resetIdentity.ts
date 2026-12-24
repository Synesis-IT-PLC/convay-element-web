/*
Copyright 2026 New Vector Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE files in the repository root for full details.
*/

import { type CryptoApi } from "matrix-js-sdk/src/crypto-api";
import { type AuthDict } from "matrix-js-sdk/src/interactive-auth";
import { logger as rootLogger } from "matrix-js-sdk/src/logger";
import { type MatrixClient } from "matrix-js-sdk/src/matrix";

import { uiAuthCallback } from "../../CreateCrossSigning";

const logger = rootLogger.getChild("resetIdentity:");

/**
 * Reset the user's cryptographic identity, and check that this device holds the new private keys afterwards.
 *
 * The new private keys are created before their public parts are uploaded. If the crypto layer processes a
 * `/keys/query` response containing the previous identity in between, it discards the new private keys, and
 * `resetEncryption` still resolves. Passing `passwordAuth` keeps that window short, because the upload does not have to
 * wait for the user to enter their password. It also lets us retry once without prompting again.
 *
 * @param matrixClient - The client whose identity should be reset.
 * @param passwordAuth - Password auth collected from the user in advance. If omitted, the user is prompted when the
 *    server asks for authentication.
 * @throws if the reset fails, or if the new private keys are not on this device afterwards.
 */
export async function resetIdentity(matrixClient: MatrixClient, passwordAuth?: AuthDict): Promise<void> {
    const crypto = matrixClient.getCrypto();
    if (!crypto) throw new Error("Encryption is not available.");

    const maxAttempts = passwordAuth ? 2 : 1;
    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
        // This refreshes our own public keys from the server, making it less likely that a query for them is still
        // outstanding when the new keys are created.
        await crypto.userHasCrossSigningKeys();

        await crypto.resetEncryption((makeRequest) => uiAuthCallback(matrixClient, makeRequest, passwordAuth));

        if (await hasAllPrivateKeys(crypto)) return;
        logger.error(`Private cross-signing keys missing after identity reset (attempt ${attempt} of ${maxAttempts})`);
    }

    throw new Error("The new identity keys are missing from this device.");
}

async function hasAllPrivateKeys(crypto: CryptoApi): Promise<boolean> {
    const { masterKey, selfSigningKey, userSigningKey } = (await crypto.getCrossSigningStatus())
        .privateKeysCachedLocally;
    return masterKey && selfSigningKey && userSigningKey;
}
