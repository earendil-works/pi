// Searching models (`search.ts`): a model by how well the query matches its name or id, the provider's names narrowing
// by a word; only the good matches kept, each provider's best first; a provider with no model left out; no query keeps
// everything.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { ids } from "@earendil-works/p4/v1/testing";
import { ModelProviderV2 } from "../contract.ts";
import { filtered, modelSearch } from "../search.ts";
import { own } from "./own-ids.ts";

describe("search", () => {
	it("keeps the models the query matches by their name or id, the provider's name narrowing by a word", () => {
		const cost = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 };
		const model = (id: string, name: string) => ({
			model: own.model(id),
			name,
			reasoning: false,
			contextWindow: 1,
			cost,
		});
		const rows = [
			{
				provider: ids.thing("a", ModelProviderV2),
				name: "Anthropic",
				providerName: "Anthropic",
				models: [model("claude-sonnet-4", "Claude Sonnet 4"), model("claude-haiku", "Claude Haiku")],
			},
			{
				provider: ids.thing("b", ModelProviderV2),
				name: "OpenAI",
				providerName: "OpenAI",
				models: [model("gpt-5", "GPT-5")],
			},
		];
		assert.deepEqual(
			filtered(rows, "anth son").map(({ models }) => models.map(({ model }) => model)),
			[["claude-sonnet-4"]],
			"the provider by a word",
		);
		assert.deepEqual(
			filtered(rows, "gpt").map(({ provider }) => provider),
			["b"],
		);
		assert.deepEqual(
			filtered(rows, "gpt5").flatMap(({ models }) => models.map(({ model }) => model)),
			["gpt-5"],
			"a word typed without its separator",
		);
		assert.equal(filtered(rows, undefined).length, 2);
		assert.deepEqual(
			modelSearch(rows[0]!.models, "Anthropic")
				.filter("haiku")
				.map(({ model }) => model),
			["claude-haiku"],
		);
	});

	it("keeps only the good matches, each provider's best first", () => {
		const cost = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 };
		const model = (id: string, name: string) => ({
			model: own.model(id),
			name,
			reasoning: false,
			contextWindow: 1,
			cost,
		});
		const rows = [
			{
				provider: ids.thing("a", ModelProviderV2),
				name: "Anthropic",
				providerName: "Anthropic",
				models: [
					model("mono", "Mono Pulse"),
					model("claude-sonnet-4", "Claude Sonnet 4"),
					model("claude-opus-4", "Claude Opus 4"),
				],
			},
		];
		assert.deepEqual(
			filtered(rows, "opus").flatMap(({ models }) => models.map(({ model }) => model)),
			["claude-opus-4"],
			"a word matched: the letters in order over Mono Pulse left out",
		);
		assert.deepEqual(
			filtered(rows, "sonet").flatMap(({ models }) => models.map(({ model }) => model)),
			["claude-sonnet-4"],
			"nothing matched by a word: the best letters in order",
		);
		assert.deepEqual(
			modelSearch(rows[0]!.models, "Anthropic")
				.filter("cl")
				.map(({ model }) => model),
			["claude-sonnet-4", "claude-opus-4"],
			"the sheet's search the same, in the rows' order among equals",
		);
	});

	it("folds as the things layer folds names: marks and compatibility forms", () => {
		const cost = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 };
		const rows = [
			{
				provider: ids.thing("m", ModelProviderV2),
				name: "Mistral",
				providerName: "Mistral",
				models: [
					{ model: own.model("pixtral"), name: "Pixtral Élan", reasoning: false, contextWindow: 1, cost },
					{ model: own.model("tuned"), name: "ﬁne tuned", reasoning: false, contextWindow: 1, cost },
				],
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
