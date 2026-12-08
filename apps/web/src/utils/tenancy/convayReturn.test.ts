/*
Copyright 2026 Synesis IT PLC

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE files in the repository root for full details.
*/

// @vitest-environment happy-dom

import { afterEach, describe, expect, it } from "vitest";

import { collectReturned, isSignInFromConvayUnderway, parseReturn, takeFromAddress } from "./convayReturn";

describe("parseReturn", () => {
    it("reads the assertion and state from a fragment, with or without its #", () => {
        const back = { assertion: "a.b.c", state: "s1" };
        expect(parseReturn("#convay_assertion=a.b.c&convay_state=s1")).toEqual(back);
        expect(parseReturn("convay_state=s1&convay_assertion=a.b.c")).toEqual(back);
    });

    it.each(["", "#/home", "#convay_assertion=a.b.c", "#convay_state=s1", "#convay_assertion=&convay_state=s1"])(
        "gives null for %j",
        (hash) => {
            expect(parseReturn(hash)).toBeNull();
        },
    );
});

describe("takeFromAddress", () => {
    afterEach(() => {
        collectReturned();
        window.history.replaceState(null, "", "/");
    });

    it("takes the assertion out of the address and its history entry, and hands it over once", () => {
        window.history.replaceState(null, "", "/app/?x=1#convay_assertion=a.b.c&convay_state=s1");
        const length = window.history.length;

        expect(takeFromAddress()).toBe(true);

        expect(window.location.href).not.toContain("convay_assertion");
        expect(window.location.pathname + window.location.search + window.location.hash).toBe("/app/?x=1");
        expect(window.history.length).toBe(length); // replaced, not pushed
        expect(collectReturned()).toEqual({ assertion: "a.b.c", state: "s1" });
        expect(collectReturned()).toBeNull();
    });

    it("says a sign-in is underway for the whole page load that brought an assertion back", () => {
        window.history.replaceState(null, "", "/#convay_assertion=a.b.c&convay_state=s1");
        takeFromAddress();
        expect(isSignInFromConvayUnderway()).toBe(true);
        collectReturned();
        expect(isSignInFromConvayUnderway()).toBe(true);

        window.history.replaceState(null, "", "/#/home");
        takeFromAddress();
        expect(isSignInFromConvayUnderway()).toBe(false);
        window.history.replaceState(null, "", "/#convay_assertion=a.b.c");
        takeFromAddress();
        expect(isSignInFromConvayUnderway()).toBe(false);
    });

    it("strips a half-formed return too, and hands nothing over", () => {
        window.history.replaceState(null, "", "/#convay_assertion=a.b.c");
        expect(takeFromAddress()).toBe(false);
        expect(window.location.hash).toBe("");
        expect(collectReturned()).toBeNull();
    });

    it("leaves any other address alone", () => {
        window.history.replaceState(null, "", "/#/room/!abc:example.org");
        expect(takeFromAddress()).toBe(false);
        expect(window.location.hash).toBe("#/room/!abc:example.org");
    });
});
