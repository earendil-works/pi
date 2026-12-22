// Model picker and Change model…: folded fields and row identity, provider order, and which matches come first.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import { type ModelInfo, ModelProvider, type ProviderId, type ProviderRows } from "../contract.ts";
import { groupedModels, listedProviders, rankedModels } from "../model-list.ts";

const COST = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 };
const model = (id: string, name: string): ModelInfo => ({
	model: ids.model(id),
	name,
	reasoning: false,
	thinkingLevels: ["off"],
	contextWindow: 1,
	cost: COST,
});
const provider = (id: string): ProviderId => ids.thing(id, ModelProvider);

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
		assert.equal(opus.nameText, "claude opus 4 1");
		assert.equal(opus.idText, "opus 4 1");
		assert.equal(LISTED[3]!.providerText, "openrouter");
	});

	it("keeps two accounts of one provider apart, each headed by its own name, each model with its own key", () => {
		const second = provider("a2");
		const listed = listedProviders([...ROWS, { ...ROWS[0]!, provider: second, name: "Personal Anthropic" }]);
		assert.deepEqual(
			listed.filter((group) => group.models[0]?.info.name === "Claude Opus 4.1").map((group) => group.providerLabel),
			["Anthropic", "Personal Anthropic"],
		);
		assert.equal(listed.at(-1)!.accountText, "personal anthropic");
		assert.equal(listed.at(-1)!.providerText, "anthropic");
		// "snnt" also occurs across "Personal Anthropic"; the model match should win.
		const found = rankedModels(listed, "prsnl/snnt")!;
		assert.equal(found[0]?.info.model, "sonnet-5");
		assert.ok(found.every((row) => row.provider === second));
		assert.deepEqual(
			rankedModels(groupedModels(listed, NONE, second), "anthropic/sonnet")?.map((row) => row.provider),
			[second, ANTHROPIC],
		);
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
	const ranked = (query: string) => rankedModels(groups, query)?.map((each) => each.info.model);

	it("leaves a blank or punctuation-only query grouped", () => {
		assert.equal(ranked(""), undefined);
		assert.equal(ranked(" / ... "), undefined);
	});

	it("matches every term in one field, in any order, but never assembles a term across fields", () => {
		assert.deepEqual(ranked("opus 4"), ["opus-4-1"]);
		assert.deepEqual(ranked("pus"), ["opus-4-1", "claude-opus"]);
		assert.deepEqual(ranked("snnt"), ["sonnet-5"]);
		assert.deepEqual(ranked("snnt/anth"), ["sonnet-5"]);
		assert.deepEqual(ranked("anth snnt"), ["sonnet-5"]);
		assert.deepEqual(ranked("snnt openai"), []);
		assert.deepEqual(ranked("anthsnnt"), []);
		assert.deepEqual(ranked("openrouter"), ["claude-opus"]);
	});

	it("prefers a display name starting with the query, or the provider named over a proxy", () => {
		assert.deepEqual(ranked("claude"), ["opus-4-1", "sonnet-5", "claude-opus"]);
		// With OpenRouter's group first, its "Anthropic: Claude Opus" still ranks after the names starting with "claude".
		assert.deepEqual(
			rankedModels(groupedModels(LISTED, NONE, OPENROUTER), "claude")?.map((each) => each.info.model),
			["opus-4-1", "sonnet-5", "claude-opus"],
			"a name starting with the query first",
		);
		assert.deepEqual(ranked("anthropic"), ["opus-4-1", "sonnet-5", "claude-opus"]);
		assert.equal(ranked("anthropic/claude-opus")?.[0], "opus-4-1");
		assert.deepEqual(ranked("large"), ["large"]);
		assert.deepEqual(ranked("gpt 5"), ["gpt-5"]);
	});

	it("keeps version digits together and finds the model with the version on either side", () => {
		const versions = listedProviders([
			{
				...ROWS[0]!,
				models: [
					model("claude-opus-4-5", "Claude Opus 4.5"),
					model("claude-opus-4-6", "Claude Opus 4.6"),
					model("claude-opus-5-5", "Claude Opus 5.5"),
					model("claude-sonnet-4-6", "Claude Sonnet 4.6"),
					model("gpt-5.2-codex", "Code"),
				],
			},
		]);
		const idsFor = (query: string) => rankedModels(versions, query)?.map((each) => each.info.model);
		assert.deepEqual(idsFor("opus 5.5"), ["claude-opus-5-5"]);
		assert.deepEqual(idsFor("opus46"), ["claude-opus-4-6"]);
		assert.deepEqual(idsFor("46opus"), ["claude-opus-4-6"]);
		assert.deepEqual(idsFor("gpt52"), ["gpt-5.2-codex"]);
		assert.deepEqual(idsFor("codex52"), ["gpt-5.2-codex"]);
		assert.deepEqual(idsFor("52codex"), ["gpt-5.2-codex"]);
	});

	it("prefers the model word before version digits to letters scattered across a namespaced id", () => {
		const router = listedProviders([
			{
				...ROWS[4]!,
				models: [
					model("anthropic/claude-sonnet-4.6", "Anthropic: Claude Sonnet 4.6"),
					model("anthropic/claude-opus-4.6", "Anthropic: Claude Opus 4.6"),
				],
			},
		]);
		for (const query of ["openrouter/opus46", "opus46", "46opus"])
			assert.equal(rankedModels(router, query)?.[0]?.info.model, "anthropic/claude-opus-4.6", query);
		assert.equal(rankedModels(router, "snnt46")?.[0]?.info.model, "anthropic/claude-sonnet-4.6");
	});

	it("ranks literal matches ahead of scattered ones without hiding shorthand matches", () => {
		const mixed = listedProviders([
			{
				...ROWS[1]!,
				models: [model("glm-5.3:batch", "GLM"), model("ministral-3b", "Ministral 3B")],
			},
		]);
		assert.deepEqual(
			rankedModels(mixed, "3b")?.map((each) => each.info.model),
			["ministral-3b", "glm-5.3:batch"],
		);
	});

	it("among equal matches keeps the groups' order, then the name", () => {
		assert.deepEqual(ranked("c"), ["opus-4-1", "sonnet-5", "claude-opus"], "equal ranks in the groups' order");
	});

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
		assert.equal(rankedModels(counted, "claude")?.length, 3);
		assert.equal(rankedModels(counted, "snnt")?.length, 1);
		assert.equal(reads, 0, "a search read no model's name or id");
	});

	it("folds case and accents as names fold", () => {
		assert.deepEqual(ranked("SÖNNET"), ["sonnet-5"]);
	});
});
