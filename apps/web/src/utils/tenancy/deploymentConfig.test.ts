/*
Copyright 2026 Synesis IT PLC

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE files in the repository root for full details.
*/

import { describe, expect, it } from "vitest";

import config from "../../../convay/config.json" with { type: "json" };

// EW-11: the one config the Convay deployment's build carries (apps/web/convay/config.json).
describe("Convay deployment config", () => {
    it("keeps off what tenancy does not allow", () => {
        expect(config.setting_defaults).toEqual(
            expect.objectContaining({
                "UIFeature.identityServer": false,
                "UIFeature.thirdPartyId": false,
                "UIFeature.registration": false,
                "promptBeforeInviteUnknownUsers": false,
                "UIFeature.allowCreatingPublicRooms": false,
                "UIFeature.allowCreatingPublicSpaces": false,
                "UIFeature.roomAddresses": false,
                "UIFeature.historyBeforeJoining": false,
                "UIFeature.roomDirectory": false,
            }),
        );
        expect(config.features).toEqual({ feature_share_history_on_invite: false, feature_ask_to_join: false });
        expect(config.disable_guests).toBe(true);
        expect(config.disable_custom_urls).toBe(true);
        expect(config.default_federate).toBe(false);
        expect(config.integrations_ui_url).toBeNull();
        expect(config.integrations_rest_url).toBeNull();
        expect(config.integrations_widgets_urls).toEqual([]);
        expect(config.show_labs_settings).toBe(false);
    });

    it("names one homeserver, over HTTPS, and lists only its rooms", () => {
        const homeserver = config.default_server_config["m.homeserver"];
        expect(homeserver.base_url).toMatch(/^https:\/\//);
        expect(config.room_directory.servers).toEqual([homeserver.server_name]);
    });

    it("shares links to this deployment, not to matrix.to", () => {
        // Links are the prefix followed by "/#/user/...", so it is an origin with no slash at the end.
        expect(config.permalink_prefix).toBe(new URL(config.permalink_prefix).origin);
        expect(config.permalink_prefix).toMatch(/^https:\/\//);
        expect(config.permalink_prefix).not.toContain("matrix.to");
    });

    it("holds nothing per organization and no secrets", () => {
        // Organization values (name, branding) arrive at runtime; the config is the same for every organization.
        const keys: string[] = [];
        const walk = (value: unknown, path: string): void => {
            if (value && typeof value === "object") {
                for (const [key, child] of Object.entries(value)) walk(child, path ? `${path}.${key}` : key);
            } else {
                keys.push(path);
            }
        };
        walk(config, "");
        expect(keys.filter((key) => /secret|password|token|api_key|organi[sz]ation|tenant/i.test(key))).toEqual([]);
    });
});
