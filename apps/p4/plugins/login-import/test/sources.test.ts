// Reading the logins where the server runs (`sources.ts`), its environment a stand-in (`environment.ts`: a temporary
// home, the developer's own keys set aside): the environment's key as pi takes it, named by its variable, never a
// proxy's bearer token for Anthropic's; pi's API keys and subscriptions in its auth.json, `$PI_CODING_AGENT_DIR` before
// `~/.pi/agent` (a leading ~ the home, empty the default), an entry naming only environment variables, a missing file
// and a malformed one giving nothing.

import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, it } from "node:test";
import { BUILT_IN_PROVIDERS, providerTypeOf } from "@earendil-works/p4/v1/providers";
import { readLogins } from "../sources.ts";
import { standIn } from "./environment.ts";

const PROVIDERS = BUILT_IN_PROVIDERS.filter(({ providerType }) =>
	["anthropic", "openai", "google"].includes(providerType),
).map(providerTypeOf);

let dir: string;
let home: string;
let restore: (() => void) | undefined;

beforeEach(async () => {
	dir = await mkdtemp(join(tmpdir(), "p4-login-import-"));
	home = join(dir, "home");
	await mkdir(join(home, ".pi", "agent"), { recursive: true });
});

afterEach(async () => {
	restore?.();
	restore = undefined;
	await rm(dir, { recursive: true, force: true });
});

/** The server's environment: `variables` and the temporary home, nothing else of a provider's. */
function environment(variables: Readonly<Record<string, string>> = {}): void {
	restore?.();
	restore = standIn({ HOME: home, ...variables });
}

/** Writes pi's `auth.json` under `agentDir` (default: the home's `~/.pi/agent`). */
async function authJson(entries: object, agentDir = join(home, ".pi", "agent")): Promise<void> {
	await mkdir(agentDir, { recursive: true });
	await writeFile(join(agentDir, "auth.json"), JSON.stringify(entries));
}

describe("the server's environment", () => {
	it("gives each provider's key as pi takes it, named by its variable", async () => {
		environment({ ANTHROPIC_API_KEY: "sk-ant-env-1234", UNRELATED_TOKEN: "nope" });
		assert.deepEqual(
			await readLogins(PROVIDERS),
			[
				{
					providerType: "anthropic",
					method: "api_key",
					source: { kind: "env", variable: "ANTHROPIC_API_KEY" },
					secret: "sk-ant-env-1234",
					credential: { type: "api_key", key: "sk-ant-env-1234" },
				},
			],
			"the environment's key, and nothing for variables of no provider",
		);
	});

	it("takes no proxy's bearer token for Anthropic's API key, as pi does", async () => {
		environment({ ANTHROPIC_AUTH_TOKEN: "proxy-bearer" });
		assert.deepEqual(await readLogins(PROVIDERS), [], "ANTHROPIC_AUTH_TOKEN alone gives no Anthropic key");
	});
});

describe("pi's auth.json", () => {
	it("gives its API keys and subscriptions, never an entry naming only environment variables", async () => {
		environment();
		const subscription = { type: "oauth", access: "access", refresh: "refresh-9999", expires: 1 };
		await authJson({
			openai: { type: "api_key", key: "sk-openai-5678" },
			anthropic: subscription,
			google: { type: "api_key", env: { GEMINI_API_KEY: "GEMINI_API_KEY" } },
			unknown: { type: "api_key", key: "sk-other" },
		});
		assert.deepEqual(
			(await readLogins(PROVIDERS)).map(({ providerType, method, secret, credential }) => ({
				providerType,
				method,
				secret,
				credential,
			})),
			[
				{
					providerType: "openai",
					method: "api_key",
					secret: "sk-openai-5678",
					credential: { type: "api_key", key: "sk-openai-5678" },
				},
				{ providerType: "anthropic", method: "oauth", secret: "refresh-9999", credential: subscription },
			],
			"pi's API key and its subscription whole, of known providers only",
		);
	});

	it("is read from $PI_CODING_AGENT_DIR when it is set", async () => {
		const moved = join(dir, "elsewhere");
		environment({ PI_CODING_AGENT_DIR: moved });
		await authJson({ openai: { type: "api_key", key: "sk-moved-0000" } }, moved);
		assert.deepEqual(
			(await readLogins(PROVIDERS)).map(({ secret }) => secret),
			["sk-moved-0000"],
			"the agent directory the environment names",
		);
	});

	it("takes $PI_CODING_AGENT_DIR as pi does: a leading ~ is the home, an empty value the default", async () => {
		environment({ PI_CODING_AGENT_DIR: "~/elsewhere" });
		await authJson({ openai: { type: "api_key", key: "sk-tilde-0000" } }, join(home, "elsewhere"));
		assert.deepEqual(
			(await readLogins(PROVIDERS)).map(({ secret }) => secret),
			["sk-tilde-0000"],
			"~ expanded to the home",
		);
		environment({ PI_CODING_AGENT_DIR: "" });
		await authJson({ openai: { type: "api_key", key: "sk-default-0000" } });
		assert.deepEqual(
			(await readLogins(PROVIDERS)).map(({ secret }) => secret),
			["sk-default-0000"],
			"empty: ~/.pi/agent",
		);
	});

	it("gives nothing for a missing file or a malformed one", async () => {
		environment();
		assert.deepEqual(await readLogins(PROVIDERS), [], "no auth.json");
		await writeFile(join(home, ".pi", "agent", "auth.json"), "{ not json");
		assert.deepEqual(await readLogins(PROVIDERS), [], "a malformed auth.json");
	});
});
