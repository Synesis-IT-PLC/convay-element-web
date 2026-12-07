/*
Copyright 2026 Synesis IT PLC

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE files in the repository root for full details.
*/

/*
 * Helpers for the e2e tests of signing in and confirming with Convay (S-04, S-09): a stand-in for Convay's assertion
 * page, and checks of what the page logs and keeps.
 */

import { type BrowserContext, type Page } from "@playwright/test";
import crypto from "node:crypto";

import { expect } from "../../element-web-test";
import { type ConvaySynapseContainer } from "../../testcontainers/convay-tenancy";

/** Convay's assertion page in these tests; the browser never reaches it, the test answers for it. */
export const CONVAY_PAGE = "https://convay.test/chat/assertion";

/**
 * The app config that turns sign-in with Convay on. Chat web's own config key, which the shared Playwright config
 * type does not list.
 */
export const convaySignIn = { convay_sign_in: { assertion_url: CONVAY_PAGE } } as Record<string, unknown>;

/** What the stand-in for Convay's page saw and sent back. */
export interface ConvayVisit {
    challenge: string;
    state: string;
    redirectUri: string;
    assertion: string;
}

/**
 * Answers for Convay's assertion page as Convay would for `userId`: signs an assertion bound to the challenge and
 * sends the browser back to `redirect_uri` with it in the fragment.
 */
export async function standInForConvay(
    context: BrowserContext,
    homeserver: ConvaySynapseContainer,
    userId: () => string,
): Promise<ConvayVisit[]> {
    const visits: ConvayVisit[] = [];
    await context.route(`${CONVAY_PAGE}?*`, async (route) => {
        const asked = new URL(route.request().url()).searchParams;
        const visit = {
            challenge: asked.get("challenge")!,
            state: asked.get("state")!,
            redirectUri: asked.get("redirect_uri")!,
            assertion: homeserver.assertionSigner.sign(userId(), asked.get("challenge")!),
        };
        visits.push(visit);
        const back = new URLSearchParams({ convay_assertion: visit.assertion, convay_state: visit.state });
        await route.fulfill({ status: 302, headers: { location: `${visit.redirectUri}#${back}` } });
    });
    return visits;
}

/** Everything the page logs to the console, as one string. */
export function consoleOf(page: Page): () => string {
    const lines: string[] = [];
    page.on("console", (message) => lines.push(message.text()));
    return () => lines.join("\n");
}

/** The access tokens and full login responses the page receives from the homeserver, as it receives them. */
export function loginResponsesOf(page: Page): () => string[] {
    const bodies: string[] = [];
    page.on("response", async (response) => {
        const request = response.request();
        if (request.method() !== "POST" || !new URL(request.url()).pathname.endsWith("/login")) return;
        const body = await response.text().catch(() => "");
        bodies.push(body);
        const token = (JSON.parse(body || "{}") as { access_token?: string }).access_token;
        if (token) bodies.push(token);
    });
    return () => bodies;
}

/** Signs `userId` in through the homeserver's API with a fresh assertion, as another device would: gives its ID. */
export async function signInElsewhere(
    baseUrl: string,
    homeserver: ConvaySynapseContainer,
    userId: string,
): Promise<string> {
    const verifier = crypto.randomBytes(48).toString("base64url");
    const challenge = crypto.createHash("sha256").update(verifier).digest("base64url");
    const response = await fetch(`${baseUrl}/_matrix/client/v3/login`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
            type: "com.convay.login.assertion",
            identifier: { type: "m.id.user", user: userId },
            assertion: homeserver.assertionSigner.sign(userId, challenge),
            verifier,
        }),
    });
    expect(response.status).toBe(200);
    return ((await response.json()) as { device_id: string }).device_id;
}

/** What the page keeps in local and session storage, as one string. */
export async function webStorageOf(page: Page): Promise<string> {
    return page.evaluate(() => JSON.stringify({ ...localStorage }) + JSON.stringify({ ...sessionStorage }));
}
