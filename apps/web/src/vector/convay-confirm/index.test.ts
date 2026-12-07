/*
Copyright 2026 Synesis IT PLC

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE files in the repository root for full details.
*/

// @vitest-environment happy-dom

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { CONFIRM_CHANNEL } from "../../utils/tenancy/convayReturn";

/** Loads convay-confirm.html's script at `address`; gives what it handed over on the channel. */
async function loadPage(address: string): Promise<unknown[]> {
    window.history.replaceState(null, "", address);
    const heard: unknown[] = [];
    const listener = new BroadcastChannel(CONFIRM_CHANNEL);
    listener.onmessage = (event) => heard.push(event.data);
    vi.resetModules();
    await import("./index");
    await vi.waitFor(() => expect(document.getElementById("message")!.textContent).not.toBe("Confirming…"));
    await new Promise((resolve) => setTimeout(resolve, 10)); // let the channel deliver
    listener.close();
    return heard;
}

describe("convay-confirm.html", () => {
    beforeEach(() => {
        document.body.innerHTML = '<p id="message">Confirming…</p>';
        vi.spyOn(window, "close").mockImplementation(() => {});
    });

    afterEach(() => {
        vi.restoreAllMocks();
        window.history.replaceState(null, "", "/");
    });

    it("hands the assertion to the waiting prompt, takes it out of the address, and closes", async () => {
        const heard = await loadPage("/convay-confirm.html#convay_assertion=a.b.c&convay_state=s1");

        expect(heard).toEqual([{ assertion: "a.b.c", state: "s1" }]);
        expect(window.location.href).not.toContain("convay_assertion");
        expect(window.close).toHaveBeenCalled();
        expect(document.getElementById("message")!.textContent).toBe("Confirmed. You can close this window.");
    });

    it("hands nothing over when the address carries no assertion", async () => {
        const heard = await loadPage("/convay-confirm.html");

        expect(heard).toEqual([]);
        expect(window.close).not.toHaveBeenCalled();
        expect(document.getElementById("message")!.textContent).toContain("Nothing to confirm");
    });
});
