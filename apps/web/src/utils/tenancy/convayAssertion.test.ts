/*
Copyright 2026 Synesis IT PLC

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE files in the repository root for full details.
*/

// @vitest-environment happy-dom

import { createHash } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import SdkConfig from "../../SdkConfig";
import {
    assertionPageUrl,
    challengeOf,
    completeSignIn,
    confirmWithConvay,
    ConvaySignInError,
    loginFields,
    PENDING_SIGN_IN_KEY,
    PopupBlockedError,
    preferConvayFlows,
    startSignIn,
    userIdOf,
} from "./convayAssertion";
import { CONFIRM_CHANNEL, collectReturned, takeFromAddress } from "./convayReturn";

const PAGE = "https://convay.example.com/chat/assertion";

/** An unsigned stand-in for an assertion naming `sub`: only the homeserver checks the signature. */
function assertionFor(sub: unknown): string {
    const part = (o: object): string => Buffer.from(JSON.stringify(o)).toString("base64url");
    return `${part({ alg: "EdDSA", kid: "k" })}.${part({ sub })}.c2ln`;
}

/** A Location stand-in that records where the app was sent. */
function fakeLocation(
    href = "https://chat.example.com/app/?x=1#/home",
): Location & { assign: ReturnType<typeof vi.fn> } {
    const url = new URL(href);
    return { origin: url.origin, pathname: url.pathname, assign: vi.fn() } as unknown as Location & {
        assign: ReturnType<typeof vi.fn>;
    };
}

/** As if Convay sent the browser back with `assertion` for `state`. */
function comeBack(assertion: string, state: string): void {
    window.history.replaceState(null, "", `/#convay_assertion=${assertion}&convay_state=${state}`);
    takeFromAddress();
}

beforeEach(() => {
    SdkConfig.add({ convay_sign_in: { assertion_url: PAGE } });
});

afterEach(() => {
    SdkConfig.reset();
    sessionStorage.clear();
    collectReturned();
    vi.restoreAllMocks();
    vi.useRealTimers();
});

describe("assertionPageUrl", () => {
    it.each([PAGE, "http://localhost:8090/assertion", "http://127.0.0.1/assertion"])("uses %s", (url) => {
        SdkConfig.add({ convay_sign_in: { assertion_url: url } });
        expect(assertionPageUrl()?.toString()).toBe(new URL(url).toString());
    });

    it.each(["http://convay.example.com/assertion", "javascript:alert(1)", "not a url", ""])("refuses %j", (url) => {
        SdkConfig.add({ convay_sign_in: { assertion_url: url } });
        expect(assertionPageUrl()).toBeNull();
    });

    it("is null when Convay is not set up", () => {
        SdkConfig.reset();
        expect(assertionPageUrl()).toBeNull();
    });
});

describe("challengeOf", () => {
    it("is base64url(SHA-256(verifier)), as the homeserver checks it", async () => {
        const verifier = "v".repeat(64);
        expect(await challengeOf(verifier)).toBe(createHash("sha256").update(verifier).digest("base64url"));
    });
});

describe("userIdOf", () => {
    it("reads the user the assertion names", () => {
        expect(userIdOf(assertionFor("@alice:example.org"))).toBe("@alice:example.org");
    });

    it.each([["a.b.c"], [assertionFor("alice")], [assertionFor(7)], ["only-one-part"]])("gives null for %j", (a) => {
        expect(userIdOf(a)).toBeNull();
    });
});

describe("signing in", () => {
    it("sends the browser to Convay with a challenge for a verifier it keeps in this tab", async () => {
        const location = fakeLocation();
        expect(await startSignIn(location)).toBe(true);

        const pending = JSON.parse(sessionStorage.getItem(PENDING_SIGN_IN_KEY)!);
        const sent = new URL(location.assign.mock.calls[0][0]);
        expect(sent.origin + sent.pathname).toBe(PAGE);
        expect(sent.searchParams.get("challenge")).toBe(await challengeOf(pending.verifier));
        expect(sent.searchParams.get("state")).toBe(pending.state);
        expect(sent.searchParams.get("redirect_uri")).toBe("https://chat.example.com/app/");
        // The verifier itself never leaves the tab.
        expect(sent.toString()).not.toContain(pending.verifier);
        expect(pending.verifier.length).toBeGreaterThanOrEqual(43);
        expect(pending.verifier.length).toBeLessThanOrEqual(128);
    });

    it("does nothing when Convay is not set up", async () => {
        SdkConfig.reset();
        const location = fakeLocation();
        expect(await startSignIn(location)).toBe(false);
        expect(location.assign).not.toHaveBeenCalled();
        expect(sessionStorage.getItem(PENDING_SIGN_IN_KEY)).toBeNull();
    });

    it("completes with the returned assertion and the kept verifier, once", async () => {
        await startSignIn(fakeLocation());
        const { state, verifier } = JSON.parse(sessionStorage.getItem(PENDING_SIGN_IN_KEY)!);
        const assertion = assertionFor("@alice:example.org");
        comeBack(assertion, state);

        const usable = completeSignIn();
        expect(usable).toEqual({ assertion, verifier, userId: "@alice:example.org" });
        expect(loginFields(usable!)).toEqual({
            identifier: { type: "m.id.user", user: "@alice:example.org" },
            assertion,
            verifier,
        });
        expect(sessionStorage.getItem(PENDING_SIGN_IN_KEY)).toBeNull();
        expect(completeSignIn()).toBeNull();
    });

    it("gives null when nothing came back, and keeps a sign-in still waiting", async () => {
        await startSignIn(fakeLocation());
        expect(completeSignIn()).toBeNull();
        expect(sessionStorage.getItem(PENDING_SIGN_IN_KEY)).not.toBeNull();
    });

    it("refuses a link not started in this tab", () => {
        comeBack(assertionFor("@alice:example.org"), "someone-elses");
        expect(() => completeSignIn()).toThrow(ConvaySignInError);
    });

    it("refuses a state that does not match, and uses the pending sign-in up", async () => {
        await startSignIn(fakeLocation());
        comeBack(assertionFor("@alice:example.org"), "wrong");
        expect(() => completeSignIn()).toThrow(ConvaySignInError);
        expect(sessionStorage.getItem(PENDING_SIGN_IN_KEY)).toBeNull();
    });

    it("refuses a sign-in that took over ten minutes", async () => {
        await startSignIn(fakeLocation());
        const { state, created } = JSON.parse(sessionStorage.getItem(PENDING_SIGN_IN_KEY)!);
        comeBack(assertionFor("@alice:example.org"), state);
        expect(() => completeSignIn(created + 10 * 60 * 1000 + 1)).toThrow("took too long");
    });

    it("refuses something that is not an assertion", async () => {
        await startSignIn(fakeLocation());
        const { state } = JSON.parse(sessionStorage.getItem(PENDING_SIGN_IN_KEY)!);
        comeBack("not-an-assertion", state);
        expect(() => completeSignIn()).toThrow(ConvaySignInError);
    });

    it("refuses a pending entry it cannot read", () => {
        sessionStorage.setItem(PENDING_SIGN_IN_KEY, "{");
        comeBack(assertionFor("@alice:example.org"), "s");
        expect(() => completeSignIn()).toThrow(ConvaySignInError);
    });
});

describe("confirmWithConvay", () => {
    /** A popup stand-in: where it was sent, and whether it was closed. */
    function fakePopup(): { location: { replace: ReturnType<typeof vi.fn> }; close: ReturnType<typeof vi.fn> } {
        return { location: { replace: vi.fn() }, close: vi.fn() };
    }

    /** The request the popup was sent to, once its challenge is ready. */
    async function sentTo(popup: ReturnType<typeof fakePopup>): Promise<URL> {
        await vi.waitFor(() => expect(popup.location.replace).toHaveBeenCalled());
        return new URL(popup.location.replace.mock.calls[0][0]);
    }

    function answer(state: string, assertion: string): void {
        const channel = new BroadcastChannel(CONFIRM_CHANNEL);
        channel.postMessage({ state, assertion });
        channel.close();
    }

    it("opens Convay in a popup that comes back to convay-confirm.html, and takes the assertion it hands over", async () => {
        const popup = fakePopup();
        const open = vi.spyOn(window, "open").mockReturnValue(popup as unknown as Window);
        const confirmation = confirmWithConvay("@alice:example.org", fakeLocation());

        const sent = await sentTo(popup);
        expect(open).toHaveBeenCalledWith("", "convay-confirm", expect.stringContaining("popup"));
        expect(sent.origin + sent.pathname).toBe(PAGE);
        expect(sent.searchParams.get("redirect_uri")).toBe("https://chat.example.com/app/convay-confirm.html");

        const assertion = assertionFor("@alice:example.org");
        answer("another-prompt", assertionFor("@mallory:example.org")); // not ours: ignored
        answer(sent.searchParams.get("state")!, assertion);

        const usable = await confirmation.result;
        expect(usable.assertion).toBe(assertion);
        expect(usable.userId).toBe("@alice:example.org");
        expect(await challengeOf(usable.verifier)).toBe(sent.searchParams.get("challenge"));
        // The verifier stays in memory.
        expect(sessionStorage.length).toBe(0);
    });

    it("refuses an assertion for someone else", async () => {
        const popup = fakePopup();
        vi.spyOn(window, "open").mockReturnValue(popup as unknown as Window);
        const confirmation = confirmWithConvay("@alice:example.org", fakeLocation());
        const sent = await sentTo(popup);
        answer(sent.searchParams.get("state")!, assertionFor("@bob:example.org"));
        await expect(confirmation.result).rejects.toThrow("someone else");
    });

    it("says so when the browser blocks the popup", async () => {
        vi.spyOn(window, "open").mockReturnValue(null);
        await expect(confirmWithConvay("@alice:example.org", fakeLocation()).result).rejects.toBeInstanceOf(
            PopupBlockedError,
        );
    });

    it("fails when Convay is not set up, without opening anything", async () => {
        SdkConfig.reset();
        const open = vi.spyOn(window, "open");
        await expect(confirmWithConvay("@alice:example.org", fakeLocation()).result).rejects.toThrow("not set up");
        expect(open).not.toHaveBeenCalled();
    });

    it("stops waiting and closes the popup when cancelled", async () => {
        const popup = fakePopup();
        vi.spyOn(window, "open").mockReturnValue(popup as unknown as Window);
        const confirmation = confirmWithConvay("@alice:example.org", fakeLocation());
        confirmation.cancel();
        await expect(confirmation.result).rejects.toThrow("Cancelled");
        expect(popup.close).toHaveBeenCalled();
    });

    it("gives up after ten minutes", async () => {
        vi.useFakeTimers();
        vi.spyOn(window, "open").mockReturnValue(fakePopup() as unknown as Window);
        const confirmation = confirmWithConvay("@alice:example.org", fakeLocation());
        const outcome = confirmation.result.catch((e: Error) => e);
        vi.advanceTimersByTime(10 * 60 * 1000);
        expect(await outcome).toBeInstanceOf(ConvaySignInError);
        expect(((await outcome) as Error).message).toContain("took too long");
    });
});

describe("preferConvayFlows", () => {
    const data = {
        session: "s",
        flows: [{ stages: ["m.login.password"] }, { stages: ["com.convay.login.assertion"] }],
    };

    it("puts the flows through Convay first, when Convay is set up", () => {
        expect(preferConvayFlows(data)!.flows.map((f) => f.stages[0])).toEqual([
            "com.convay.login.assertion",
            "m.login.password",
        ]);
        expect(data.flows[0].stages[0]).toBe("m.login.password"); // a copy
    });

    it("leaves them alone when it is not", () => {
        SdkConfig.reset();
        expect(preferConvayFlows(data)).toBe(data);
    });

    it("passes nothing through", () => {
        expect(preferConvayFlows(undefined)).toBeUndefined();
    });
});
