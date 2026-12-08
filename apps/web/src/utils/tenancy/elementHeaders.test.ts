/*
Copyright 2026 Synesis IT PLC

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE files in the repository root for full details.
*/

import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

// S-19: the headers the Element host sends (apps/web/convay/caddy/element-headers.caddy).
const snippet = readFileSync(new URL("../../../convay/caddy/element-headers.caddy", import.meta.url), "utf8");

/** The policy the snippet sets for the pages of a matcher, by directive. */
function policyOf(matcher: string): Map<string, string[]> {
    const policy = new RegExp(`^header @${matcher} \\{args\\[1\\]\\} "(.*)"$`, "m").exec(snippet)?.[1] ?? "";
    return new Map(
        policy
            .split(";")
            .map((directive) => directive.trim().split(/\s+/))
            .filter(([name]) => name)
            .map(([name, ...sources]) => [name, sources]),
    );
}

/** Fails if a policy names anything but the given sources. */
function expectOnlySources(policy: Map<string, string[]>, allowed: string[]): void {
    for (const [name, sources] of policy) {
        for (const source of sources) {
            expect(allowed.map((allowedSource) => `${name} ${allowedSource}`)).toContain(`${name} ${source}`);
        }
    }
}

const HOMESERVER = "{args[0]}";

describe("Element host headers", () => {
    it("gives every page exactly one policy, in the mode the import names", () => {
        expect(snippet).toMatch(/^@convay_app_page path \/ \/index\.html$/m);
        expect(snippet).toMatch(/^@convay_other_pages not path \/ \/index\.html$/m);
        for (const matcher of ["convay_app_page", "convay_other_pages"]) {
            expect([matcher, policyOf(matcher).get("default-src")]).toEqual([matcher, ["'none'"]]);
        }
        // Caddy keeps one header per name: a Content-Security-Policy for every page would take the place of these.
        const everyPage = /^header \{\n([\s\S]*?)^\}/m.exec(snippet)?.[1] ?? "";
        expect(everyPage).not.toMatch(/Content-Security-Policy/);
        expect(snippet.match(/^header @/gm)).toHaveLength(2);
    });

    it("lets the app's page load nothing from elsewhere but the homeserver", () => {
        const policy = policyOf("convay_app_page");
        expect(policy.get("script-src")).toEqual(["'self'", "'wasm-unsafe-eval'"]);
        expect(policy.get("object-src")).toEqual(["'none'"]);
        expect(policy.get("base-uri")).toEqual(["'self'"]);
        expect(policy.get("form-action")).toEqual(["'self'"]);
        expect(policy.get("frame-ancestors")).toEqual(["'self'"]);
        // Only the homeserver is named; no wildcard or plain scheme, and no call server but Element Call's (C-04).
        expectOnlySources(
            policy,
            ["'self'", "'none'", "'unsafe-inline'", "'wasm-unsafe-eval'", "blob:", "data:"].concat(HOMESERVER),
        );
        expect(policy.get("connect-src")).toEqual(["'self'", "blob:", HOMESERVER]);
    });

    it("keeps scripts and requests of every other page on the host and the homeserver", () => {
        const policy = policyOf("convay_other_pages");
        // Sandboxed frames (usercontent/) have an origin no 'self' matches, so the host is named too. The PDF viewer
        // starts pdf.js from a blob: script.
        expect(policy.get("script-src")).toEqual(["'self'", "https://{host}", "blob:", "'wasm-unsafe-eval'"]);
        expect(policy.get("connect-src")).toEqual(["'self'", "https://{host}", "blob:", HOMESERVER]);
        expect(policy.get("object-src")).toEqual(["'none'"]);
        expect(policy.get("base-uri")).toEqual(["'self'"]);
        expect(policy.get("frame-ancestors")).toEqual(["'self'"]);
        expectOnlySources(policy, [
            "'self'",
            "https://{host}",
            "'none'",
            "'unsafe-inline'",
            "'wasm-unsafe-eval'",
            "blob:",
            "data:",
            HOMESERVER,
        ]);
    });

    it("answers 404 for the rageshake decoder page and the Jitsi wrapper page, which the build leaves out", () => {
        expect(snippet).toMatch(/^@convay_retired path \/decoder-ring \/decoder-ring\/\* \/jitsi\.html$/m);
        expect(snippet).toMatch(/^respond @convay_retired 404$/m);
        const webpackConfig = readFileSync(new URL("../../../webpack.config.ts", import.meta.url), "utf8");
        expect(webpackConfig).not.toMatch(/from: "decoder-ring\/\*\*"/);
        // C-04: no Jitsi page, its script or Jitsi's server anywhere in the build or the headers.
        expect(webpackConfig).not.toMatch(/"jitsi": "\.\/src\/vector\/jitsi\/index\.ts"|filename: "jitsi\.html"/);
        expect(webpackConfig).not.toMatch(/res\/jitsi_external_api/);
        expect(snippet).not.toMatch(/meet\.element\.io/);
    });

    it("sets transport security, referrer, framing and content type headers on every page", () => {
        expect(snippet).toMatch(/^\tStrict-Transport-Security "max-age=\{args\[2\]\}; includeSubDomains"$/m);
        expect(snippet).toMatch(/^\tReferrer-Policy no-referrer$/m);
        expect(snippet).toMatch(/^\tX-Frame-Options SAMEORIGIN$/m);
        expect(snippet).toMatch(/^\tX-Content-Type-Options nosniff$/m);
        expect(snippet).toMatch(/^\tX-XSS-Protection 0$/m);
    });

    it("allows the camera, microphone and screen sharing only to the host's own pages", () => {
        const value = /^\tPermissions-Policy `(.*)`$/m.exec(snippet)?.[1] ?? "";
        const features = new Map(value.split(/,\s*/).map((entry) => entry.split("=") as [string, string]));
        for (const feature of ["camera", "microphone", "display-capture"]) {
            expect(features.get(feature)).toBe("(self)");
        }
        expect(features.get("geolocation")).toBe("(self)");
        for (const feature of ["payment", "usb", "serial", "hid", "bluetooth", "midi"]) {
            expect(features.get(feature)).toBe("()");
        }
    });
});
