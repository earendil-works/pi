// The deduplication of logins found (`found.ts`): one row per provider, kind and distinct secret (two different keys
// of one provider are two rows, an API key and a subscription too), every place it was found listed under it, an
// environment variable before `auth.json`; each row's credential kept by its id, never in a row.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { BUILT_IN_PROVIDERS, providerTypeOf } from "@earendil-works/p4/v1/providers";
import type { FoundSource } from "../contract.ts";
import { type Candidate, dedupe } from "../found.ts";

/** An API key `key` of the built-in provider `id` found at `source`. */
function key(id: string, key: string, source: FoundSource): Candidate {
	return { providerType: builtIn(id), method: "api_key", source, secret: key, credential: { type: "api_key", key } };
}

/** A subscription of the built-in provider `id` in pi's auth.json, its refresh token `refresh`. */
function subscription(id: string, refresh: string): Candidate {
	const credential = { type: "oauth", access: "access", refresh, expires: 1 };
	return { providerType: builtIn(id), method: "oauth", source: PI, secret: refresh, credential };
}

/** The built-in provider `id`'s `ProviderTypeId`, made by its one maker. */
function builtIn(id: string) {
	const provider = BUILT_IN_PROVIDERS.find(({ providerType }) => providerType === id);
	assert.ok(provider !== undefined, id);
	return providerTypeOf(provider);
}

const env = (variable: string): FoundSource => ({ kind: "env", variable });
const PI: FoundSource = { kind: "pi" };

describe("logins found, deduplicated", () => {
	it("makes one row of one key found in several places, the environment's place first", () => {
		const { rows } = dedupe([
			key("anthropic", "sk-ant-1234", PI),
			key("anthropic", "sk-ant-1234", env("ANTHROPIC_API_KEY")),
		]);
		assert.equal(rows.length, 1, "one row for one key");
		assert.deepEqual(rows[0]?.sources, [env("ANTHROPIC_API_KEY"), PI], "the environment, then auth.json");
		assert.equal(rows[0]?.last4, "1234");
	});

	it("makes a row per distinct key of one provider, and one for its subscription, the environment's first", () => {
		const { rows } = dedupe([
			key("openai", "sk-pi-aaaa", PI),
			subscription("openai", "refresh-cccc"),
			key("openai", "sk-env-bbbb", env("OPENAI_API_KEY")),
		]);
		assert.deepEqual(
			rows.map(({ providerType, method, last4 }) => [providerType, method, last4]),
			[
				["openai", "api_key", "bbbb"],
				["openai", "api_key", "aaaa"],
				["openai", "oauth", "cccc"],
			],
			"three OpenAI rows, the environment's key first",
		);
	});

	it("keeps each row's credential by its id, and none in a row", () => {
		const { rows, credentials } = dedupe([
			key("anthropic", "sk-ant-1234", PI),
			subscription("openai", "refresh-9999"),
		]);
		assert.deepEqual(credentials.get(rows[0]?.row ?? ""), { type: "api_key", key: "sk-ant-1234" });
		assert.deepEqual(credentials.get(rows[1]?.row ?? ""), {
			type: "oauth",
			access: "access",
			refresh: "refresh-9999",
			expires: 1,
		});
		const text = JSON.stringify(rows);
		assert.equal(text.includes("sk-ant-1234") || text.includes("refresh-9999"), false, "no row carries a secret");
	});
});
