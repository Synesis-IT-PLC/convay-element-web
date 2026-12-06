/*
Copyright 2026 Synesis IT PLC

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE files in the repository root for full details.
*/

import { HTTPError, MatrixError, Method, type MatrixClient } from "matrix-js-sdk/src/matrix";
import { logger } from "matrix-js-sdk/src/logger";

import { TENANCY_API_PREFIX } from "./peopleSearch";
import { CONVAY_ERROR_FIELD, tenancyRefusalText } from "./refusals";

/** How long to stop asking a server that has no room check, as for people search. */
export const NO_CHECK_MS = 5 * 60 * 1000;

const withoutRoomCheckSince = new WeakMap<MatrixClient, number>();

interface JoinableResponse {
    room_id: string;
    joinable: boolean;
    [CONVAY_ERROR_FIELD]?: string;
}

/**
 * Asks the Convay tenancy module whether the user may join a room they opened a
 * link to (EW-08), so the room can say it is not available instead of offering
 * to join. Gives the translated reason when the room may not be joined, the
 * same message a refused join would show.
 *
 * Undefined when the room may be joined, and whenever the answer is not known:
 * a server without the module, an error, or a refusal code this client does not
 * know. Element then offers to join as usual, and the server still decides.
 *
 * @param client - The signed-in client.
 * @param roomId - The room's ID; aliases are resolved before this is asked.
 */
export async function roomUnavailableText(client: MatrixClient, roomId: string): Promise<string | undefined> {
    const since = withoutRoomCheckSince.get(client);
    if (since !== undefined && Date.now() - since < NO_CHECK_MS) return undefined;
    let response: JoinableResponse;
    try {
        response = await client.http.authedRequest<JoinableResponse>(
            Method.Get,
            `/rooms/${encodeURIComponent(roomId)}/joinable`,
            undefined,
            undefined,
            { prefix: TENANCY_API_PREFIX },
        );
    } catch (e) {
        if (e instanceof HTTPError && (e.httpStatus === 404 || e.httpStatus === 405)) {
            logger.info("No tenancy room check on this server");
            withoutRoomCheckSince.set(client, Date.now());
        } else {
            logger.warn(`Could not check whether ${roomId} may be joined`, e);
        }
        return undefined;
    }
    withoutRoomCheckSince.delete(client);
    if (response.joinable !== false) return undefined;
    // The module gives the code a join would be refused with; show that join's message.
    const refusal = new MatrixError({ errcode: "M_FORBIDDEN", [CONVAY_ERROR_FIELD]: response[CONVAY_ERROR_FIELD] });
    return tenancyRefusalText(refusal, "room");
}
