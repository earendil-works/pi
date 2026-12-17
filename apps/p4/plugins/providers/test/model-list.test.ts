// The model picker's list (`model-list.ts`; Ramiz's model list tests from p3's max-roam, moved with it): the listed
// providers (each provider thing its own, its models by name with their labels folded once, a provider offering none
// left out, a model keeping its listed object while its row stays), the groups' order (the one in use, the recently
// chosen on this device, the rest nearest first), the search's matches by `search.ts`'s score (only the good ones
// kept), equal scores by the shorter name, then the groups' order, then the newest, and no model folded again while
// searching.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { foldedLabel } from "@earendil-works/p4/v1/mentions";
import { ids } from "@earendil-works/p4/v1/testing";
import { ModelProviderV2, type ProviderId, type ProviderRows } from "../contract.ts";
import { groupedModels, listedProviders, newestFirst, rankedModels } from "../model-list.ts";
import { modelLabels } from "../search.ts";

const COST = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 };
const model = (id: string, name: string) => ({
	model: ids.model(id),
	name,
	reasoning: false,
	contextWindow: 1,
	cost: COST,
});
const provider = (id: string): ProviderId => ids.thing(id, ModelProviderV2);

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

	it("folds each name and id once, as the search does", () => {
		const opus = LISTED[0]!.models[0]!;
		assert.deepEqual(opus.labels, modelLabels({ name: "Claude Opus 4.1", model: ids.model("opus-4-1") }));
		assert.deepEqual(LISTED[3]!.providerLabels, [foldedLabel("OpenRouter")]);
	});

	it("keeps two accounts of one provider apart, each headed by its own name, each model with its own key", () => {
		const second = provider("a2");
		const listed = listedProviders([...ROWS, { ...ROWS[0]!, provider: second, name: "Personal Anthropic" }]);
		assert.deepEqual(
			listed.filter((group) => group.models[0]?.info.name === "Claude Opus 4.1").map((group) => group.providerLabel),
			["Anthropic", "Personal Anthropic"],
		);
		// Its labels: its own name and its pi-ai provider's, so "anthropic" finds it too.
		assert.deepEqual(listed.at(-1)!.providerLabels, [foldedLabel("Personal Anthropic"), foldedLabel("Anthropic")]);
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

	it("keeps each group's models, folded labels and keys as listed: an order changes nothing else", () => {
		const groups = groupedModels(LISTED, NONE, ANTHROPIC);
		assert.equal(groups[0], LISTED[0]);
	});
});

describe("rankedModels", () => {
	const groups = groupedModels(LISTED, NONE, ANTHROPIC);
	const ranked = (query: string, from = groups) => rankedModels(from, query).map((each) => each.info.model);

	it("matches words at their start, in the name, the id or the provider", () => {
		assert.deepEqual(ranked("opus 4"), ["opus-4-1"]);
		assert.deepEqual(ranked("openrouter"), ["claude-opus"]);
		assert.deepEqual(ranked("large"), ["large"]);
		assert.deepEqual(ranked("gpt 5"), ["gpt-5"]);
	});

	it("matches a word typed without its separators, and letters left out", () => {
		assert.deepEqual(ranked("opus41"), ["opus-4-1"], "a word and a version");
		assert.deepEqual(ranked("gpt5"), ["gpt-5"]);
		assert.deepEqual(ranked("sonet"), ["sonnet-5"], "a letter left out");
	});

	it("narrows by the provider's name as a word, the model by another", () => {
		assert.deepEqual(ranked("anth opus"), ["opus-4-1", "claude-opus"], "Anthropic's, then the name holding it");
		assert.deepEqual(ranked("mistral"), ["large"]);
	});

	it("ranks by score: a name starting with the query above one holding its words, however long", () => {
		const rows: readonly ProviderRows[] = [
			{
				provider: ANTHROPIC,
				name: "Anthropic",
				providerName: "Anthropic",
				models: [model("mini-opus", "Mini Opus"), model("opus-mini", "Opus Mini With A Long Name")],
			},
		];
		assert.deepEqual(
			rankedModels(listedProviders(rows), "opus mini").map((each) => each.info.model),
			["opus-mini", "mini-opus"],
			"a name starting with the query first",
		);
	});

	it("among equal scores puts the shorter name first, then the groups' order, then the newest", () => {
		const rows: readonly ProviderRows[] = [
			{
				provider: ANTHROPIC,
				name: "Anthropic",
				providerName: "Anthropic",
				models: [
					model("opus-4-5", "Claude Opus 4.5"),
					model("opus-4-5-20251101", "Claude Opus 4.5 (20251101)"),
					model("opus-4-7", "Claude Opus 4.7"),
				],
			},
			{ provider: OPENAI, name: "Copilot", providerName: "Copilot", models: [model("opus-4-7", "Claude Opus 4.7")] },
		];
		const listed = listedProviders(rows);
		assert.deepEqual(
			rankedModels(groupedModels(listed, NONE, OPENAI), "opus").map((each) => each.key),
			[`${OPENAI}\nopus-4-7`, `${ANTHROPIC}\nopus-4-7`, `${ANTHROPIC}\nopus-4-5`, `${ANTHROPIC}\nopus-4-5-20251101`],
			"the provider in use first among equals, the newest next, the dated name last",
		);
	});

	it("keeps only the good matches: letters strewn are left out once a word matches", () => {
		// "lar" starts "Large"; its letters are also in order in "Claude Sonnet 5"'s "cLAude sonnet" and the like.
		assert.deepEqual(ranked("lar"), ["large"]);
		assert.deepEqual(ranked("xq"), []);
	});

	// ERNDL-1545 round 1 (Opus S3, Astra's should): each keystroke folded every model's name and id again.
	it("folds no model's name or id while searching: only the query is new", () => {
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
		assert.equal(rankedModels(counted, "claude o").length, 2);
		assert.equal(reads, 0, "a search read no model's name or id");
	});

	it("folds case and accents as names fold", () => {
		assert.deepEqual(ranked("SÖNNET"), ["sonnet-5"]);
	});
});

describe("newestFirst", () => {
	it("puts the higher version first, numbers as numbers, other names by name", () => {
		assert.deepEqual(
			[
				"GPT Mini",
				"Claude Opus 4.5 (20251101)",
				"Claude Opus 4.9",
				"GPT Five",
				"Claude Opus 4.5",
				"Claude Opus 5",
				"Claude Opus 4.10",
				"Claude Opus 5.5",
			].sort(newestFirst),
			[
				"Claude Opus 5.5",
				"Claude Opus 5",
				"Claude Opus 4.10",
				"Claude Opus 4.9",
				"Claude Opus 4.5",
				"Claude Opus 4.5 (20251101)",
				"GPT Five",
				"GPT Mini",
			],
		);
	});
});
