/*
Copyright 2026 Synesis IT PLC

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE files in the repository root for full details.
*/

import { HTTPError, Method, type MatrixClient } from "matrix-js-sdk/src/matrix";
import { logger } from "matrix-js-sdk/src/logger";

/** Where the Convay tenancy module serves its user-facing endpoints. */
export const TENANCY_API_PREFIX = "/_synapse/client/convay/v1";

/** The largest page the tenancy module's search returns. */
export const MAX_SEARCH_LIMIT = 50;

/** A page of people search results, shaped like the user directory's. */
export type PeopleSearchResponse = Awaited<ReturnType<MatrixClient["searchUserDirectory"]>>;

/** The most words and characters the tenancy module's search accepts in a term. */
export const MAX_TERM_WORDS = 5;
export const MAX_TERM_LENGTH = 200;

/** How long the user directory is used after the server said it has no tenancy search. */
export const FALLBACK_MS = 5 * 60 * 1000;

/** When each client's server last said it has no tenancy search. */
const withoutTenancySearchSince = new WeakMap<MatrixClient, number>();

/**
 * The term as the tenancy module accepts it: no control characters, at most five words and 200 characters. The
 * module refuses anything else, so a longer term (a pasted full name, say) is searched by its first words.
 */
export function moduleSearchTerm(term: string): string {
    // Control characters and lone surrogates are refused by the module; treat them as spaces.
    const words = term
        .replace(/[\p{Cc}\p{Cs}]/gu, " ")
        .split(/\s+/)
        .filter(Boolean)
        .slice(0, MAX_TERM_WORDS);
    // Cut by characters, as the module counts them: a cut by UTF-16 units could split an emoji into a lone surrogate.
    return Array.from(words.join(" ")).slice(0, MAX_TERM_LENGTH).join("").trim();
}

/**
 * Search for people to invite or start a chat with (Convay tenancy, EW-04).
 *
 * On a server with the Convay tenancy module this asks the module's search,
 * which finds everyone in the searcher's own organization and nobody outside
 * it. The standard user directory is kept narrow there: it lists only people
 * the searcher already shares a room with.
 *
 * On a server without the module (the endpoint answers 404 or 405), it falls
 * back to the standard user directory, and tries the module again after five
 * minutes, in case the answer came from a restart.
 *
 * @param client - The signed-in client.
 * @param opts.term - What the person typed.
 * @param opts.limit - The most results wanted; clamped to 1 to 50 for the module.
 */
export async function searchPeople(
    client: MatrixClient,
    { term, limit }: { term: string; limit?: number },
): Promise<PeopleSearchResponse> {
    const since = withoutTenancySearchSince.get(client);
    const moduleTerm = moduleSearchTerm(term);
    // A term with nothing left to search for goes to the user directory, as it would without the module.
    if (moduleTerm && (since === undefined || Date.now() - since >= FALLBACK_MS)) {
        const body: { search_term: string; limit?: number } = { search_term: moduleTerm };
        if (limit !== undefined) body.limit = Math.min(Math.max(Math.floor(limit), 1), MAX_SEARCH_LIMIT);
        try {
            const response = await client.http.authedRequest<PeopleSearchResponse>(
                Method.Post,
                "/search",
                undefined,
                body,
                { prefix: TENANCY_API_PREFIX },
            );
            withoutTenancySearchSince.delete(client);
            return {
                limited: response.limited,
                // The module gives null for a missing name or picture; the directory leaves them out.
                results: response.results.map((r) => ({
                    user_id: r.user_id,
                    display_name: r.display_name ?? undefined,
                    avatar_url: r.avatar_url ?? undefined,
                })),
            };
        } catch (e) {
            if (!(e instanceof HTTPError) || (e.httpStatus !== 404 && e.httpStatus !== 405)) throw e;
            logger.warn("No tenancy people search on this server; using the user directory", e);
            withoutTenancySearchSince.set(client, Date.now());
        }
    }
    return client.searchUserDirectory(limit === undefined ? { term } : { term, limit });
}
