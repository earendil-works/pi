// The deduplication of logins found (`found.ts`): one row per provider and distinct API key (two different keys of
// one provider are two rows), every place it was found listed under it; this device first, then the
// machines' order, and an environment variable before `auth.json` on one machine; each row's credential kept by its
// id, never in a row.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { BUILT_IN_PROVIDERS, providerTypeOf, type ThingId } from "@earendil-works/p4/v1";
import { ids } from "@earendil-works/p4/v1/testing";
import type { FoundSource } from "../contract.ts";
import { type Candidate, dedupe } from "../found.ts";

const HERE = ids.thing("this-device");
const BOX = ids.thing("build-box");

/** An API key `key` of the built-in provider `id` found at `source`. */
function key(id: string, key: string, source: FoundSource): Candidate {
	return { providerType: builtIn(id), source, key };
}

/** The built-in provider `id`'s `ProviderTypeId`, made by its one maker. */
function builtIn(id: string) {
	const provider = BUILT_IN_PROVIDERS.find(({ providerType }) => providerType === id);
	assert.ok(provider !== undefined, id);
	return providerTypeOf(provider);
}

const env = (machine: ThingId, variable: string): FoundSource => ({ kind: "env", machine, variable });
const pi = (machine: ThingId): FoundSource => ({ kind: "pi", machine });

describe("logins found, deduplicated", () => {
	it("makes one row of one key found in several places, this device's place first", () => {
		const { rows } = dedupe(
			[
				key("anthropic", "sk-ant-1234", pi(BOX)),
				key("anthropic", "sk-ant-1234", pi(HERE)),
				key("anthropic", "sk-ant-1234", env(HERE, "ANTHROPIC_API_KEY")),
			],
			HERE,
			[HERE, BOX],
		);
		assert.equal(rows.length, 1, "one row for one key");
		assert.deepEqual(
			rows[0]?.sources,
			[env(HERE, "ANTHROPIC_API_KEY"), pi(HERE), pi(BOX)],
			"this device's environment, then its auth.json, then the other machine",
		);
		assert.equal(rows[0]?.last4, "1234");
	});

	it("makes a row per distinct key of one provider, the most authoritative first", () => {
		const { rows } = dedupe(
			[key("openai", "sk-box-aaaa", env(BOX, "OPENAI_API_KEY")), key("openai", "sk-here-bbbb", pi(HERE))],
			HERE,
			[HERE, BOX],
		);
		assert.deepEqual(
			rows.map(({ providerType, last4 }) => [providerType, last4]),
			[
				["openai", "bbbb"],
				["openai", "aaaa"],
			],
			"two OpenAI rows, this device's key before another machine's",
		);
	});

	it("keeps each row's credential by its id, and none in a row", () => {
		const { rows, credentials } = dedupe([key("anthropic", "sk-ant-1234", pi(HERE))], HERE, [HERE]);
		const row = rows[0]?.row ?? "";
		assert.deepEqual(credentials.get(row), { type: "api_key", key: "sk-ant-1234" });
		assert.equal(JSON.stringify(rows).includes("sk-ant-1234"), false, "no row carries the key");
	});
});
