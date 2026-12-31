/*
Copyright 2026 New Vector Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE files in the repository root for full details.
*/

/*
 * Helpers to hide most of a value before logging it. Console output is also included in bug reports, so it shouldn't
 * identify the user.
 */

const VISIBLE_LETTERS = 4;

/** Keeps the first few letters, or nothing if that would show the whole text. */
function maskText(text: string): string {
    return text.length <= VISIBLE_LETTERS ? "***" : `${text.slice(0, VISIBLE_LETTERS)}***`;
}

/** e.g. `crux.hare@example.com` -> `crux***@example.com` */
export function maskEmail(email: string | null | undefined): string {
    if (!email) return "(none)";
    const at = email.lastIndexOf("@");
    return at < 0 ? maskText(email) : `${maskText(email.slice(0, at))}${email.slice(at)}`;
}

/** e.g. `crux.hareatexample.com` -> `crux***`, or `@crux.hareatexample.com:server` -> `@crux***:server` */
export function maskUsername(username: string | null | undefined): string {
    if (!username) return "(none)";
    if (!username.startsWith("@")) return maskText(username);
    const [localpart, ...server] = username.slice(1).split(":");
    return ["@" + maskText(localpart), ...server].join(":");
}

// e.g. `https://login.example.com/authenticate` -> `https://logi***/***`
export function maskUrl(url: string | null | undefined): string {
    if (!url) return "(none)";
    try {
        const { protocol, host } = new URL(url);
        return `${protocol}//${maskText(host)}/***`;
    } catch {
        return "***";
    }
}
