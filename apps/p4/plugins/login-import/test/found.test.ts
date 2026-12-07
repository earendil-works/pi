// The deduplication of logins found (`found.ts`): one row per provider and kind of credential; one option per
// distinct credential, every place it was found listed under it; this device first, then the machines' order, and an
// environment variable before `auth.json` on one machine; the credentials kept by row and option, never in a row.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { ThingId } from "@earendil-works/p4/v1";
import { ids } from "@earendil-works/p4/v1/testing";
import type { FoundSource } from "../contract.ts";
import { type Candidate, dedupe } from "../found.ts";

const HERE = ids.thing("this-device");
const BOX = ids.thing("build-box");

/** An API key `key` of `providerType` found at `source`. */
function key(providerType: string, key: string, source: FoundSource): Candidate {
	return { providerType, method: "api_key", source, secret: key, credential: { type: "api_key", key } };
}

const env = (machine: ThingId, variable: string): FoundSource => ({ kind: "env", machine, variable });
const pi = (machine: ThingId): FoundSource => ({ kind: "pi", machine });

describe("logins found, deduplicated", () => {
	it("makes one option of one key found in several places, this device's place first", () => {
		const { rows } = dedupe(
			[
				key("anthropic", "sk-ant-1234", pi(BOX)),
				key("anthropic", "sk-ant-1234", pi(HERE)),
				key("anthropic", "sk-ant-1234", env(HERE, "ANTHROPIC_API_KEY")),
			],
			HERE,
			[HERE, BOX],
		);
		assert.equal(rows.length, 1, "one row for one provider");
		assert.equal(rows[0]!.options.length, 1, "one option for one key");
		assert.deepEqual(
			rows[0]!.options[0]!.sources,
			[env(HERE, "ANTHROPIC_API_KEY"), pi(HERE), pi(BOX)],
			"this device's environment, then its auth.json, then the other machine",
		);
		assert.equal(rows[0]!.options[0]!.last4, "1234");
	});

	it("makes an option per distinct key, the most authoritative first", () => {
		const { rows } = dedupe(
			[key("openai", "sk-box-aaaa", env(BOX, "OPENAI_API_KEY")), key("openai", "sk-here-bbbb", pi(HERE))],
			HERE,
			[HERE, BOX],
		);
		assert.deepEqual(
			rows[0]!.options.map(({ last4 }) => last4),
			["bbbb", "aaaa"],
			"this device's key before another machine's",
		);
	});

	it("keeps an API key and a subscription of one provider apart", () => {
		const subscription: Candidate = {
			providerType: "anthropic",
			method: "oauth",
			source: pi(HERE),
			secret: "refresh-9999",
			credential: { type: "oauth", access: "a", refresh: "refresh-9999", expires: 1 },
		};
		const { rows } = dedupe([key("anthropic", "sk-ant-1234", pi(HERE)), subscription], HERE, [HERE]);
		assert.deepEqual(rows.map(({ method }) => method).sort(), ["api_key", "oauth"], "a row per kind of credential");
	});

	it("keeps the credentials by row and option, and none in a row", () => {
		const { rows, credentials } = dedupe([key("anthropic", "sk-ant-1234", pi(HERE))], HERE, [HERE]);
		const { row, options } = rows[0]!;
		assert.deepEqual(credentials.get(row)?.get(options[0]!.option), { type: "api_key", key: "sk-ant-1234" });
		assert.equal(JSON.stringify(rows).includes("sk-ant-1234"), false, "no row carries the key");
	});
});
