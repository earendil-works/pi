// Searching models (`search.ts`): each token of the query found character by character in order in the model's name,
// id or provider's name ("opus55" finds "Claude Opus 5.5"), letters and digits tried swapped; a provider with no model
// left out; no query keeps everything; the score, lower better, puts characters together and at a word's start first.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { ModelProviderV1 } from "@earendil-works/p4/v1";
import { ids } from "@earendil-works/p4/v1/testing";
import { filtered, filteredModels, matchScore, searchTokens } from "../search.ts";
import { own } from "./own-ids.ts";

describe("search", () => {
	it("keeps the models in whose name, id or provider every token's characters stand in order", () => {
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
				provider: ids.thing("a", ModelProviderV1),
				providerName: "Anthropic",
				models: [model("claude-sonnet-4", "Claude Sonnet 4"), model("claude-haiku", "Claude Haiku")],
			},
			{ provider: ids.thing("b", ModelProviderV1), providerName: "OpenAI", models: [model("gpt-5", "GPT-5")] },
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
			filteredModels(rows[0]!.models, "Anthropic", "haiku").map(({ model }) => model),
			["claude-haiku"],
		);
	});

	it("folds as the things layer folds names: marks and compatibility forms", () => {
		const cost = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 };
		const rows = [
			{
				provider: ids.thing("m", ModelProviderV1),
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

	it("finds a model by its name's letters and digits run together, as pi's model selector does", () => {
		const cost = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 };
		const model = (id: string, name: string) => ({
			model: own.model(id),
			name,
			reasoning: false,
			contextWindow: 1,
			cost,
		});
		const models = [model("claude-opus-5-5", "Claude Opus 5.5"), model("claude-sonnet-4", "Claude Sonnet 4")];
		const found = (query: string) => filteredModels(models, "Anthropic", query).map(({ model }) => model);
		assert.deepEqual(found("opus zzz"), [], "every token matches");
		assert.deepEqual(found("opus55"), ["claude-opus-5-5"]);
		// Found only swapped: no "5" stands before "opus" in the name, the id or the provider.
		const short = [model("o5", "Opus 5")];
		assert.deepEqual(
			filteredModels(short, "Anthropic", "5opus").map(({ model }) => model),
			["o5"],
			"digits before letters, swapped",
		);
		assert.deepEqual(found("son4"), ["claude-sonnet-4"]);
		assert.deepEqual(found("anthropic/sonnet"), ["claude-sonnet-4"], "a slash splits tokens");
		assert.deepEqual(found("opus 4"), []);
	});

	it("scores characters together and at a word's start better, a whole match best", () => {
		const score = (query: string, text: string) => matchScore(searchTokens(query), text)!;
		assert.ok(score("opus", "claude opus") < score("opus", "claude o-p-u-s"), "together");
		assert.ok(score("pus", "claude pus") < score("pus", "claude opus"), "at a word's start");
		// The first places would scatter "opus" over "openrouter"; its whole occurrence scores instead.
		assert.equal(
			score("opus", "openrouter claude-opus"),
			score("opus", "xxxxxxxxxx claude-opus"),
			"a whole occurrence scores",
		);
		assert.ok(score("opus", "opus") < score("opus", "opus 4"), "a whole match");
		assert.equal(matchScore(searchTokens("xyz"), "claude opus"), undefined);
	});
});
