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

	it("matches CJK words inside provider and model names while keeping English prefix-only", () => {
		const rows = [
			{
				provider: ids.thing("c", ModelProvider),
				name: "协作网关 · Gateway",
				providerName: "Compatible",
				models: [model("qwen-3", "通义千问 · Qwen"), model("jp-1", "ユーザーモデル")],
			},
		];
		assert.deepEqual(
			filtered(rows, "网关").flatMap(({ models }) => models.map(({ model }) => model)),
			["qwen-3", "jp-1"],
		);
		assert.deepEqual(
			filtered(rows, "千问").flatMap(({ models }) => models.map(({ model }) => model)),
			["qwen-3"],
		);
		assert.deepEqual(
			filtered(rows, "モデル").flatMap(({ models }) => models.map(({ model }) => model)),
			["jp-1"],
		);
		assert.deepEqual(
			filtered(rows, "way").flatMap(({ models }) => models.map(({ model }) => model)),
			[],
		);
		assert.deepEqual(
			modelSearch(rows[0]!.models, rows[0]!.name)
				.filter("千问 qwe")
				.map(({ model }) => model),
			["qwen-3"],
		);
	});
});
