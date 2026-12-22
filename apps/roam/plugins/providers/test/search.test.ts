// Searching models by name (`search.ts`): each word of the query a prefix of a word of the provider's name, the
// model's name or its id; a provider with no model left out; no query keeps everything.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import { type ModelInfo, ModelProvider } from "../contract.ts";
import { filtered, modelSearch } from "../search.ts";
import { own } from "./own-ids.ts";

/** Model `id`, named `name`. */
const model = (id: string, name: string): ModelInfo => ({
	model: own.model(id),
	name,
	reasoning: false,
	thinkingLevels: ["off"],
	contextWindow: 1,
	cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
});

describe("search", () => {
	it("keeps the models each of whose words prefixes a word of the provider's or the model's name", () => {
		const rows = [
			{
				provider: ids.thing("a", ModelProvider),
				name: "Anthropic",
				providerName: "Anthropic",
				models: [model("claude-sonnet-4", "Claude Sonnet 4"), model("claude-haiku", "Claude Haiku")],
			},
			{
				provider: ids.thing("b", ModelProvider),
				name: "OpenAI",
				providerName: "OpenAI",
				models: [model("gpt-5", "GPT-5")],
			},
		];
		assert.deepEqual(
			filtered(rows, "anth son").map(({ models }) => models.map(({ model }) => model)),
			[["claude-sonnet-4"]],
		);
		assert.deepEqual(
			filtered(rows, "gpt").map(({ provider }) => provider),
			["b"],
		);
		assert.equal(filtered(rows, undefined).length, 2);
		assert.deepEqual(
			modelSearch(rows[0]!.models, "Anthropic")
				.filter("haiku")
				.map(({ model }) => model),
			["claude-haiku"],
		);
	});

	it("folds as the things layer folds names: marks and compatibility forms", () => {
		const rows = [
			{
				provider: ids.thing("m", ModelProvider),
				name: "Mistral",
				providerName: "Mistral",
				models: [model("pixtral", "Pixtral Élan"), model("tuned", "ﬁne tuned")],
			},
		];
		assert.deepEqual(
			filtered(rows, "elan").flatMap(({ models }) => models.map(({ model }) => model)),
			["pixtral"],
		);
		assert.deepEqual(
			filtered(rows, "fine").flatMap(({ models }) => models.map(({ model }) => model)),
			["tuned"],
		);
	});
});
