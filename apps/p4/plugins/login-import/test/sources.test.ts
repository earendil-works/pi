// Reading the logins where the server runs (`sources.ts`), its machine a stand-in (`environment.ts`: a temporary home,
// the developer's own keys set aside; the login shell a stand-in read): the login shell's key as pi takes it, asked by
// pi-ai's names only, named by its variable, then the server's own environment's as a place of their own (another key
// there too, never as the login shell's), a shell that can't be read giving none, never a proxy's bearer token for
// Anthropic's; pi's API keys in its auth.json as copies, never a subscription, `$PI_CODING_AGENT_DIR` before
// `~/.pi/agent` (a leading ~ the home, empty the default), an entry naming only environment variables, a missing file
// and a malformed one giving nothing.

import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, it } from "node:test";
import { BUILT_IN_PROVIDERS, providerTypeOf } from "@earendil-works/p4/v1/providers";
import { type ReadShell, readLogins } from "../sources.ts";
import { standIn } from "./environment.ts";

const PROVIDERS = BUILT_IN_PROVIDERS.filter(({ providerType }) =>
	["anthropic", "openai", "google"].includes(providerType),
).map(providerTypeOf);

let dir: string;
let home: string;
let restore: (() => void) | undefined;
/** What the stand-in login shell holds, and the names each read asked. */
let shellHas: Record<string, string>;
let asked: string[][];

/** The stand-in login shell's read. */
const shell: ReadShell = async (names) => {
	asked.push(names);
	return Object.fromEntries(
		names.filter((name) => Object.hasOwn(shellHas, name)).map((name) => [name, shellHas[name]!]),
	);
};

beforeEach(async () => {
	dir = await mkdtemp(join(tmpdir(), "p4-login-import-"));
	home = join(dir, "home");
	await mkdir(join(home, ".pi", "agent"), { recursive: true });
	shellHas = {};
	asked = [];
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

describe("the environment", () => {
	it("gives each provider's key the login shell holds, named by its variable", async () => {
		environment();
		shellHas = { ANTHROPIC_API_KEY: "sk-ant-env-1234", UNRELATED_TOKEN: "nope" };
		assert.deepEqual(
			await readLogins(PROVIDERS, shell),
			[
				{
					providerType: "anthropic",
					source: { kind: "shell", variable: "ANTHROPIC_API_KEY" },
					secret: "sk-ant-env-1234",
					credential: { type: "api_key", key: "sk-ant-env-1234" },
				},
			],
			"the login shell's key",
		);
		assert.equal(asked.length, 1, "one read of the login shell");
		assert.equal(asked[0]?.includes("UNRELATED_TOKEN"), false, "only pi-ai's names are asked");
		assert.equal(asked[0]?.includes("OPENAI_API_KEY"), true, "every provider's names are asked");
	});

	it("gives the server's own environment's keys after the login shell's, as a place of their own: never followed", async () => {
		environment({ OPENAI_API_KEY: "sk-oai-server-5555" });
		shellHas = { ANTHROPIC_API_KEY: "sk-ant-env-1234" };
		assert.deepEqual(
			(await readLogins(PROVIDERS, shell)).map(({ providerType, source, secret }) => [providerType, source, secret]),
			[
				["anthropic", { kind: "shell", variable: "ANTHROPIC_API_KEY" }, "sk-ant-env-1234"],
				["openai", { kind: "server", variable: "OPENAI_API_KEY" }, "sk-oai-server-5555"],
			],
			"the login shell's, then the server's",
		);
	});

	it("gives the server's own keys when the login shell can't be read", async () => {
		environment({ OPENAI_API_KEY: "sk-oai-server-5555" });
		const broken: ReadShell = async () => {
			throw new Error("shell-env: the login shell could not be read");
		};
		assert.deepEqual(
			(await readLogins(PROVIDERS, broken)).map(({ secret }) => secret),
			["sk-oai-server-5555"],
			"the server's key only",
		);
	});

	it("gives a key the server's environment holds besides the login shell's other key as the server's, never the shell's", async () => {
		environment({ OPENAI_API_KEY: "sk-oai-server-5555" });
		shellHas = { OPENAI_API_KEY: "sk-oai-shell-6666" };
		assert.deepEqual(
			(await readLogins(PROVIDERS, shell)).map(({ source, secret }) => [source, secret]),
			[
				[{ kind: "shell", variable: "OPENAI_API_KEY" }, "sk-oai-shell-6666"],
				[{ kind: "server", variable: "OPENAI_API_KEY" }, "sk-oai-server-5555"],
			],
			"the login shell's key follows its variable; the server's other key is a place of its own",
		);
	});

	it("takes no proxy's bearer token for Anthropic's API key, as pi does", async () => {
		environment({ ANTHROPIC_AUTH_TOKEN: "proxy-bearer" });
		shellHas = { ANTHROPIC_AUTH_TOKEN: "proxy-bearer" };
		assert.deepEqual(await readLogins(PROVIDERS, shell), [], "ANTHROPIC_AUTH_TOKEN alone gives no Anthropic key");
	});
});

describe("pi's auth.json", () => {
	it("gives its API keys as copies, never a subscription or an entry naming only environment variables", async () => {
		environment();
		const subscription = { type: "oauth", access: "access", refresh: "refresh-9999", expires: 1 };
		await authJson({
			openai: { type: "api_key", key: "sk-openai-5678" },
			anthropic: subscription,
			google: { type: "api_key", env: { GEMINI_API_KEY: "GEMINI_API_KEY" } },
			unknown: { type: "api_key", key: "sk-other" },
		});
		assert.deepEqual(
			(await readLogins(PROVIDERS, shell)).map(({ providerType, source, secret, credential }) => ({
				providerType,
				source,
				secret,
				credential,
			})),
			[
				{
					providerType: "openai",
					source: { kind: "pi" },
					secret: "sk-openai-5678",
					credential: { type: "api_key", key: "sk-openai-5678" },
				},
			],
			"pi's API key, of known providers only; no subscription",
		);
	});

	it("is read from $PI_CODING_AGENT_DIR when it is set", async () => {
		const moved = join(dir, "elsewhere");
		environment({ PI_CODING_AGENT_DIR: moved });
		await authJson({ openai: { type: "api_key", key: "sk-moved-0000" } }, moved);
		assert.deepEqual(
			(await readLogins(PROVIDERS, shell)).map(({ secret }) => secret),
			["sk-moved-0000"],
			"the agent directory the environment names",
		);
	});

	it("takes $PI_CODING_AGENT_DIR as pi does: a leading ~ is the home, an empty value the default", async () => {
		environment({ PI_CODING_AGENT_DIR: "~/elsewhere" });
		await authJson({ openai: { type: "api_key", key: "sk-tilde-0000" } }, join(home, "elsewhere"));
		assert.deepEqual(
			(await readLogins(PROVIDERS, shell)).map(({ secret }) => secret),
			["sk-tilde-0000"],
			"~ expanded to the home",
		);
		environment({ PI_CODING_AGENT_DIR: "" });
		await authJson({ openai: { type: "api_key", key: "sk-default-0000" } });
		assert.deepEqual(
			(await readLogins(PROVIDERS, shell)).map(({ secret }) => secret),
			["sk-default-0000"],
			"empty: ~/.pi/agent",
		);
	});

	it("gives nothing for a missing file or a malformed one", async () => {
		environment();
		assert.deepEqual(await readLogins(PROVIDERS, shell), [], "no auth.json");
		await writeFile(join(home, ".pi", "agent", "auth.json"), "{ not json");
		assert.deepEqual(await readLogins(PROVIDERS, shell), [], "a malformed auth.json");
	});
});
