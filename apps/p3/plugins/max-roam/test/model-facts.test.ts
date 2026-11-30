// The composer's model facts (`model-facts.ts`): the session's choice as a picker value and name, the thinking
// levels on offer (and so whether the thinking picker can be used: only with a chosen model), the fallback to the
// model that answered last (the worker's `<provider>~<login>` provider id), and the context window.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { LoginModels } from "../../providers/contract.ts";
import { modelFacts } from "../model-facts.ts";

const LOGIN = "login-1";
const MODELS: readonly LoginModels[] = [
	{
		login: LOGIN,
		provider: "anthropic",
		providerName: "Anthropic",
		models: [
			{ id: "opus", name: "Claude Opus", reasoning: true, contextWindow: 200_000 },
			{ id: "haiku", name: "Claude Haiku", reasoning: false, contextWindow: 100_000 },
		],
	},
];
const value = (model: string): string => `${LOGIN}\u0000${model}`;

describe("modelFacts", () => {
	it("is loading, with no window yet, while the models are not here", () => {
		const facts = modelFacts(undefined, null, undefined);
		assert.equal(facts.loading, true);
		assert.equal(facts.contextWindow, undefined);
		assert.deepEqual(facts.listed, []);
	});

	it("lists every login's models under its provider's name", () => {
		const facts = modelFacts(MODELS, null, undefined);
		assert.equal(facts.loading, false);
		assert.deepEqual(
			facts.listed.map((each) => [each.id, each.provider, each.name]),
			[
				[value("opus"), "Anthropic", "Claude Opus"],
				[value("haiku"), "Anthropic", "Claude Haiku"],
			],
		);
		assert.equal(facts.byId.get(value("opus"))?.login, LOGIN);
	});

	it("takes the session's choice as the picker's value, its name, level and window", () => {
		const facts = modelFacts(MODELS, { login: LOGIN, model: "opus", thinking: "high" }, undefined);
		assert.equal(facts.value, value("opus"));
		assert.equal(facts.name, "Claude Opus");
		assert.equal(facts.thinkingLevel, "high");
		assert.equal(facts.thinkingLevels.length, 7);
		assert.equal(facts.contextWindow, 200_000);
	});

	it("offers no thinking levels for a chosen model without reasoning", () => {
		const facts = modelFacts(MODELS, { login: LOGIN, model: "haiku", thinking: "medium" }, undefined);
		assert.deepEqual(facts.thinkingLevels, []);
	});

	it("has no value without a choice (the thinking picker stays shut), naming the model that answered last", () => {
		const facts = modelFacts(MODELS, null, { provider: `anthropic~${LOGIN}`, model: "haiku" });
		assert.equal(facts.value, null);
		assert.equal(facts.thinkingLevel, undefined);
		assert.equal(facts.name, "Claude Haiku");
		assert.equal(facts.contextWindow, 100_000);
	});

	it("names a last answer of no login (or an unlisted model) by its id, with no window", () => {
		const plain = modelFacts(MODELS, null, { provider: "anthropic", model: "opus" });
		assert.equal(plain.name, "opus");
		assert.equal(plain.contextWindow, null);
		const unlisted = modelFacts(MODELS, null, { provider: `anthropic~${LOGIN}`, model: "gone" });
		assert.equal(unlisted.name, "gone");
	});

	it("keeps a choice no longer listed by its id, with no picker value", () => {
		const facts = modelFacts(MODELS, { login: LOGIN, model: "gone", thinking: "low" }, undefined);
		assert.equal(facts.value, null);
		assert.equal(facts.name, "gone");
		assert.equal(facts.thinkingLevel, "low");
	});
});
