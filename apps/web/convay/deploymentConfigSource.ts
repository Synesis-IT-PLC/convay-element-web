/*
Copyright 2026 Synesis IT PLC

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE files in the repository root for full details.
*/

import fs from "node:fs";
import path from "node:path";

/** Set to "1" to let a production build carry a local config.json in place of the deployment's. */
export const LOCAL_CONFIG_ENV = "CONVAY_LOCAL_CONFIG";

/**
 * Which config the build copies to `config.json` (EW-11), relative to the app's folder.
 *
 * The build carries the deployment's one config, `convay/config.json`. A local `config.json`, kept out of version
 * control, takes its place for development. A production build refuses a local one unless {@link LOCAL_CONFIG_ENV}
 * is "1": a leftover file on a build machine would otherwise ship without the deployment's settings.
 *
 * @param appDir - The app's folder, `apps/web`.
 * @param production - Whether this is a production build.
 * @param env - The environment, for {@link LOCAL_CONFIG_ENV}.
 */
export function deploymentConfigSource(appDir: string, production: boolean, env: NodeJS.ProcessEnv): string {
    if (!fs.existsSync(path.join(appDir, "config.json"))) return "convay/config.json";
    if (production && env[LOCAL_CONFIG_ENV] !== "1") {
        throw new Error(
            `${path.join(appDir, "config.json")} would replace the deployment's convay/config.json in this production ` +
                `build. Remove it, or set ${LOCAL_CONFIG_ENV}=1 to build with it on purpose.`,
        );
    }
    return "config.json";
}
