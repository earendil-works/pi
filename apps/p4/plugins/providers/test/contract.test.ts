// The model provider interface and its built-in kinds (`contract.ts`; target §7): one kind per built-in provider,
// `providers.<id>`, each implementing `providers.model-provider` with the interface's members and ticks only (`info`
// plain; Use for agents giving `authorize`, Manage for people giving `signInAgain`), made by people only, with the
// make input `{ attempt }`; no kind is named like the interface.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { memberNames } from "@earendil-works/p4/v1";
import { BUILT_IN_MODEL_PROVIDERS, ModelProviderV1 } from "../contract.ts";
import { BUILT_IN_PROVIDERS } from "../kinds.ts";

describe("the built-in kinds", () => {
	it("are one per built-in provider, named providers.<id>, none named like the interface", () => {
		assert.deepEqual(
			BUILT_IN_MODEL_PROVIDERS.map(({ name }) => name),
			BUILT_IN_PROVIDERS.map(({ providerType }) => `providers.${providerType}`),
		);
		assert.ok(BUILT_IN_MODEL_PROVIDERS.every(({ name }) => name !== ModelProviderV1.name));
	});

	it("each implements the interface with its members and ticks only, made by people", () => {
		for (const Kind of BUILT_IN_MODEL_PROVIDERS) {
			assert.equal(Kind.info.interface?.name, ModelProviderV1.name);
			assert.equal(Kind.info.makers, "people");
			assert.deepEqual(memberNames(Kind.contract), memberNames(ModelProviderV1.contract));
			assert.deepEqual(Kind.info.for, { use: "agents", manage: "people" });
			assert.deepEqual(Kind.info.defaultTicks, { agents: ["use"] });
		}
	});
});
