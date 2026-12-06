/*
Copyright 2026 Synesis IT PLC

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE files in the repository root for full details.
*/

// @vitest-environment happy-dom

import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { HTTPError, type MatrixClient } from "matrix-js-sdk/src/matrix";

import { fetchOrganization, ORGANIZATION_STORAGE_KEY, storedOrganization } from "./organization";

const USER = "@amara:example.org";

const MEMBER_OF_ALPHA = {
    user_id: USER,
    memberships: [
        { tenant_id: "beta", name: "Beta Logistics", role: "guest", tenant_status: "active" },
        { tenant_id: "alpha", name: "Alpha Trading", role: "member", tenant_status: "active" },
    ],
};

function makeClient(): MatrixClient & { http: { authedRequest: ReturnType<typeof vi.fn> } } {
    return { getSafeUserId: () => USER, http: { authedRequest: vi.fn() } } as unknown as MatrixClient & {
        http: { authedRequest: ReturnType<typeof vi.fn> };
    };
}

describe("fetchOrganization", () => {
    let client: ReturnType<typeof makeClient>;

    beforeEach(() => {
        localStorage.clear();
        localStorage.setItem("mx_user_id", USER);
        client = makeClient();
    });

    afterEach(() => {
        vi.useRealTimers();
    });

    it("gives the organization the user is a member of, and keeps it for the next page load", async () => {
        client.http.authedRequest.mockResolvedValue(MEMBER_OF_ALPHA);

        expect(await fetchOrganization(client)).toEqual({ id: "alpha", name: "Alpha Trading" });
        expect(storedOrganization(USER)).toEqual({ id: "alpha", name: "Alpha Trading" });
        expect(storedOrganization("@someone-else:example.org")).toBeNull();
    });

    it("forgets the kept organization when the user is no longer a member", async () => {
        localStorage.setItem(ORGANIZATION_STORAGE_KEY, JSON.stringify({ userId: USER, id: "alpha", name: "Alpha" }));
        client.http.authedRequest.mockResolvedValue({ user_id: USER, memberships: [] });

        expect(await fetchOrganization(client)).toBeNull();
        expect(localStorage.getItem(ORGANIZATION_STORAGE_KEY)).toBeNull();
    });

    it("keeps nothing when the answer arrives after the user signed out", async () => {
        client.http.authedRequest.mockImplementation(async () => {
            // Signing out clears local storage while the request is on its way.
            localStorage.clear();
            return MEMBER_OF_ALPHA;
        });

        await fetchOrganization(client);
        expect(localStorage.getItem(ORGANIZATION_STORAGE_KEY)).toBeNull();
    });

    it("keeps nothing when someone else has signed in by the time the answer arrives", async () => {
        client.http.authedRequest.mockImplementation(async () => {
            localStorage.setItem("mx_user_id", "@bashir:example.org");
            return MEMBER_OF_ALPHA;
        });

        await fetchOrganization(client);
        expect(localStorage.getItem(ORGANIZATION_STORAGE_KEY)).toBeNull();
    });

    it("gives the kept organization when the server cannot answer", async () => {
        localStorage.setItem(ORGANIZATION_STORAGE_KEY, JSON.stringify({ userId: USER, id: "alpha", name: "Alpha" }));
        client.http.authedRequest.mockRejectedValue(new HTTPError("Internal error", 500));

        expect(await fetchOrganization(client)).toEqual({ id: "alpha", name: "Alpha" });
        // An error is not a server without the module: it is asked again at once.
        await fetchOrganization(client);
        expect(client.http.authedRequest).toHaveBeenCalledTimes(2);
    });

    it.each([404, 405])("asks a server without the module (%s) again only after 5 minutes", async (status) => {
        vi.useFakeTimers();
        client.http.authedRequest.mockRejectedValue(new HTTPError("Not found", status));

        expect(await fetchOrganization(client)).toBeNull();
        expect(await fetchOrganization(client)).toBeNull();
        expect(client.http.authedRequest).toHaveBeenCalledTimes(1);

        vi.advanceTimersByTime(5 * 60 * 1000);
        client.http.authedRequest.mockResolvedValue(MEMBER_OF_ALPHA);
        expect(await fetchOrganization(client)).toEqual({ id: "alpha", name: "Alpha Trading" });
        expect(client.http.authedRequest).toHaveBeenCalledTimes(2);
    });
});
