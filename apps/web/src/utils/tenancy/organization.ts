/*
Copyright 2026 Synesis IT PLC

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE files in the repository root for full details.
*/

import { HTTPError, Method, type MatrixClient } from "matrix-js-sdk/src/matrix";
import { logger } from "matrix-js-sdk/src/logger";

import { TENANCY_API_PREFIX } from "./peopleSearch";

/** Where the organization is kept between page loads. Removed at logout. */
export const ORGANIZATION_STORAGE_KEY = "mx_convay_organization";

/** How long to wait before asking a server without the module again. */
const NO_MODULE_MS = 5 * 60 * 1000;

/** When each client last found its server without the module. */
const withoutMembershipsSince = new WeakMap<MatrixClient, number>();

/** The organization a person belongs to, as the Convay tenancy module gives it (P-10). */
export interface Organization {
    /** The organization's ID in Convay. */
    id: string;
    /** Its name, or null until Convay gives it one. */
    name: string | null;
}

interface StoredOrganization extends Organization {
    userId: string;
}

interface MembershipsResponse {
    user_id: string;
    memberships: Array<{
        tenant_id: string;
        name: string | null;
        role: string;
        tenant_status: string;
    }>;
}

/**
 * The organization last read for this user, kept in local storage so the user menu can show it at once after a
 * page load. Null when none is kept, or when it was kept for another user.
 *
 * @param userId - The signed-in user.
 */
export function storedOrganization(userId: string): Organization | null {
    try {
        const stored = JSON.parse(
            window.localStorage.getItem(ORGANIZATION_STORAGE_KEY) ?? "null",
        ) as StoredOrganization | null;
        if (!stored || stored.userId !== userId || typeof stored.id !== "string") return null;
        return { id: stored.id, name: typeof stored.name === "string" ? stored.name : null };
    } catch {
        return null;
    }
}

/** Forgets the stored organization (EW-09), as at logout. */
export function clearStoredOrganization(): void {
    window.localStorage.removeItem(ORGANIZATION_STORAGE_KEY);
}

/**
 * Reads the user's organization from the Convay tenancy module (EW-09, P-10) and keeps it in local storage.
 *
 * In phase 1 a person is a full member of one organization: the first active membership as a member is theirs.
 * Guest memberships, in other organizations, are left for the organization switcher of a later phase.
 *
 * Gives null, and forgets the stored one, when the person has no such membership. Gives the stored one when the
 * answer is not known: a server without the module or an error. A server without the module is asked again only
 * after 5 minutes. Nothing is stored when the user has signed out by the time the answer arrives.
 *
 * @param client - The signed-in client.
 */
export async function fetchOrganization(client: MatrixClient): Promise<Organization | null> {
    const userId = client.getSafeUserId();
    const since = withoutMembershipsSince.get(client);
    if (since !== undefined && Date.now() - since < NO_MODULE_MS) return storedOrganization(userId);
    let response: MembershipsResponse;
    try {
        response = await client.http.authedRequest<MembershipsResponse>(
            Method.Get,
            "/memberships",
            undefined,
            undefined,
            { prefix: TENANCY_API_PREFIX },
        );
    } catch (e) {
        if (e instanceof HTTPError && (e.httpStatus === 404 || e.httpStatus === 405)) {
            withoutMembershipsSince.set(client, Date.now());
        } else {
            logger.warn("Could not read the user's organization", e);
        }
        return storedOrganization(userId);
    }
    withoutMembershipsSince.delete(client);
    // The answer may arrive after the user signed out, or after someone else signed in: then nothing is kept.
    const current = window.localStorage.getItem("mx_user_id") === userId;
    const own = response.memberships.find((m) => m.role === "member" && m.tenant_status === "active");
    if (!own) {
        if (current) clearStoredOrganization();
        return null;
    }
    const organization: Organization = { id: own.tenant_id, name: own.name };
    const stored: StoredOrganization = { ...organization, userId };
    if (current) window.localStorage.setItem(ORGANIZATION_STORAGE_KEY, JSON.stringify(stored));
    return organization;
}
