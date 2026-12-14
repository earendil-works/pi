// The deduplication of keys found (`found.ts`): one row per provider and distinct key (two different keys of one
// provider are two rows), every place it was found listed under it once, the login shell's variable before the
// server's own and `auth.json` (a key found in both is imported following the variable); another key in the server's
// own environment is a row of its own, after the login shell's; each row's credential kept by its id, never in a row.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { BUILT_IN_PROVIDERS, providerTypeOf } from "@earendil-works/p4/v1/providers";
import { type Candidate, dedupe } from "../found.ts";
import type { FoundSource } from "../own.ts";

/** API key `key` of the built-in provider `id` in environment variable `variable`. */
function inEnv(id: string, key: string, variable: string): Candidate {
	return { providerType: builtIn(id), source: env(variable), secret: key, credential: { type: "api_key", key } };
}

/** API key `key` of the built-in provider `id` in variable `variable` of the server's own environment. */
function inServer(id: string, key: string, variable: string): Candidate {
	return { providerType: builtIn(id), source: server(variable), secret: key, credential: { type: "api_key", key } };
}

/** API key `key` of the built-in provider `id` in pi's auth.json. */
function inPi(id: string, key: string): Candidate {
	return { providerType: builtIn(id), source: PI, secret: key, credential: { type: "api_key", key } };
}

/** The built-in provider `id`'s `ProviderTypeId`, made by its one maker. */
function builtIn(id: string) {
	const provider = BUILT_IN_PROVIDERS.find(({ providerType }) => providerType === id);
	assert.ok(provider !== undefined, id);
	return providerTypeOf(provider);
}

const env = (variable: string): FoundSource => ({ kind: "shell", variable });
const server = (variable: string): FoundSource => ({ kind: "server", variable });
const PI: FoundSource = { kind: "pi" };

describe("keys found, deduplicated", () => {
	it("makes one row of one key found in several places, the environment's place first", () => {
		const { rows } = dedupe([
			inPi("anthropic", "sk-ant-1234"),
			inEnv("anthropic", "sk-ant-1234", "ANTHROPIC_API_KEY"),
		]);
		assert.equal(rows.length, 1, "one row for one key");
		assert.deepEqual(rows[0]?.sources, [env("ANTHROPIC_API_KEY"), PI], "the environment, then auth.json");
		assert.equal(rows[0]?.last4, "1234");
	});

	it("lists the login shell's variable first, then the server's of the same key, then auth.json", () => {
		const { rows } = dedupe([
			inPi("anthropic", "sk-ant-1234"),
			inServer("anthropic", "sk-ant-1234", "ANTHROPIC_API_KEY"),
			inEnv("anthropic", "sk-ant-1234", "ANTHROPIC_API_KEY"),
			inEnv("anthropic", "sk-ant-1234", "ANTHROPIC_API_KEY"),
		]);
		assert.deepEqual(rows[0]?.sources, [env("ANTHROPIC_API_KEY"), server("ANTHROPIC_API_KEY"), PI]);
	});

	it("makes another key of the server's environment a row of its own after the login shell's: a copy", () => {
		const { rows } = dedupe([
			inServer("openai", "sk-server-aaaa", "OPENAI_API_KEY"),
			inEnv("openai", "sk-shell-bbbb", "OPENAI_API_KEY"),
		]);
		assert.deepEqual(
			rows.map(({ last4, sources }) => [last4, sources]),
			[
				["bbbb", [env("OPENAI_API_KEY")]],
				["aaaa", [server("OPENAI_API_KEY")]],
			],
		);
	});

	it("makes a row per distinct key of one provider, the environment's first", () => {
		const { rows } = dedupe([inPi("openai", "sk-pi-aaaa"), inEnv("openai", "sk-env-bbbb", "OPENAI_API_KEY")]);
		assert.deepEqual(
			rows.map(({ providerType, last4 }) => [providerType, last4]),
			[
				["openai", "bbbb"],
				["openai", "aaaa"],
			],
			"two OpenAI rows, the environment's key first",
		);
	});

	it("keeps each row's credential by its id, and none in a row", () => {
		const { rows, credentials } = dedupe([
			inPi("anthropic", "sk-ant-1234"),
			inEnv("openai", "sk-oai-9999", "OPENAI_API_KEY"),
		]);
		assert.deepEqual(credentials.get(rows[0]?.row ?? ""), { type: "api_key", key: "sk-oai-9999" });
		assert.deepEqual(credentials.get(rows[1]?.row ?? ""), { type: "api_key", key: "sk-ant-1234" });
		const text = JSON.stringify(rows);
		assert.equal(text.includes("sk-ant-1234") || text.includes("sk-oai-9999"), false, "no row carries a secret");
	});
});
