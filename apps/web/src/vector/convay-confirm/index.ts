/*
Copyright 2026 Synesis IT PLC

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE files in the repository root for full details.
*/

/*
 * convay-confirm.html (S-09): the page a confirmation popup comes back to from Convay. It takes the assertion out of
 * the address and its history entry, hands it to the waiting prompt on this origin, and closes. It shows the assertion
 * nowhere and logs nothing.
 */

import { CONFIRM_CHANNEL, parseReturn } from "../../utils/tenancy/convayReturn";

const returned = parseReturn(window.location.hash);
window.history.replaceState(null, "", window.location.pathname);

const message = document.getElementById("message");
if (returned) {
    const channel = new BroadcastChannel(CONFIRM_CHANNEL);
    channel.postMessage(returned);
    channel.close();
    if (message) message.textContent = "Confirmed. You can close this window.";
    window.close();
} else if (message) {
    message.textContent = "Nothing to confirm here. You can close this window.";
}
