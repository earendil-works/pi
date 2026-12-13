// The model picker's list (`model-list.ts`; Ramiz's model list tests from p3's max-roam, moved with it): the listed
// providers (each provider thing its own, its models by name with their words folded once, a provider offering none
// left out, a model keeping its listed object while its row stays), the groups' order (the one in use, the recently
// chosen on this device, the rest nearest first), the
// search's matches by rank with `search.ts`'s rule, equal ranks in the groups' order, no model folded again while
// searching, and the device's record of the providers chosen (a broken record is none).

import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import { ids } from "@earendil-works/p4/v1/testing";
import { ModelProviderV1, type ProviderId, type ProviderRows } from "../contract.ts";
import { groupedModels, listedProviders, rankedModels, recentProviders, usedProvider } from "../model-list.ts";
import { providersPlugin } from "../plugin.ts";
import { searchWords } from "../search.ts";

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
const EMPTY = provider("e");

/** Nearest last, as the hooks answer: OpenRouter is the nearest; one provider offers no model. */
const ROWS: readonly ProviderRows[] = [
	{
		provider: ANTHROPIC,
		name: "Anthropic",
		providerName: "Anthropic",
		models: [model("sonnet-5", "Claude Sonnet 5"), model("opus-4-1", "Claude Opus 4.1")],
	},
	{ provider: MISTRAL, name: "Mistral", providerName: "Mistral", models: [model("large", "Mistral Large")] },
	{ provider: EMPTY, name: "Empty", providerName: "Empty", models: [] },
	{ provider: OPENAI, name: "OpenAI", providerName: "OpenAI", models: [model("gpt-5", "GPT-5")] },
	{
		provider: OPENROUTER,
		name: "OpenRouter",
		providerName: "OpenRouter",
		models: [model("claude-opus", "Anthropic: Claude Opus")],
	},
];

const LISTED = listedProviders(ROWS);
const NONE: ReadonlyMap<ProviderId, number> = new Map();

describe("listedProviders", () => {
	it("lists each provider thing apart in the rows' order, its models by name, leaving out a provider offering none", () => {
		assert.deepEqual(
			LISTED.map((group) => [group.providerLabel, group.models.map((each) => each.info.name)]),
			[
				["Anthropic", ["Claude Opus 4.1", "Claude Sonnet 5"]],
				["Mistral", ["Mistral Large"]],
				["OpenAI", ["GPT-5"]],
				["OpenRouter", ["Anthropic: Claude Opus"]],
			],
		);
	});

	it("folds each name's and id's words once, as the search does", () => {
		const opus = LISTED[0]!.models[0]!;
		assert.deepEqual(opus.nameWords, searchWords("Claude Opus 4.1"));
		assert.deepEqual(opus.idWords, searchWords("opus-4-1"));
		assert.deepEqual(LISTED[3]!.providerWords, ["openrouter"]);
	});

	it("keeps two accounts of one provider apart, each headed by its own name, each model with its own key", () => {
		const second = provider("a2");
		const listed = listedProviders([...ROWS, { ...ROWS[0]!, provider: second, name: "Personal Anthropic" }]);
		assert.deepEqual(
			listed.filter((group) => group.models[0]?.info.name === "Claude Opus 4.1").map((group) => group.providerLabel),
			["Anthropic", "Personal Anthropic"],
		);
		// Its words: its own name's and its pi-ai provider's, so "anthropic" finds it too.
		assert.deepEqual(listed.at(-1)!.providerWords, ["personal", "anthropic"]);
		const keys = listed.flatMap((group) => group.models.map((each) => each.key));
		assert.equal(new Set(keys).size, keys.length);
	});

	it("keeps each model's listed object while its row (the list keeps an unchanged one) and its provider's name stay", () => {
		const opus = LISTED[0]!.models[0]!;
		const again = listedProviders(
			ROWS.map((row) => ({ ...row })),
			LISTED,
		);
		assert.deepEqual(
			again.flatMap((group) =>
				group.models.filter((each, at) => each !== LISTED.find((g) => g.provider === group.provider)!.models[at]),
			),
			[],
			"every model kept",
		);
		const [first, ...rest] = ROWS[0]!.models;
		const changed = listedProviders(
			[{ ...ROWS[0]!, models: [{ ...first!, name: `${first!.name} (new)` }, ...rest] }],
			LISTED,
		);
		assert.notEqual(
			changed[0]!.models.find((each) => each.info.model === first!.model),
			LISTED[0]!.models.find((each) => each.info.model === first!.model),
			"a model with a new row listed anew",
		);
		assert.ok(
			rest.every((info) =>
				changed[0]!.models.some((each) => each.info === info && LISTED[0]!.models.includes(each)),
			),
			"the others kept",
		);
		const relabelled = listedProviders([{ ...ROWS[0]!, name: "Work Anthropic" }], LISTED);
		assert.notEqual(relabelled[0]!.models[0], opus, "a provider renamed lists its models anew");
	});
});

describe("groupedModels", () => {
	it("puts the provider in use first, then the recently chosen, then the rest nearest first", () => {
		const recent = new Map([[OPENAI, 20]]);
		assert.deepEqual(
			groupedModels(LISTED, recent, MISTRAL).map((group) => group.provider),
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
			groupedModels(LISTED, recent, undefined).map((group) => group.provider),
			[ANTHROPIC, OPENAI, OPENROUTER, MISTRAL],
		);
	});

	it("keeps each group's models, folded words and keys as listed: an order changes nothing else", () => {
		const groups = groupedModels(LISTED, NONE, ANTHROPIC);
		assert.equal(groups[0], LISTED[0]);
	});
});

describe("rankedModels", () => {
	const groups = groupedModels(LISTED, NONE, ANTHROPIC);
	const ranked = (query: string) => rankedModels(groups, searchWords(query)).map((each) => each.info.model);

	it("matches words at their start, in the name, the id or the provider", () => {
		assert.deepEqual(ranked("opus 4"), ["opus-4-1"]);
		assert.deepEqual(ranked("pus"), []);
		assert.deepEqual(ranked("openrouter"), ["claude-opus"]);
	});

	it("ranks a name starting with the query, then words of the name, then the provider, then the rest", () => {
		assert.deepEqual(ranked("claude"), ["opus-4-1", "sonnet-5", "claude-opus"]);
		// With OpenRouter's group first, its "Anthropic: Claude Opus" still ranks after the names starting with "claude".
		assert.deepEqual(
			rankedModels(groupedModels(LISTED, NONE, OPENROUTER), searchWords("claude")).map((each) => each.info.model),
			["opus-4-1", "sonnet-5", "claude-opus"],
			"a name starting with the query first",
		);
		assert.deepEqual(ranked("anthropic"), ["claude-opus", "opus-4-1", "sonnet-5"]);
		// Matched by the id alone: the last rank.
		assert.deepEqual(ranked("large"), ["large"]);
		assert.deepEqual(ranked("gpt 5"), ["gpt-5"]);
	});

	it("among equal matches keeps the groups' order, then the name", () => {
		assert.deepEqual(ranked("c"), ["opus-4-1", "sonnet-5", "claude-opus"], "equal ranks in the groups' order");
	});

	// ERNDL-1545 round 1 (Opus S3, Astra's should): each keystroke folded every model's name and id again.
	it("folds no model's name or id while searching: only the query's words are new", () => {
		let reads = 0;
		const counted = groups.map((group) => ({
			...group,
			models: group.models.map((each) => ({
				...each,
				get info() {
					reads++;
					return each.info;
				},
			})),
		}));
		assert.equal(rankedModels(counted, searchWords("claude")).length, 3);
		assert.equal(reads, 0, "a search read no model's name or id");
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
