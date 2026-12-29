/*
Copyright 2026 New Vector Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE files in the repository root for full details.
*/

import { logger } from "matrix-js-sdk/src/logger";
import { type MatrixClient } from "matrix-js-sdk/src/matrix";

import SdkConfig from "../SdkConfig";
import { decodeJwtPayload, fetchAndApplyOrgBranding, getOrganizationIdFromJwtPayload } from "./applyOrgBranding";
import { maskEmail, maskUrl } from "./maskForLog";

type LoginApiResponse = {
    accessToken?: string;
};

export type LoginApiResult = {
    ok: boolean;
    accessToken?: string;
};

type PendingLoginApiSession = {
    email: string;
    accessToken?: string;
};

let pendingSession: PendingLoginApiSession | null = null;

/**
 * Calls the configured login_api endpoint with email/password credentials.
 * Returns ok=true when login_api is not configured (Synapse-only flow).
 */
export async function loginViaLoginApi(email: string, password: string): Promise<LoginApiResult> {
    const loginApi = SdkConfig.get("login_api");
    console.log("[login_api] endpoint:", maskUrl(loginApi), "| email:", maskEmail(email));
    if (!loginApi) {
        return { ok: true };
    }

    try {
        const response = await fetch(loginApi, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ email, password }),
        });

        console.log("[login_api] status:", response.status, response.statusText);

        if (!response.ok) {
            console.warn("[login_api] non-200 response → validation failed");
            return { ok: false };
        }

        const data = (await response.json()) as LoginApiResponse;
        console.log("[login_api] accessToken present:", Boolean(data.accessToken));
        return { ok: Boolean(data.accessToken), accessToken: data.accessToken };
    } catch (error) {
        logger.error("Custom login_api authentication failed", error);
        return { ok: false };
    }
}

/**
 * Validates email/password credentials against the configured login_api endpoint.
 * Returns true when login_api is not configured (Synapse-only flow).
 */
export async function authenticateViaLoginApi(email: string, password: string): Promise<boolean> {
    const { ok } = await loginViaLoginApi(email, password);
    return ok;
}

/**
 * Remember login_api results until the Matrix session has been persisted,
 * since setLoggedIn clears localStorage before storing the new session.
 */
export function setPendingLoginApiSession(session: PendingLoginApiSession): void {
    pendingSession = session;
}

export function clearPendingLoginApiSession(): void {
    pendingSession = null;
}

/** e.g. `alice@example.com` -> `aliceatexample.com` */
export function matrixUsernameFromEmail(email: string): string {
    return email.trim().toLowerCase().replace("@", "at");
}

/**homeservver username convention e.g. `@aliceatexample.com:server` -> `aliceatexample.com` */
export function matrixLocalpartFromUserId(userId: string | null | undefined): string | undefined {
    if (!userId) return undefined;
    const localpart = userId.replace(/^@/, "").split(":")[0];
    return localpart || undefined;
}

/**
 * Lists every email that {@link matrixUsernameFromEmail} could have turned into this user's Matrix username.
 *
 * The original email cannot always be recovered, because it may itself contain "at": `useratexample.com` can only be
 * `user@example.com`, but `userateducation.gov.bd` can be `user@education.gov.bd` or `userateduc@ion.gov.bd`. Only
 * treat the result as the user's email if there is exactly one.
 */
export function possibleEmailsFromMatrixUserId(userId: string | null | undefined): string[] {
    const localpart = matrixLocalpartFromUserId(userId) ?? "";
    return [...localpart.matchAll(/at/g)]
        .map(({ index }) => ({ name: localpart.slice(0, index), domain: localpart.slice(index + 2) }))
        .filter(({ name, domain }) => name && /^[^.].*\.[^.]+$/.test(domain))
        .map(({ name, domain }) => `${name}@${domain}`);
}

/**
 * The most likely email for this user: the username split at its last "at", since domains rarely contain "at".
 *
 * This is right for names containing "at", such as `fatemaatexample.com` -> `fatema@example.com`, but wrong when the
 * domain contains "at", such as `userateducation.gov.bd` -> `userateduc@ion.gov.bd`.
 */
export function emailFromMatrixUserId(userId: string | null | undefined): string | undefined {
    return possibleEmailsFromMatrixUserId(userId).at(-1);
}

/**
 * Whether this email may have been worked out from the username rather than entered by the user or confirmed by
 * `login_api`. A guessed email can be wrong when the username contains more than one "at".
 */
export function isGuessedEmail(email: string, userId: string | null | undefined): boolean {
    return possibleEmailsFromMatrixUserId(userId).length > 1 && email === emailFromMatrixUserId(userId);
}

/**
 * Persist the user email and org branding credentials obtained from login_api,
 * mirroring what the /jwt login flow stores. Must run after setLoggedIn and
 * before post-login steps (identity reset / device verification) that need the email.
 */
export function applyPendingLoginApiSession(client: MatrixClient): void {
    const session = pendingSession;
    pendingSession = null;

    if (!session) {
        // The user logged in with their username, so this email is a guess. Remote logout needs it, and the password
        // check knows not to trust a guessed email, see `isGuessedEmail`.
        const email = emailFromMatrixUserId(client.getUserId());
        if (email) {
            localStorage.setItem("mx_user_email", email);
            console.log("[login_api] persisted user email derived from username:", maskEmail(email));
        }
        return;
    }

    localStorage.setItem("mx_user_email", session.email);
    console.log("[login_api] persisted user email:", maskEmail(session.email));

    if (!session.accessToken) return;

    const organizationId = getOrganizationIdFromJwtPayload(decodeJwtPayload(session.accessToken));
    if (!organizationId) {
        logger.warn("login_api: no organization id in token payload, org branding will not be applied");
        return;
    }
    void fetchAndApplyOrgBranding(session.accessToken, organizationId);
}
