/*
Copyright 2026 New Vector Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE files in the repository root for full details.
*/

import { logger } from "matrix-js-sdk/src/logger";
import { type EmptyObject } from "matrix-js-sdk/src/matrix";

import { AsyncStoreWithClient } from "./AsyncStoreWithClient";
import defaultDispatcher from "../dispatcher/dispatcher";
import { type ActionPayload } from "../dispatcher/payloads";
import SdkConfig from "../SdkConfig";
import { decodeJwtPayload, getStoredOrgBrandingJwt } from "../utils/applyOrgBranding";

export const SCHEDULED_MEETINGS_UPDATED_EVENT = "scheduled_meetings_updated";

type UserMeetingsResponse = {
    "user-meetings"?: string[];
};

/**
 * Fetches scheduled meeting Matrix room IDs from the configured API and
 * exposes them so the room list can hide them from the default sidebar and
 * show them under the Meetings filter.
 */
export class ScheduledMeetingStore extends AsyncStoreWithClient<EmptyObject> {
    private static readonly internalInstance = (() => {
        const instance = new ScheduledMeetingStore();
        instance.start();
        return instance;
    })();

    private meetingRoomIds = new Set<string>();

    private constructor() {
        super(defaultDispatcher);
    }

    public static get instance(): ScheduledMeetingStore {
        return ScheduledMeetingStore.internalInstance;
    }

    public getMeetingRoomIds(): ReadonlySet<string> {
        return this.meetingRoomIds;
    }

    public isMeetingRoom(roomId: string): boolean {
        return this.meetingRoomIds.has(roomId);
    }

    protected async onReady(): Promise<void> {
        await this.fetchMeetings();
    }

    protected async onNotReady(): Promise<void> {
        this.meetingRoomIds = new Set();
        this.emit(SCHEDULED_MEETINGS_UPDATED_EVENT);
    }

    protected async onAction(_payload: ActionPayload): Promise<void> {
        // No dispatcher-driven behaviour; fetch runs on client ready.
    }

    private async fetchMeetings(): Promise<void> {
        const endpoint = SdkConfig.get("scheduled_meeting_list");
        if (!endpoint) {
            return;
        }

        const jwt = getStoredOrgBrandingJwt();
        if (!jwt) {
            logger.warn("ScheduledMeetingStore: no org branding JWT; skipping meeting list fetch");
            return;
        }

        const payload = decodeJwtPayload(jwt);
        const userId = typeof payload?.sub === "string" ? payload.sub : undefined;
        if (!userId) {
            logger.warn("ScheduledMeetingStore: JWT has no sub; skipping meeting list fetch");
            return;
        }

        try {
            const url = new URL(endpoint);
            url.searchParams.set("userId", userId);

            const response = await fetch(url.toString(), {
                method: "GET",
                headers: {
                    Authorization: `Bearer ${jwt}`,
                },
            });

            if (!response.ok) {
                logger.warn(
                    `ScheduledMeetingStore: meeting list request failed (${response.status} ${response.statusText})`,
                );
                return;
            }

            const data = (await response.json()) as UserMeetingsResponse;
            const ids = Array.isArray(data["user-meetings"]) ? data["user-meetings"] : [];
            this.meetingRoomIds = new Set(ids.filter((id): id is string => typeof id === "string" && id.length > 0));
            this.emit(SCHEDULED_MEETINGS_UPDATED_EVENT);
            logger.info(`ScheduledMeetingStore: loaded ${this.meetingRoomIds.size} scheduled meeting room(s)`);
        } catch (error) {
            logger.error("ScheduledMeetingStore: failed to fetch scheduled meetings", error);
        }
    }
}

export default ScheduledMeetingStore;
