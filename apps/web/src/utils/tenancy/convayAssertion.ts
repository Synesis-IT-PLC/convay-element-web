/*
Copyright 2026 Synesis IT PLC

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE files in the repository root for full details.
*/

/*
 * Signing in and confirming with a Convay sign-in assertion (S-04, S-09; the server side is P-11).
 *
 * Chat web asks Convay for an assertion by sending the browser to Convay's assertion page:
 *
 *     {assertion_url}?challenge=...&state=...&redirect_uri=...
 *
 * `challenge` is base64url(SHA-256(verifier)) of a random verifier that never leaves this browser tab. Convay, which
 * knows who is signed in to it, signs an assertion for that person bound to the challenge, and sends the browser
 * back to `redirect_uri` (on Chat web's own origin) with it in the fragment, so no server logs it:
 *
 *     {redirect_uri}#convay_assertion=...&convay_state=...
 *
 * Chat web then presents the assertion with the verifier to the homeserver. An assertion copied from an address bar
 * or a log is useless without the verifier, and the homeserver accepts each assertion once.
 *
 * Sign-in goes round in the tab itself and comes back to the app. A confirmation prompt opens Convay in a popup,
 * which comes back to `convay-confirm.html`; that page hands the assertion to the prompt over a BroadcastChannel,
 * which, unlike `window.opener`, still works when Convay's pages cut the popup off from its opener.
 *
 * Nothing here writes an assertion, a verifier or a token to the console or to storage. The sign-in verifier is
 * kept in this tab's session storage across the round trip, and removed when the assertion comes back.
 */

import { logger } from "matrix-js-sdk/src/logger";

import SdkConfig from "../../SdkConfig";
import { CONFIRM_CHANNEL, collectReturned, type ReturnedAssertion } from "./convayReturn";

/** The homeserver's login type for Convay sign-in assertions (P-11). */
export const CONVAY_LOGIN_TYPE = "com.convay.login.assertion";

/** Where a sign-in waiting for Convay keeps its state and verifier: this tab only. */
export const PENDING_SIGN_IN_KEY = "mx_convay_sign_in";

/** The page a confirmation popup comes back to. */
export const CONFIRM_PAGE = "convay-confirm.html";

/** How long a sign-in may wait for Convay before it is started again. */
const PENDING_MAX_AGE_MS = 10 * 60 * 1000;

/** How long a confirmation prompt waits for the popup. */
const CONFIRM_TIMEOUT_MS = 10 * 60 * 1000;

/** What a sign-in keeps while the browser is at Convay. */
interface PendingSignIn {
    state: string;
    verifier: string;
    created: number;
}

/** An assertion ready to present, with its verifier and the user it names. */
export interface UsableAssertion {
    assertion: string;
    verifier: string;
    userId: string;
}

/** Why a returned assertion cannot be used; the message is safe to show and to log. */
export class ConvaySignInError extends Error {}

/** A confirmation popup that could not be opened. */
export class PopupBlockedError extends ConvaySignInError {}

/**
 * Convay's assertion page, from the deployment config (`convay_sign_in.assertion_url`), or null when sign-in with
 * Convay is not set up. Only an https address is used, or http on localhost for development.
 */
export function assertionPageUrl(): URL | null {
    const configured = SdkConfig.get("convay_sign_in")?.assertion_url;
    if (!configured) return null;
    try {
        const url = new URL(configured);
        const local = url.hostname === "localhost" || url.hostname === "127.0.0.1";
        if (url.protocol === "https:" || (url.protocol === "http:" && local)) return url;
    } catch {
        // fall through
    }
    logger.warn("Ignoring convay_sign_in.assertion_url: not an https address");
    return null;
}

/** A random value of `bytes` bytes, base64url without padding. */
function randomValue(bytes: number): string {
    return base64url(crypto.getRandomValues(new Uint8Array(bytes)));
}

function base64url(data: Uint8Array): string {
    let binary = "";
    for (const byte of data) binary += String.fromCharCode(byte);
    return btoa(binary).replaceAll("+", "-").replaceAll("/", "_").replace(/[=]+$/, "");
}

/** The challenge for a verifier: base64url(SHA-256(verifier)), as the homeserver checks it. */
export async function challengeOf(verifier: string): Promise<string> {
    const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier));
    return base64url(new Uint8Array(digest));
}

/** The address of Convay's assertion page for one request. */
async function requestUrl(page: URL, state: string, verifier: string, redirectUri: string): Promise<string> {
    const url = new URL(page);
    url.searchParams.set("challenge", await challengeOf(verifier));
    url.searchParams.set("state", state);
    url.searchParams.set("redirect_uri", redirectUri);
    return url.toString();
}

/** The app's own address without query or fragment: where a sign-in comes back to. */
function appAddress(location: Location): string {
    return location.origin + location.pathname;
}

/**
 * Starts signing in with Convay: keeps a new verifier for this tab and sends the browser to Convay's assertion page.
 * Does nothing when sign-in with Convay is not set up.
 *
 * @returns Whether the browser is on its way to Convay.
 */
export async function startSignIn(location: Location = window.location): Promise<boolean> {
    const page = assertionPageUrl();
    if (!page) return false;
    const pending: PendingSignIn = { state: randomValue(16), verifier: randomValue(48), created: Date.now() };
    sessionStorage.setItem(PENDING_SIGN_IN_KEY, JSON.stringify(pending));
    location.assign(await requestUrl(page, pending.state, pending.verifier, appAddress(location)));
    return true;
}

/** The user ID an assertion names (its `sub`), without checking it: the homeserver does that. */
export function userIdOf(assertion: string): string | null {
    try {
        const payload = assertion.split(".")[1];
        const json = atob(payload.replaceAll("-", "+").replaceAll("_", "/"));
        const sub = JSON.parse(json).sub;
        return typeof sub === "string" && sub.startsWith("@") ? sub : null;
    } catch {
        return null;
    }
}

/**
 * The sign-in to complete with the assertion taken from the address at load (convayReturn.ts), if any. The pending sign-in is used up
 * whatever the outcome, so a returned address works once, in the tab that went to Convay.
 *
 * @returns Null when nothing came back.
 * @throws ConvaySignInError when an assertion came back but cannot be used here.
 */
export function completeSignIn(now: number = Date.now()): UsableAssertion | null {
    const back = collectReturned();
    if (!back) return null;
    const raw = sessionStorage.getItem(PENDING_SIGN_IN_KEY);
    sessionStorage.removeItem(PENDING_SIGN_IN_KEY);
    let pending: PendingSignIn | null = null;
    try {
        pending = raw ? (JSON.parse(raw) as PendingSignIn) : null;
    } catch {
        pending = null;
    }
    if (!pending || pending.state !== back.state) {
        throw new ConvaySignInError("This sign-in link was not started in this tab, or was already used.");
    }
    if (now - pending.created > PENDING_MAX_AGE_MS) {
        throw new ConvaySignInError("This sign-in took too long.");
    }
    const userId = userIdOf(back.assertion);
    if (!userId) throw new ConvaySignInError("Convay sent back something that is not a sign-in assertion.");
    return { assertion: back.assertion, verifier: pending.verifier, userId };
}

/** The fields the homeserver's login type takes, for /login or a confirmation prompt. */
export function loginFields(usable: UsableAssertion): {
    identifier: { type: "m.id.user"; user: string };
    assertion: string;
    verifier: string;
} {
    return {
        identifier: { type: "m.id.user", user: usable.userId },
        assertion: usable.assertion,
        verifier: usable.verifier,
    };
}

/** A confirmation in progress: its popup, and a way to stop waiting. */
export interface Confirmation {
    /** Resolves with the assertion for the prompt, or rejects if the popup cannot be opened or is given up. */
    result: Promise<UsableAssertion>;
    /** Stops waiting, and closes the popup if it can. */
    cancel(): void;
}

/**
 * Asks Convay for a fresh assertion in a popup, for a confirmation prompt. Call it from a click, or the browser
 * blocks the popup. The verifier stays in memory.
 *
 * @param userId - Who must be confirming: an assertion for anyone else is refused here, as the homeserver would.
 */
export function confirmWithConvay(userId: string, location: Location = window.location): Confirmation {
    const page = assertionPageUrl();
    const state = randomValue(16);
    const verifier = randomValue(48);
    let stop: (error: Error) => void = () => {};
    let popup: Window | null = null;
    let channel: BroadcastChannel | null = null;
    let timer: ReturnType<typeof setTimeout> | undefined;

    const result = new Promise<UsableAssertion>((resolve, reject) => {
        const finish = (): void => {
            clearTimeout(timer);
            channel?.close();
            channel = null;
        };
        stop = (error) => {
            finish();
            reject(error);
        };
        if (!page) {
            stop(new ConvaySignInError("Confirming with Convay is not set up."));
            return;
        }
        channel = new BroadcastChannel(CONFIRM_CHANNEL);
        channel.onmessage = (event: MessageEvent<ReturnedAssertion>): void => {
            if (event.data?.state !== state) return; // another prompt's, or not ours
            finish();
            const named = userIdOf(event.data.assertion);
            if (named !== userId) {
                reject(new ConvaySignInError("Convay confirmed someone else. Sign in to Convay as yourself."));
                return;
            }
            resolve({ assertion: event.data.assertion, verifier, userId });
        };
        timer = setTimeout(
            () => stop(new ConvaySignInError("Confirming with Convay took too long.")),
            CONFIRM_TIMEOUT_MS,
        );
        // Open the popup now, in the click; give it its address when the challenge is ready.
        popup = window.open("", "convay-confirm", "popup,width=520,height=680");
        if (!popup) {
            stop(new PopupBlockedError("The browser blocked the Convay window. Allow pop-ups for this site."));
            return;
        }
        const redirectUri = location.origin + location.pathname.replace(/[^/]*$/, "") + CONFIRM_PAGE;
        requestUrl(page, state, verifier, redirectUri).then(
            (url) => popup?.location.replace(url),
            (e) => stop(e instanceof Error ? e : new ConvaySignInError(String(e))),
        );
    });

    return {
        result,
        cancel: () => {
            try {
                popup?.close();
            } catch {
                // a popup at another origin may refuse
            }
            stop(new ConvaySignInError("Cancelled."));
        },
    };
}

/**
 * A confirmation prompt's flows with those confirming through Convay first, when Convay is set up. Synapse offers a
 * password too to anyone who has one, in no set order, and the SDK takes the first of equally short flows: this makes
 * it Convay's.
 */
export function preferConvayFlows<T extends { flows?: { stages: string[] }[] }>(
    authData: T | undefined,
): T | undefined {
    if (!authData?.flows || !assertionPageUrl()) return authData;
    const viaConvay = (flow: { stages: string[] }): boolean => flow.stages.includes(CONVAY_LOGIN_TYPE);
    return {
        ...authData,
        flows: [...authData.flows.filter(viaConvay), ...authData.flows.filter((f) => !viaConvay(f))],
    };
}
