// A provider's models composed with its configuration (`compose.ts`), in pi's order as its `composeModelProvider`
// gives them on the same inputs: the connection over every model (`baseUrl`, `compat` merged one level deeper for
// routing and chat template fields), custom models upserted by id with their defaults (by id, else the first of their
// API, else the first of `openai-completions`, else the first model) and no headers, overrides last by id (unknown ids
// ignored); a catalog model's own headers kept; an untouched model kept by identity; a custom model with no API or no
// address refused with a value-free reason; the defaults a keyed read, never a scan per custom model.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { Api, Model } from "@earendil-works/pi-roam/v1";
import { composeModels } from "../compose.ts";

/** A catalog model `id` of API `api` at `baseUrl`. */
function model(
	id: string,
	api: string,
	baseUrl = "https://api.example.com",
	extra: Partial<Model<Api>> = {},
): Model<Api> {
	return {
		id,
		name: id.toUpperCase(),
		api,
		provider: "anthropic",
		baseUrl,
		reasoning: true,
		input: ["text", "image"],
		cost: { input: 3, output: 15, cacheRead: 0.3, cacheWrite: 3.75 },
		contextWindow: 200_000,
		maxTokens: 64_000,
		...extra,
	};
}

/** The composed models, asserted made. */
function composed(...args: Parameters<typeof composeModels>): readonly Model<Api>[] {
	const out = composeModels(...args);
	assert.equal(out.kind, "models");
	return out.kind === "models" ? out.models : [];
}

const SONNET = model("claude-sonnet-4-6", "anthropic-messages", "https://api.anthropic.com", {
	headers: { "anthropic-beta": "x" },
	compat: { openRouterRouting: { order: ["a"] } } as Model<Api>["compat"],
});
const HAIKU = model("claude-haiku-4-5", "anthropic-messages", "https://api.anthropic.com");

describe("composition", () => {
	it("is the base itself without a configuration, and keeps untouched models by identity", () => {
		const base = [SONNET, HAIKU];
		assert.equal(composed("anthropic", base, null), base);
		const models = composed("anthropic", base, {
			modelOverrides: { "claude-sonnet-4-6": { contextWindow: 500_000 } },
		});
		assert.equal(models[1], HAIKU, "untouched");
		assert.equal(models[0]?.contextWindow, 500_000);
		assert.deepEqual(models[0]?.headers, { "anthropic-beta": "x" }, "a catalog model keeps its headers");
	});

	it("sets the connection over every model, compat merged one level deeper", () => {
		const models = composed("anthropic", [SONNET, HAIKU], {
			baseUrl: "https://proxy.example/anthropic",
			compat: { openRouterRouting: { only: ["b"] }, supportsStore: false },
		});
		assert.deepEqual(
			models.map((one) => one.baseUrl),
			["https://proxy.example/anthropic", "https://proxy.example/anthropic"],
		);
		assert.deepEqual(models[0]?.compat, {
			openRouterRouting: { order: ["a"], only: ["b"] },
			supportsStore: false,
		});
	});

	it("upserts custom models by id with pi's defaults, without headers, never cut", () => {
		const models = composed("anthropic", [SONNET, HAIKU], {
			models: [
				{ id: "claude-haiku-4-5", contextWindow: 1000, headers: { "x-model": "m" } },
				{ id: "local", api: "openai-completions", baseUrl: "http://localhost:11434/v1" },
			],
		});
		assert.equal(models.length, 3);
		assert.deepEqual(
			{ ...models[1] },
			{
				id: "claude-haiku-4-5",
				name: "claude-haiku-4-5",
				api: "anthropic-messages",
				provider: "anthropic",
				baseUrl: "https://api.anthropic.com",
				reasoning: false,
				thinkingLevelMap: undefined,
				input: ["text"],
				inputLimits: undefined,
				cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
				promptCache: undefined,
				contextWindow: 1000,
				maxTokens: 16_384,
				samplingParams: undefined,
				samplingParamsByThinkingLevel: undefined,
				headers: undefined,
				compat: undefined,
			},
			"its own fields only, its API and address from the model it replaces",
		);
		assert.equal(models[2]?.baseUrl, "http://localhost:11434/v1");
		assert.equal(models[2]?.headers, undefined);
	});

	it("takes a new model's defaults from the first model of its API, else openai-completions', else the first", () => {
		const completions = model("gpt", "openai-completions", "https://completions.example");
		const responses = model("resp", "openai-responses", "https://responses.example");
		const models = composed("openai", [responses, completions], {
			models: [{ id: "a" }, { id: "b", api: "openai-responses" }, { id: "c", api: "google-generative-ai" }],
		});
		assert.deepEqual(
			models.slice(2).map((one) => [one.api, one.baseUrl]),
			[
				["openai-completions", "https://completions.example"],
				["openai-responses", "https://responses.example"],
				["google-generative-ai", "https://completions.example"],
			],
		);
		const first = composed("x", [responses], { models: [{ id: "d" }] });
		assert.equal(first[1]?.api, "openai-responses", "the first model when no openai-completions one");
	});

	it("follows a replaced model's API for the next model's defaults", () => {
		const a = model("a", "openai-completions", "https://a.example");
		const b = model("b", "openai-completions", "https://b.example");
		const models = composed("x", [a, b], {
			models: [
				{ id: "a", api: "anthropic-messages", baseUrl: "https://moved.example" },
				{ id: "c", api: "openai-completions" },
			],
		});
		assert.equal(models[2]?.baseUrl, "https://b.example", "a no longer the first of openai-completions");
	});

	it("applies overrides last, field by field, unknown ids ignored", () => {
		const models = composed("anthropic", [SONNET], {
			models: [{ id: "custom", api: "anthropic-messages", baseUrl: "https://c.example" }],
			modelOverrides: {
				custom: { name: "Custom", cost: { input: 1 } },
				"claude-sonnet-4-6": { promptCache: { long: 3600 }, samplingParamsByThinkingLevel: { high: { top_p: 1 } } },
				unknown: { contextWindow: 1 },
			},
		});
		assert.equal(models[1]?.name, "Custom");
		assert.deepEqual(models[1]?.cost, {
			input: 1,
			output: 0,
			cacheRead: 0,
			cacheWrite: 0,
			imageOutput: undefined,
			tiers: undefined,
		});
		assert.deepEqual(models[0]?.promptCache, { long: 3600 });
		assert.deepEqual(models[0]?.samplingParamsByThinkingLevel, { high: { top_p: 1 } });
	});

	it("refuses a custom model with no API or no address, naming the model only", () => {
		const noApi = composeModels("compatible", [], { baseUrl: "https://x.example", models: [{ id: "m" }] });
		assert.equal(noApi.kind, "failed");
		const noAddress = composeModels("compatible", [], { api: "openai-completions", models: [{ id: "m" }] });
		assert.equal(noAddress.kind, "failed");
	});
});
