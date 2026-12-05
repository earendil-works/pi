// The composer's model facts (`model-facts.ts`; Ramiz's p3 test at e992b7fa3, `max-roam/test/model-facts.test.ts`, on
// p4's model rows: a model provider's thing id for p3's login, no figures' context window): the choice as a picker
// value and name, the thinking levels on offer (and so whether the thinking picker can be used: only with a chosen
// model).

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { ModelProviderV1, type ProviderRows } from "@earendil-works/p4/v1";
import { ids } from "@earendil-works/p4/v1/testing";
import { modelFacts } from "../model-facts.ts";

const PROVIDER = ids.thing("provider-1", ModelProviderV1);
const COST = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 };
const MODELS: readonly ProviderRows[] = [
	{
		provider: PROVIDER,
		providerName: "Anthropic",
		models: [
			{ model: ids.model("opus"), name: "Claude Opus", reasoning: true, contextWindow: 200_000, cost: COST },
			{ model: ids.model("haiku"), name: "Claude Haiku", reasoning: false, contextWindow: 100_000, cost: COST },
		],
	},
];
const value = (model: string): string => `${PROVIDER}\u0000${model}`;

describe("modelFacts", () => {
	it("is loading while the models are not here", () => {
		const facts = modelFacts(undefined, null);
		assert.equal(facts.loading, true);
		assert.deepEqual(facts.listed, []);
	});

	it("lists every model provider's models under its name", () => {
		const facts = modelFacts(MODELS, null);
		assert.equal(facts.loading, false);
		assert.deepEqual(
			facts.listed.map((each) => [each.value, each.provider, each.name]),
			[
				[value("opus"), "Anthropic", "Claude Opus"],
				[value("haiku"), "Anthropic", "Claude Haiku"],
			],
		);
		assert.equal(facts.byValue.get(value("opus"))?.provider, PROVIDER);
	});

	it("takes the choice as the picker's value, its name and level, its provider's name", () => {
		const facts = modelFacts(MODELS, { provider: PROVIDER, model: ids.model("opus"), thinking: "high" });
		assert.equal(facts.value, value("opus"));
		assert.equal(facts.name, "Claude Opus");
		assert.equal(facts.provider, "Anthropic");
		assert.equal(facts.thinkingLevel, "high");
		assert.equal(facts.thinkingLevels.length, 7);
	});

	it("offers no thinking levels for a chosen model without reasoning", () => {
		const facts = modelFacts(MODELS, { provider: PROVIDER, model: ids.model("haiku"), thinking: "medium" });
		assert.deepEqual(facts.thinkingLevels, []);
	});

	it("has no value without a choice (the thinking picker stays shut)", () => {
		const facts = modelFacts(MODELS, null);
		assert.equal(facts.value, null);
		assert.equal(facts.thinkingLevel, undefined);
		assert.equal(facts.name, undefined);
	});

	it("keeps a choice no longer listed by its id, with no picker value", () => {
		const facts = modelFacts(MODELS, { provider: PROVIDER, model: ids.model("gone"), thinking: "low" });
		assert.equal(facts.value, null);
		assert.equal(facts.name, "gone");
		assert.equal(facts.thinkingLevel, "low");
	});
});
