// The model picker's list (`model-list.ts`; Ramiz's p3 test at e992b7fa3, `max-roam/test/model-list.test.ts`): the
// providers' order (the one in use, the recently chosen, by name), the groups before anything is typed (the models
// bucketed in one pass: each read once), the search's matches by rank, and the device's record of the providers chosen
// (a broken record is none).

import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import { ids } from "@earendil-works/p4/v1/testing";
import {
	groupedModels,
	type ListedModel,
	providerOrder,
	recentProviders,
	searchedModels,
	usedProvider,
} from "../model-list.ts";

const MODELS: readonly ListedModel[] = [
	{ value: "a/opus-4-1", provider: "Anthropic", name: "Claude Opus 4.1", model: ids.model("opus-4-1") },
	{ value: "a/sonnet-5", provider: "Anthropic", name: "Claude Sonnet 5", model: ids.model("sonnet-5") },
	{ value: "o/gpt-5", provider: "OpenAI", name: "GPT-5", model: ids.model("gpt-5") },
	{ value: "r/claude-opus", provider: "OpenRouter", name: "Anthropic: Claude Opus", model: ids.model("claude-opus") },
];

describe("providerOrder", () => {
	it("puts the provider in use first, then the recently chosen, then the rest by name", () => {
		const recent = new Map([
			["OpenRouter", 10],
			["OpenAI", 20],
		]);
		assert.deepEqual(providerOrder(["Anthropic", "OpenAI", "OpenRouter", "Mistral"], recent, "Mistral"), [
			"Mistral",
			"OpenAI",
			"OpenRouter",
			"Anthropic",
		]);
	});

	it("lists each provider once", () => {
		assert.deepEqual(providerOrder(["B", "A", "B"], new Map(), undefined), ["A", "B"]);
	});
});

describe("groupedModels", () => {
	// Astra, round 2: grouping filtered the whole list once per provider (8,192 reads for 16 providers of 32 models).
	it("reads each model's provider once, whatever the number of groups", () => {
		let reads = 0;
		const providers = Array.from({ length: 16 }, (_, i) => `provider ${i}`);
		const models: ListedModel[] = providers.flatMap((provider) =>
			Array.from({ length: 32 }, (_, n) => ({
				get provider() {
					reads++;
					return provider;
				},
				value: `${provider}:${n}`,
				model: ids.model(`m${n}`),
				name: `Model ${n}`,
			})),
		);
		assert.equal(groupedModels(models, providers).length, 16);
		assert.equal(reads, models.length);
	});

	it("groups by provider in the given order, each group by name, leaving out empty groups", () => {
		const groups = groupedModels(MODELS, ["OpenAI", "Mistral", "Anthropic"]);
		assert.deepEqual(
			groups.map((group) => [group.provider, group.models.map((model) => model.name)]),
			[
				["OpenAI", ["GPT-5"]],
				["Anthropic", ["Claude Opus 4.1", "Claude Sonnet 5"]],
			],
		);
	});
});

describe("searchedModels", () => {
	const order = ["Anthropic", "OpenAI", "OpenRouter"];

	it("answers every model while nothing is typed", () => {
		assert.equal(searchedModels(MODELS, "  ", order), MODELS);
	});

	it("matches words at their start, in the name, the id or the provider", () => {
		assert.deepEqual(
			searchedModels(MODELS, "opus 4", order).map((model) => model.value),
			["a/opus-4-1"],
		);
		assert.deepEqual(searchedModels(MODELS, "pus", order), []);
	});

	it("ranks a name starting with the query, then words of the name, then the provider, then the rest", () => {
		assert.deepEqual(
			searchedModels(MODELS, "claude", order).map((model) => model.value),
			["a/opus-4-1", "a/sonnet-5", "r/claude-opus"],
		);
		assert.deepEqual(
			searchedModels(MODELS, "anthropic", order).map((model) => model.value),
			["r/claude-opus", "a/opus-4-1", "a/sonnet-5"],
		);
	});

	it("ignores case and accents", () => {
		assert.deepEqual(
			searchedModels(MODELS, "SÖNNET", order).map((model) => model.value),
			["a/sonnet-5"],
		);
	});
});

describe("the providers chosen on this device", () => {
	let store: Map<string, string>;
	beforeEach(() => {
		store = new Map();
		Object.defineProperty(globalThis, "localStorage", {
			configurable: true,
			value: {
				getItem: (key: string) => store.get(key) ?? null,
				setItem: (key: string, value: string) => store.set(key, value),
			},
		});
	});
	afterEach(() => {
		Reflect.deleteProperty(globalThis, "localStorage");
	});

	it("records when a provider was chosen", () => {
		assert.equal(recentProviders().size, 0);
		usedProvider("OpenAI");
		const at = recentProviders().get("OpenAI");
		assert.equal(typeof at, "number");
	});

	it("reads a broken record as none, and leaves out entries that are not times", () => {
		store.set("@earendil-works/p4-transcript.model-providers", "{not json");
		assert.equal(recentProviders().size, 0);
		store.set("@earendil-works/p4-transcript.model-providers", JSON.stringify({ OpenAI: 5, Broken: "x" }));
		assert.deepEqual([...recentProviders()], [["OpenAI", 5]]);
	});
});
