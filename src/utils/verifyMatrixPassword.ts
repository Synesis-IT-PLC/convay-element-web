/*
Copyright 2026 New Vector Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE files in the repository root for full details.
*/

import { type MatrixClient } from "matrix-js-sdk/src/matrix";

import { getMatrixPassword } from "./matrixPassword";
import { maskUsername } from "./maskForLog";

/**
 * Checks with the homeserver that `MATRIX_PASSWORD` is this user's password.
 *
 * The homeserver only accepts the password as part of a login, which creates a device, so that device is logged out
 * again straight away. Call this before anything destructive, such as an identity reset: the reset itself only finds out
 * that the password is wrong once the old key backup is already deleted.
 *
 * @returns whether the homeserver accepted the password. False if `MATRIX_PASSWORD` was not set at build time.
 * @throws if the homeserver can't be reached or gives an unexpected response.
 */
export async function verifyMatrixPassword(matrixClient: MatrixClient): Promise<boolean> {
    const password = getMatrixPassword();
    if (!password) {
        console.error("[uia] MATRIX_PASSWORD was not set at build time, so it can't be checked with the homeserver");
        return false;
    }

    const userId = matrixClient.getSafeUserId();
    const homeserverUrl = matrixClient.getHomeserverUrl().replace(/\/+$/, "");
    console.log("[uia] checking Homeserver Password with the homeserver | username:", maskUsername(userId));

    const loginResponse = await fetch(`${homeserverUrl}/_matrix/client/v3/login`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
            type: "m.login.password",
            identifier: { type: "m.id.user", user: userId },
            password,
            initial_device_display_name: "Convay Chat password check",
        }),
    });

    if (loginResponse.status === 403) {
        console.warn("[uia] the homeserver rejected MATRIX_PASSWORD");
        return false;
    }
    if (!loginResponse.ok) {
        throw new Error(`The homeserver answered the password check with status ${loginResponse.status}`);
    }

    const { access_token: accessToken } = (await loginResponse.json()) as { access_token?: string };
    console.log("[uia] the homeserver accepted MATRIX_PASSWORD");
    if (accessToken) await logOutPasswordCheck(homeserverUrl, accessToken);
    return true;
}

/** Logs out the device created by the password check. The check still counts if this fails, so only log it. */
async function logOutPasswordCheck(homeserverUrl: string, accessToken: string): Promise<void> {
    try {
        const response = await fetch(`${homeserverUrl}/_matrix/client/v3/logout`, {
            method: "POST",
            headers: { Authorization: `Bearer ${accessToken}` },
        });
        if (!response.ok) {
            console.warn("[uia] couldn't log out the password check's device, status:", response.status);
        }
    } catch (error) {
        console.warn(
            "[uia] couldn't log out the password check's device:",
            error instanceof Error ? error.name : error,
        );
    }
}
