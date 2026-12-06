/*
Copyright 2026 Synesis IT PLC

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE files in the repository root for full details.
*/

import { describe, it, expect, vi, beforeEach } from "vitest";
import { HTTPError, MatrixError, Method, type MatrixClient } from "matrix-js-sdk/src/matrix";

import { FALLBACK_MS, MAX_TERM_LENGTH, searchPeople, TENANCY_API_PREFIX } from "./peopleSearch";

function makeClient(): MatrixClient & { http: { authedRequest: ReturnType<typeof vi.fn> } } {
    return {
        http: { authedRequest: vi.fn() },
        searchUserDirectory: vi.fn().mockResolvedValue({
            limited: false,
            results: [{ user_id: "@room-mate:example.org" }],
        }),
    } as unknown as MatrixClient & { http: { authedRequest: ReturnType<typeof vi.fn> } };
}

describe("searchPeople", () => {
    let client: ReturnType<typeof makeClient>;

    beforeEach(() => {
        client = makeClient();
    });

    it("asks the tenancy module's search", async () => {
        client.http.authedRequest.mockResolvedValue({
            limited: true,
            results: [
                { user_id: "@colleague:example.org", display_name: "Colleague", avatar_url: "mxc://example.org/a" },
                { user_id: "@no-profile:example.org", display_name: null, avatar_url: null },
            ],
        });

        const response = await searchPeople(client, { term: "col", limit: 20 });

        expect(client.http.authedRequest).toHaveBeenCalledWith(
            Method.Post,
            "/search",
            undefined,
            { search_term: "col", limit: 20 },
            { prefix: TENANCY_API_PREFIX },
        );
        expect(client.searchUserDirectory).not.toHaveBeenCalled();
        expect(response).toEqual({
            limited: true,
            results: [
                { user_id: "@colleague:example.org", display_name: "Colleague", avatar_url: "mxc://example.org/a" },
                { user_id: "@no-profile:example.org", display_name: undefined, avatar_url: undefined },
            ],
        });
    });

    it.each([
        [undefined, undefined],
        [0, 1],
        [7.5, 7],
        [200, 50],
    ])("sends limit %s as %s", async (limit, sent) => {
        client.http.authedRequest.mockResolvedValue({ limited: false, results: [] });

        await searchPeople(client, { term: "x", limit });

        const body = client.http.authedRequest.mock.calls[0][3];
        expect(body).toEqual(sent === undefined ? { search_term: "x" } : { search_term: "x", limit: sent });
    });

    it.each([404, 405])(
        "falls back to the user directory for five minutes when the search answers %s",
        async (status) => {
            client.http.authedRequest.mockRejectedValue(new MatrixError({ errcode: "M_UNRECOGNIZED" }, status));

            const first = await searchPeople(client, { term: "room", limit: 5 });
            const second = await searchPeople(client, { term: "mate" });

            expect(first.results).toEqual([{ user_id: "@room-mate:example.org" }]);
            expect(second.results).toEqual([{ user_id: "@room-mate:example.org" }]);
            expect(client.http.authedRequest).toHaveBeenCalledTimes(1);
            expect(client.searchUserDirectory).toHaveBeenNthCalledWith(1, { term: "room", limit: 5 });
            expect(client.searchUserDirectory).toHaveBeenNthCalledWith(2, { term: "mate" });
        },
    );

    it("asks the module again five minutes after it said it has no search", async () => {
        vi.useFakeTimers();
        try {
            client.http.authedRequest.mockRejectedValueOnce(new MatrixError({ errcode: "M_UNRECOGNIZED" }, 404));
            await searchPeople(client, { term: "room" });

            vi.advanceTimersByTime(FALLBACK_MS - 1);
            await searchPeople(client, { term: "room" });
            expect(client.http.authedRequest).toHaveBeenCalledTimes(1);

            vi.advanceTimersByTime(1);
            client.http.authedRequest.mockResolvedValue({ limited: false, results: [{ user_id: "@colleague:x" }] });
            const response = await searchPeople(client, { term: "col" });
            expect(client.http.authedRequest).toHaveBeenCalledTimes(2);
            expect(response.results).toEqual([
                { user_id: "@colleague:x", display_name: undefined, avatar_url: undefined },
            ]);
        } finally {
            vi.useRealTimers();
        }
    });

    it.each([
        ["six words", "Ann Bea Cid Dee Eve Fay", "Ann Bea Cid Dee Eve"],
        ["a control character", "ann\u0007bea", "ann bea"],
        ["extra spaces", "  ann   bea ", "ann bea"],
        ["a long word", "a".repeat(250), "a".repeat(MAX_TERM_LENGTH)],
        // The 200th character is an emoji, two UTF-16 units: it is kept whole, not cut in half.
        ["an emoji at the cut", "a".repeat(199) + "😀b", "a".repeat(199) + "😀"],
    ])("sends a term with %s as the module accepts it", async (_, term, sent) => {
        client.http.authedRequest.mockResolvedValue({ limited: false, results: [] });

        await searchPeople(client, { term });

        expect(client.http.authedRequest.mock.calls[0][3]).toEqual({ search_term: sent });
    });

    it("searches the user directory for a term with nothing to search for", async () => {
        await searchPeople(client, { term: "\u0000" });

        expect(client.http.authedRequest).not.toHaveBeenCalled();
        expect(client.searchUserDirectory).toHaveBeenCalledWith({ term: "\u0000" });
    });

    it("falls back when a proxy answers 404 without a Matrix error body", async () => {
        client.http.authedRequest.mockRejectedValue(new HTTPError("Not Found", 404));

        await searchPeople(client, { term: "room" });

        expect(client.searchUserDirectory).toHaveBeenCalledWith({ term: "room" });
    });

    it.each([
        ["a rate limit", new MatrixError({ errcode: "M_LIMIT_EXCEEDED", retry_after_ms: 200 }, 429)],
        ["a bad term", new MatrixError({ errcode: "M_INVALID_PARAM" }, 400)],
        ["a server error", new MatrixError({ errcode: "M_UNKNOWN" }, 500)],
        ["a network failure", new TypeError("Failed to fetch")],
    ])("passes on %s without searching the user directory", async (_, error) => {
        client.http.authedRequest.mockRejectedValue(error);

        await expect(searchPeople(client, { term: "x" })).rejects.toBe(error);
        await expect(searchPeople(client, { term: "x" })).rejects.toBe(error);

        expect(client.searchUserDirectory).not.toHaveBeenCalled();
    });
});
