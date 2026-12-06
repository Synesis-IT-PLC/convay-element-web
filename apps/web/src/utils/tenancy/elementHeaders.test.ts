/*
Copyright 2026 Synesis IT PLC

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE files in the repository root for full details.
*/

import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

// S-19: the headers the Element host sends (apps/web/convay/caddy/element-headers.caddy).
const snippet = readFileSync(new URL("../../../convay/caddy/element-headers.caddy", import.meta.url), "utf8");

function appPagePolicy(): Map<string, string[]> {
    const policy = /^header @convay_app_page \{args\[1\]\} "(.*)"$/m.exec(snippet)?.[1] ?? "";
    return new Map(
        policy
            .split(";")
            .map((directive) => directive.trim().split(/\s+/))
            .filter(([name]) => name)
            .map(([name, ...sources]) => [name, sources]),
    );
}

describe("Element host headers", () => {
    it("sets the policy on the app's page only, in the mode the import names", () => {
        expect(snippet).toMatch(/^@convay_app_page path \/ \/index\.html$/m);
        expect(appPagePolicy().size).toBeGreaterThan(0);
        // A Content-Security-Policy for every page would take the place of the app page's policy when enforced.
        const everyPage = /^header \{\n([\s\S]*?)^\}/m.exec(snippet)?.[1] ?? "";
        expect(everyPage).not.toMatch(/Content-Security-Policy/);
    });

    it("lets the page load nothing from elsewhere but the homeserver", () => {
        const policy = appPagePolicy();
        expect(policy.get("default-src")).toEqual(["'none'"]);
        expect(policy.get("script-src")).toEqual(["'self'", "'wasm-unsafe-eval'"]);
        expect(policy.get("object-src")).toEqual(["'none'"]);
        expect(policy.get("base-uri")).toEqual(["'self'"]);
        expect(policy.get("form-action")).toEqual(["'self'"]);
        expect(policy.get("frame-ancestors")).toEqual(["'self'"]);
        for (const [name, sources] of policy) {
            // Only the homeserver, given as the import's first argument, is named, and Jitsi's server for the
            // sign-in check before a group call; no wildcard or plain scheme.
            for (const source of sources) {
                expect(`${name} ${source}`).toMatch(
                    / ('self'|'none'|'unsafe-inline'|'wasm-unsafe-eval'|blob:|data:|\{args\[0\]\}|https:\/\/meet\.element\.io)$/,
                );
            }
        }
        expect(policy.get("connect-src")).toEqual(["'self'", "blob:", "{args[0]}", "https://meet.element.io"]);
        for (const [name, sources] of policy) {
            if (name !== "connect-src") expect(sources).not.toContain("https://meet.element.io");
        }
    });

    it("sets transport security, referrer, framing and content type headers on every page", () => {
        expect(snippet).toMatch(/^\tStrict-Transport-Security "max-age=\{args\[2\]\}; includeSubDomains"$/m);
        expect(snippet).toMatch(/^\tReferrer-Policy no-referrer$/m);
        expect(snippet).toMatch(/^\tX-Frame-Options SAMEORIGIN$/m);
        expect(snippet).toMatch(/^@convay_other_pages not path \/ \/index\.html$/m);
        expect(snippet).toMatch(/^header @convay_other_pages Content-Security-Policy "frame-ancestors 'self'"$/m);
        expect(snippet).toMatch(/^\tX-Content-Type-Options nosniff$/m);
    });

    it("allows the camera, microphone and screen sharing only to the app and the call pages", () => {
        const value = /^\tPermissions-Policy `(.*)`$/m.exec(snippet)?.[1] ?? "";
        const features = new Map(value.split(/,\s*/).map((entry) => entry.split("=") as [string, string]));
        for (const feature of ["camera", "microphone", "display-capture"]) {
            expect(features.get(feature)).toBe('(self "https://meet.element.io")');
        }
        expect(features.get("geolocation")).toBe("(self)");
        for (const feature of ["payment", "usb", "serial", "hid", "bluetooth", "midi"]) {
            expect(features.get(feature)).toBe("()");
        }
    });
});
