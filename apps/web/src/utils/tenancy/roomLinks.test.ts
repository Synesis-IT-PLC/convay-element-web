/*
Copyright 2026 Synesis IT PLC

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE files in the repository root for full details.
*/

import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { HTTPError, MatrixError, Method, type MatrixClient } from "matrix-js-sdk/src/matrix";

import { NO_CHECK_MS, roomUnavailableText } from "./roomLinks";
import { TENANCY_API_PREFIX } from "./peopleSearch";

const ROOM = "!room/with:example.org";

function makeClient(): MatrixClient & { http: { authedRequest: ReturnType<typeof vi.fn> } } {
    return { http: { authedRequest: vi.fn() } } as unknown as MatrixClient & {
        http: { authedRequest: ReturnType<typeof vi.fn> };
    };
}

describe("roomUnavailableText", () => {
    let client: ReturnType<typeof makeClient>;

    beforeEach(() => {
        client = makeClient();
    });

    afterEach(() => {
        vi.useRealTimers();
    });

    it("asks the tenancy module about the room, by its encoded ID", async () => {
        client.http.authedRequest.mockResolvedValue({ room_id: ROOM, joinable: true });

        expect(await roomUnavailableText(client, ROOM)).toBeUndefined();
        expect(client.http.authedRequest).toHaveBeenCalledWith(
            Method.Get,
            "/rooms/!room%2Fwith%3Aexample.org/joinable",
            undefined,
            undefined,
            { prefix: TENANCY_API_PREFIX },
        );
    });

    it.each([
        ["CONVAY_NOT_IN_ORGANIZATION", "This room is not in your organization, or it does not exist"],
        [
            "CONVAY_NO_ORGANIZATION",
            "You are not a member of an organization yet. Ask your organization's admin to add you",
        ],
        ["CONVAY_UNAVAILABLE", "Your organization could not be checked. Please try again later"],
    ])("gives the refused join's message for %s", async (code, text) => {
        client.http.authedRequest.mockResolvedValue({ "room_id": ROOM, "joinable": false, "com.convay.error": code });

        expect(await roomUnavailableText(client, ROOM)).toBe(text);
    });

    it("offers to join as usual when the code is not one it knows", async () => {
        client.http.authedRequest.mockResolvedValue({ "room_id": ROOM, "joinable": false, "com.convay.error": "NEW" });

        expect(await roomUnavailableText(client, ROOM)).toBeUndefined();
    });

    it("offers to join as usual when the check fails, and asks again next time", async () => {
        client.http.authedRequest.mockRejectedValueOnce(new HTTPError("Internal error", 500));

        expect(await roomUnavailableText(client, ROOM)).toBeUndefined();
        client.http.authedRequest.mockResolvedValue({ room_id: ROOM, joinable: true });
        await roomUnavailableText(client, ROOM);
        expect(client.http.authedRequest).toHaveBeenCalledTimes(2);
    });

    it.each([
        ["404", new MatrixError({ errcode: "M_UNRECOGNIZED" }, 404)],
        ["405", new HTTPError("Method not allowed", 405)],
    ])("stops asking a server without the check (%s) for a while", async (_, error) => {
        vi.useFakeTimers();
        client.http.authedRequest.mockRejectedValueOnce(error);

        expect(await roomUnavailableText(client, ROOM)).toBeUndefined();
        expect(await roomUnavailableText(client, ROOM)).toBeUndefined();
        expect(client.http.authedRequest).toHaveBeenCalledTimes(1);

        vi.advanceTimersByTime(NO_CHECK_MS);
        client.http.authedRequest.mockResolvedValue({
            "room_id": ROOM,
            "joinable": false,
            "com.convay.error": "CONVAY_NOT_IN_ORGANIZATION",
        });
        expect(await roomUnavailableText(client, ROOM)).toBe(
            "This room is not in your organization, or it does not exist",
        );
        expect(client.http.authedRequest).toHaveBeenCalledTimes(2);
    });
});
