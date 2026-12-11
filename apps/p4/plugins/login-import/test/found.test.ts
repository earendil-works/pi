// The deduplication of keys found (`found.ts`): one row per provider and distinct key (two different keys of one
// provider are two rows), every place it was found listed under it once, an environment variable before `auth.json`
// (a key found in both is imported following the variable); each row's credential kept by its id, never in a row.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { BUILT_IN_PROVIDERS, providerTypeOf } from "@earendil-works/p4/v1/providers";
import { type Candidate, dedupe } from "../found.ts";
import type { FoundSource } from "../own.ts";

/** API key `key` of the built-in provider `id` in environment variable `variable`. */
function inEnv(id: string, key: string, variable: string): Candidate {
	return { providerType: builtIn(id), source: env(variable), secret: key, credential: { type: "api_key", key } };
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

const env = (variable: string): FoundSource => ({ kind: "env", variable });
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

	it("lists a variable the login shell and the server's environment both hold once", () => {
		const { rows } = dedupe([
			inEnv("anthropic", "sk-ant-1234", "ANTHROPIC_API_KEY"),
			inEnv("anthropic", "sk-ant-1234", "ANTHROPIC_API_KEY"),
			inPi("anthropic", "sk-ant-1234"),
		]);
		assert.deepEqual(rows[0]?.sources, [env("ANTHROPIC_API_KEY"), PI]);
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
