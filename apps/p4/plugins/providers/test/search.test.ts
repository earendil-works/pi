// Searching models by name (`search.ts`): each word of the query a prefix of a word of the provider's name, the
// model's name or its id; a provider with no model left out; no query keeps everything.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { filtered, filteredModels } from "../search.ts";

describe("search", () => {
	it("keeps the models each of whose words prefixes a word of the provider's or the model's name", () => {
		const cost = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 };
		const model = (id: string, name: string) => ({ id, name, reasoning: false, contextWindow: 1, cost });
		const rows = [
			{
				id: "a",
				providerName: "Anthropic",
				models: [model("claude-sonnet-4", "Claude Sonnet 4"), model("claude-haiku", "Claude Haiku")],
			},
			{ id: "b", providerName: "OpenAI", models: [model("gpt-5", "GPT-5")] },
		];
		assert.deepEqual(
			filtered(rows, "anth son").map(({ models }) => models.map(({ id }) => id)),
			[["claude-sonnet-4"]],
		);
		assert.deepEqual(
			filtered(rows, "gpt").map(({ id }) => id),
			["b"],
		);
		assert.equal(filtered(rows, undefined).length, 2);
		assert.deepEqual(
			filteredModels(rows[0]!.models, "Anthropic", "haiku").map(({ id }) => id),
			["claude-haiku"],
		);
	});

	it("folds as the things layer folds names: marks and compatibility forms", () => {
		const cost = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 };
		const rows = [
			{
				id: "m",
				providerName: "Mistral",
				models: [
					{ id: "pixtral", name: "Pixtral Élan", reasoning: false, contextWindow: 1, cost },
					{ id: "tuned", name: "ﬁne tuned", reasoning: false, contextWindow: 1, cost },
				],
			},
		];
		assert.deepEqual(
			filtered(rows, "elan").flatMap(({ models }) => models.map(({ id }) => id)),
			["pixtral"],
		);
		assert.deepEqual(
			filtered(rows, "fine").flatMap(({ models }) => models.map(({ id }) => id)),
			["tuned"],
		);
	});
});
