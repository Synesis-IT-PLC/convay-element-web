/*
Copyright 2026 Synesis IT PLC

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE files in the repository root for full details.
*/

import { GenericContainer } from "testcontainers";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import * as YAML from "yaml";

import { SynapseContainer } from "./synapse";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

/** The Synapse release the tenancy module and its patches are written for. */
const SYNAPSE_IMAGE = "ghcr.io/element-hq/synapse:v1.166.0";
const IMAGE_NAME = "convay-synapse-tenancy-test";

/** The admin API's secret files, as the module's config names them. */
const SECRET_NAMES = ["provisioning_token", "policy_token", "operator_token", "ingress_secret"] as const;
type SecretName = (typeof SECRET_NAMES)[number];
const SECRETS_DIR = "/data/convay-secrets";

/** Where the container keeps the public key Convay's sign-in assertions are checked with (P-11). */
const ASSERTION_KEY_FILE = "/data/convay-assertion-key.pem";

/** Who the test's sign-in assertions say they are from and for, as the module's `assertion_login` names them. */
const ASSERTION_ISSUER = "convay-e2e";
const ASSERTION_AUDIENCE = "chat-web-e2e";

/**
 * Signs Convay sign-in assertions (P-11) the way Convay does, with a key the container's module trusts: an
 * Ed25519 JWT naming the person and bound to the browser's challenge.
 */
export class ConvayAssertionSigner {
    public static readonly KEY_ID = "e2e";

    public constructor(private readonly privateKey: crypto.KeyObject) {}

    /**
     * An assertion for one sign-in or confirmation.
     *
     * @param userId - The person, as their Matrix user ID.
     * @param challenge - The challenge Chat web sent: base64url(SHA-256(verifier)).
     */
    public sign(userId: string, challenge: string): string {
        const now = Math.floor(Date.now() / 1000);
        const part = (o: object): string => Buffer.from(JSON.stringify(o)).toString("base64url");
        const input = [
            part({ alg: "EdDSA", typ: "JWT", kid: ConvayAssertionSigner.KEY_ID }),
            part({
                iss: ASSERTION_ISSUER,
                aud: ASSERTION_AUDIENCE,
                sub: userId,
                iat: now,
                exp: now + 60,
                jti: crypto.randomBytes(18).toString("base64url"),
                challenge,
            }),
        ].join(".");
        return `${input}.${crypto.sign(null, Buffer.from(input), this.privateKey).toString("base64url")}`;
    }
}

/**
 * The checkout of the Convay tenancy module (convay-chat-tenancy) the tests run against: `CONVAY_TENANCY_DIR`, or
 * the folder beside this repository. Null when there is none, and the tenancy tests are skipped, with a warning.
 * A `CONVAY_TENANCY_DIR` that is not a checkout is an error, so a run meant to test tenancy cannot pass without it.
 */
export function tenancyModuleDir(): string | null {
    const isCheckout = (dir: string): boolean => fs.existsSync(path.join(dir, "src", "convay_tenancy"));
    const configured = process.env.CONVAY_TENANCY_DIR;
    if (configured) {
        if (!isCheckout(configured))
            throw new Error(`CONVAY_TENANCY_DIR=${configured} is not a convay-chat-tenancy checkout`);
        return configured;
    }
    const beside = path.resolve(__dirname, "../../../../../convay-chat-tenancy");
    if (isCheckout(beside)) return beside;
    console.warn(
        `No convay-chat-tenancy checkout at ${beside}: the tenancy tests are skipped. Set CONVAY_TENANCY_DIR.`,
    );
    return null;
}

/**
 * Builds a Synapse 1.166.0 image with the module from `moduleDir` installed and its Synapse patches applied, the
 * way the servers run it. The module is copied from the working tree, so uncommitted changes are tested too.
 */
async function buildImage(moduleDir: string): Promise<string> {
    const context = fs.mkdtempSync(path.join(os.tmpdir(), "convay-synapse-"));
    try {
        for (const entry of ["src", "patches", "pyproject.toml", "README.md"]) {
            fs.cpSync(path.join(moduleDir, entry), path.join(context, "module", entry), {
                recursive: true,
                filter: (source) => !source.includes("__pycache__"),
            });
        }
        fs.writeFileSync(
            path.join(context, "Dockerfile"),
            [
                `FROM ${SYNAPSE_IMAGE}`,
                // apply.sh needs patch(1), which the Synapse image leaves out.
                "RUN apt-get update && apt-get install -y --no-install-recommends patch && rm -rf /var/lib/apt/lists/*",
                "COPY module /convay-tenancy",
                "RUN pip install --no-cache-dir --no-deps /convay-tenancy && /convay-tenancy/patches/apply.sh /usr/local",
                "",
            ].join("\n"),
        );
        const tag = `${IMAGE_NAME}:latest`;
        await GenericContainer.fromDockerfile(context).build(tag, { deleteOnExit: false });
        return tag;
    } finally {
        fs.rmSync(context, { recursive: true, force: true });
    }
}

/**
 * A Synapse 1.166.0 testcontainer running the Convay tenancy module in enforce mode, with the server settings of
 * the module's `config/tenancy.yaml` and its admin API turned on. Build it with {@link ConvaySynapseContainer.create}.
 */
export class ConvaySynapseContainer extends SynapseContainer {
    /** The admin API's secrets, for {@link TenancyAdmin}. */
    public readonly secrets: Record<SecretName, string>;
    /** Signs sign-in assertions the module accepts (P-11). */
    public readonly assertionSigner: ConvayAssertionSigner;

    private constructor(image: string, moduleDir: string) {
        super(image);
        this.secrets = Object.fromEntries(
            SECRET_NAMES.map((name) => [name, crypto.randomBytes(32).toString("base64url")]),
        ) as Record<SecretName, string>;
        const keys = crypto.generateKeyPairSync("ed25519");
        this.assertionSigner = new ConvayAssertionSigner(keys.privateKey);

        // The module refuses secret files that others can read. Synapse runs as root here, so the files stay
        // root-owned and private.
        this.withEnvironment({ UID: "0", GID: "0" }).withCopyContentToContainer(
            SECRET_NAMES.map((name) => ({
                target: `${SECRETS_DIR}/${name}`,
                content: this.secrets[name],
                mode: 0o600,
            })),
        );
        this.withCopyContentToContainer([
            {
                target: ASSERTION_KEY_FILE,
                content: keys.publicKey.export({ type: "spki", format: "pem" }).toString(),
                mode: 0o644,
            },
        ]);

        // tenancy.yaml is loaded as a second config file on the servers; Synapse merges top-level keys, so
        // merging them here gives the same result.
        const settings = YAML.parse(fs.readFileSync(path.join(moduleDir, "config", "tenancy.yaml"), "utf8"));
        this.withConfig(settings);
        // No federation (CFG-01): on the servers this is in homeserver.yaml, and the module's self-check needs it.
        this.withConfigField("federation_domain_whitelist", []);
        this.withConfigField("modules", [
            {
                module: "convay_tenancy.module.ConvayTenancy",
                config: {
                    // Every organization is walled off, whatever mode the registry holds for it.
                    enforcement_floor: "enforce",
                    admin_api: {
                        ...Object.fromEntries(SECRET_NAMES.map((name) => [`${name}_file`, `${SECRETS_DIR}/${name}`])),
                        // The tests call the admin API from the host, which Synapse sees as a Docker network
                        // address; the module's default is this machine only (S-15).
                        allowed_addresses: ["127.0.0.1/32", "::1/128", "172.16.0.0/12", "192.168.0.0/16"],
                    },
                    // Signing in and confirming with a Convay assertion (P-11, S-04, S-09).
                    assertion_login: {
                        issuer: ASSERTION_ISSUER,
                        audience: ASSERTION_AUDIENCE,
                        keys: { [ConvayAssertionSigner.KEY_ID]: ASSERTION_KEY_FILE },
                    },
                },
            },
        ]);
    }

    /**
     * Builds the image and gives a container for it.
     *
     * @param moduleDir - The module checkout, from {@link tenancyModuleDir}.
     */
    public static async create(moduleDir: string): Promise<ConvaySynapseContainer> {
        return new ConvaySynapseContainer(await buildImage(moduleDir), moduleDir);
    }
}

/** A failed call to the tenancy admin API. */
class TenancyAdminError extends Error {}

/**
 * Calls the tenancy module's admin API (P-01) the way the Convay backend does: with the internal-ingress header and
 * the provisioning token.
 */
export class TenancyAdmin {
    public constructor(
        private readonly baseUrl: string,
        private readonly secrets: Record<SecretName, string>,
    ) {}

    private async call(method: string, path: string, body?: unknown): Promise<void> {
        const response = await fetch(`${this.baseUrl}/_convay/tenancy/admin/v1${path}`, {
            method,
            headers: {
                "Content-Type": "application/json",
                "X-Convay-Internal": this.secrets.ingress_secret,
                "Authorization": `Bearer ${this.secrets.provisioning_token}`,
            },
            body: body === undefined ? undefined : JSON.stringify(body),
        });
        if (!response.ok) {
            throw new TenancyAdminError(`${method} ${path}: ${response.status} ${await response.text()}`);
        }
    }

    /**
     * Creates an organization.
     *
     * @param id - Its ID in Convay.
     * @param name - Its name.
     */
    public async createOrganization(id: string, name: string): Promise<void> {
        await this.call("PUT", `/tenants/${encodeURIComponent(id)}`, { name });
    }

    /**
     * Makes a user a member of an organization.
     *
     * @param id - The organization's ID.
     * @param userId - The user's Matrix ID.
     */
    public async addMember(id: string, userId: string): Promise<void> {
        await this.call("PUT", `/tenants/${encodeURIComponent(id)}/members/${encodeURIComponent(userId)}`, {
            role: "member",
        });
    }

    /**
     * Takes a user out of an organization.
     *
     * @param id - The organization's ID.
     * @param userId - The user's Matrix ID.
     */
    public async removeMember(id: string, userId: string): Promise<void> {
        await this.call("DELETE", `/tenants/${encodeURIComponent(id)}/members/${encodeURIComponent(userId)}`);
    }
}
