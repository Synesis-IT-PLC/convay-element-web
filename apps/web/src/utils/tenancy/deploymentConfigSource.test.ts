/*
Copyright 2026 Synesis IT PLC

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE files in the repository root for full details.
*/

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { deploymentConfigSource } from "../../../convay/deploymentConfigSource";

// EW-11: which config a build carries.
describe("deploymentConfigSource", () => {
    let appDir: string;

    beforeEach(() => {
        appDir = fs.mkdtempSync(path.join(os.tmpdir(), "convay-config-"));
    });

    afterEach(() => {
        fs.rmSync(appDir, { recursive: true, force: true });
    });

    it.each([true, false])("carries the deployment's config when there is no local one (production %s)", (prod) => {
        expect(deploymentConfigSource(appDir, prod, {})).toBe("convay/config.json");
    });

    it("lets a development build use a local config", () => {
        fs.writeFileSync(path.join(appDir, "config.json"), "{}");
        expect(deploymentConfigSource(appDir, false, {})).toBe("config.json");
    });

    it("refuses a local config in a production build", () => {
        fs.writeFileSync(path.join(appDir, "config.json"), "{}");
        expect(() => deploymentConfigSource(appDir, true, {})).toThrow(/would replace the deployment's/);
        expect(() => deploymentConfigSource(appDir, true, { CONVAY_LOCAL_CONFIG: "yes" })).toThrow();
    });

    it("builds with a local config in production when asked to", () => {
        fs.writeFileSync(path.join(appDir, "config.json"), "{}");
        expect(deploymentConfigSource(appDir, true, { CONVAY_LOCAL_CONFIG: "1" })).toBe("config.json");
    });
});
