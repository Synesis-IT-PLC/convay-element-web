/*
Copyright 2026 Synesis IT PLC

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE files in the repository root for full details.
*/

/*
 * What Convay's assertion page sends back (S-04, S-09), shared by the app and by `convay-confirm.html`, which loads
 * nothing else. See convayAssertion.ts for the exchange.
 */

/** The channel `convay-confirm.html` hands an assertion over on. */
export const CONFIRM_CHANNEL = "convay-confirm";

/** The fragment parameter that carries the assertion. */
export const ASSERTION_PARAM = "convay_assertion";

/** The fragment parameter that carries the state the assertion was asked with. */
export const STATE_PARAM = "convay_state";

/** An assertion Convay sent back, with the state it was asked with. */
export interface ReturnedAssertion {
    assertion: string;
    state: string;
}

/**
 * The assertion and state in a fragment.
 *
 * @param hash - The address's fragment, with or without its "#".
 * @returns Null when it carries none.
 */
export function parseReturn(hash: string): ReturnedAssertion | null {
    const params = new URLSearchParams(hash.replace(/^#/, ""));
    const assertion = params.get(ASSERTION_PARAM);
    const state = params.get(STATE_PARAM);
    return assertion && state ? { assertion, state } : null;
}

/** The assertion taken from the address at load, until the sign-in collects it. Never stored. */
let returned: ReturnedAssertion | null = null;

/** Whether this page load brought an assertion back; it stays set after the sign-in collects it. */
let returnedAtLoad = false;

/**
 * Takes an assertion Convay sent back out of the address, and out of its history entry, before anything else reads
 * it. Called first thing at app load; the sign-in collects it with {@link collectReturned}.
 *
 * @returns Whether the address carried one.
 */
export function takeFromAddress(location: Location = window.location, history: History = window.history): boolean {
    if (!location.hash.includes(ASSERTION_PARAM)) {
        returnedAtLoad = false;
        return false;
    }
    returned = parseReturn(location.hash);
    // Replace, not push: the entry that held the assertion is gone from history too.
    history.replaceState(history.state, "", location.pathname + location.search);
    returnedAtLoad = returned !== null;
    return returnedAtLoad;
}

/**
 * Whether this page load brought an assertion back from Convay. Only this page holds it, so until the sign-in has
 * stored its session a reload would lose both: the app must not reload itself, for an update for instance.
 */
export function isSignInFromConvayUnderway(): boolean {
    return returnedAtLoad;
}

/** The assertion taken at load, once: later calls give null. */
export function collectReturned(): ReturnedAssertion | null {
    const back = returned;
    returned = null;
    return back;
}
