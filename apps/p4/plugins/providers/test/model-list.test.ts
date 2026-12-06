// The model picker's list (`model-list.ts`; Ramiz's model list tests from p3's max-roam, moved with it): the providers'
// order (the one in use, the recently chosen on this device, the rest nearest first), the groups (each provider thing
// its own, its models by name, a provider offering none left out), the search's matches by rank with `search.ts`'s
// words, and the device's record of the providers chosen (a broken record is none).

import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import { ModelProviderV1, type ProviderId, type ProviderRows } from "@earendil-works/p4/v1";
import { ids } from "@earendil-works/p4/v1/testing";
import { groupedModels, isSearch, providerOrder, rankedModels, recentProviders, usedProvider } from "../model-list.ts";
import { providersPlugin } from "../plugin.ts";

const COST = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 };
const model = (id: string, name: string) => ({
	model: ids.model(id),
	name,
	reasoning: false,
	contextWindow: 1,
	cost: COST,
});
const provider = (id: string): ProviderId => ids.thing(id, ModelProviderV1);

const ANTHROPIC = provider("a");
const OPENAI = provider("o");
const OPENROUTER = provider("r");
const MISTRAL = provider("m");

/** Nearest last, as the hooks answer: OpenRouter is the nearest. */
const ROWS: readonly ProviderRows[] = [
	{
		provider: ANTHROPIC,
		providerName: "Anthropic",
		models: [model("sonnet-5", "Claude Sonnet 5"), model("opus-4-1", "Claude Opus 4.1")],
	},
	{ provider: MISTRAL, providerName: "Mistral", models: [] },
	{ provider: OPENAI, providerName: "OpenAI", models: [model("gpt-5", "GPT-5")] },
	{ provider: OPENROUTER, providerName: "OpenRouter", models: [model("claude-opus", "Anthropic: Claude Opus")] },
];

const NONE: ReadonlyMap<ProviderId, number> = new Map();

describe("providerOrder", () => {
	it("puts the provider in use first, then the recently chosen, then the rest nearest first", () => {
		const recent = new Map([[OPENAI, 20]]);
		assert.deepEqual(
			providerOrder(ROWS, recent, MISTRAL).map((row) => row.provider),
			[MISTRAL, OPENAI, OPENROUTER, ANTHROPIC],
			"in use, then recent, then nearest first",
		);
	});

	it("orders the recently chosen by when, the most recent first", () => {
		const recent = new Map([
			[ANTHROPIC, 30],
			[OPENAI, 20],
			[OPENROUTER, 10],
		]);
		assert.deepEqual(
			providerOrder(ROWS, recent, undefined).map((row) => row.provider),
			[ANTHROPIC, OPENAI, OPENROUTER, MISTRAL],
		);
	});
});

describe("groupedModels", () => {
	it("groups each provider thing apart in the order, its models by name, leaving out a provider offering none", () => {
		const groups = groupedModels(ROWS, NONE, undefined);
		assert.deepEqual(
			groups.map((group) => [group.providerName, group.models.map((each) => each.info.name)]),
			[
				["OpenRouter", ["Anthropic: Claude Opus"]],
				["OpenAI", ["GPT-5"]],
				["Anthropic", ["Claude Opus 4.1", "Claude Sonnet 5"]],
			],
		);
	});

	it("keeps two accounts of one provider apart, each model with its own key", () => {
		const second = provider("a2");
		const rows = [...ROWS, { ...ROWS[0]!, provider: second }];
		const groups = groupedModels(rows, NONE, undefined);
		assert.deepEqual(
			groups.filter((group) => group.providerName === "Anthropic").map((group) => group.provider),
			[second, ANTHROPIC],
		);
		const keys = groups.flatMap((group) => group.models.map((each) => each.key));
		assert.equal(new Set(keys).size, keys.length);
	});
});

describe("rankedModels", () => {
	const groups = groupedModels(ROWS, NONE, ANTHROPIC);
	const ranked = (query: string) => rankedModels(groups, query).map((each) => each.info.model);

	it("searches only a query with a word", () => {
		assert.equal(isSearch("  - "), false);
		assert.equal(isSearch("gpt"), true);
	});

	it("matches words at their start, in the name, the id or the provider", () => {
		assert.deepEqual(ranked("opus 4"), ["opus-4-1"]);
		assert.deepEqual(ranked("pus"), []);
		assert.deepEqual(ranked("openrouter"), ["claude-opus"]);
	});

	it("ranks a name starting with the query, then words of the name, then the provider, then the rest", () => {
		assert.deepEqual(ranked("claude"), ["opus-4-1", "sonnet-5", "claude-opus"]);
		// With OpenRouter's group first, its "Anthropic: Claude Opus" still ranks after the names starting with "claude".
		assert.deepEqual(
			rankedModels(groupedModels(ROWS, NONE, OPENROUTER), "claude").map((each) => each.info.model),
			["opus-4-1", "sonnet-5", "claude-opus"],
			"a name starting with the query first",
		);
		assert.deepEqual(ranked("anthropic"), ["claude-opus", "opus-4-1", "sonnet-5"]);
	});

	it("folds case and accents as names fold", () => {
		assert.deepEqual(ranked("SÖNNET"), ["sonnet-5"]);
	});
});

describe("the providers chosen on this device", () => {
	const RECENT = providersPlugin.id("recent-providers");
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

	it("records when a model of a provider was chosen", () => {
		assert.equal(recentProviders().size, 0);
		usedProvider(OPENAI);
		assert.equal(typeof recentProviders().get(OPENAI), "number");
	});

	it("reads a broken record as none, and leaves out entries that are not times", () => {
		store.set(RECENT, "{not json");
		assert.equal(recentProviders().size, 0);
		store.set(RECENT, JSON.stringify({ [OPENAI]: 5, broken: "x" }));
		assert.deepEqual([...recentProviders()], [[OPENAI, 5]]);
	});
});
