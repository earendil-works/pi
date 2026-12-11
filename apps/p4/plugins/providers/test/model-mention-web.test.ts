// The model choice's `@` sources on the page (`model-mention-web.ts`), as pure matching: a typed query matches a model
// by its name, its id, or its provider's name with its name, each by a word, a prefix or a substring, never by letters
// merely in order; it is labelled by its name with its provider's name as the hint, and names its provider thing and
// its id; the same model id of two providers is two items; the best 20 by score, the newest first among equal matches.
// A bare query lists every model in the picker's order (the nearest provider first, its models by name), the first
// 20. Two logins of one provider: each model hinted by its login's own name, found by it and by the provider's. A
// thinking level matches by its label (`thinking <level>`), a bare query lists every one, in Durable's order among
// equal matches. On a page, phone and desktop: a bare `@` lists models and levels; `@` and a model's name lists
// the models the session's agents may use, a pick is a chip the check finds readable, and the sent message shows it as
// a model mention; a thinking level likewise. A model's chip opens its provider's Settings face at the composer's
// place. Skipped without `P4_BROWSER_TESTS=1` and `CHROMIUM_BIN`.

import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/p4/v1";
import { THINKING_LEVELS } from "@earendil-works/p4/v1/harness";
import { BROWSER_SKIP, ids, testModelProvider } from "@earendil-works/p4/v1/testing";
import { byRank } from "@earendil-works/p4/v1/web/mentions";
import { closing, MENTION_LOOKS, type MentionsWorld, mentionsWorld, pick } from "../../../test/mentions-world.ts";
import { PlanMention } from "../../../test/plugins/mention-probe/contract.ts";
import type { ModelInfo, ProviderRows } from "../contract.ts";
import { ModelMention, ThinkingMention } from "../model-mention.ts";
import { matchingLevels, matchingModels, openProvider } from "../model-mention-web.ts";

const COST = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 };

/** A model's summary named `name`, its id `model`. */
const info = (model: string, name: string): ModelInfo => ({
	model: ids.model(model),
	name,
	reasoning: false,
	contextWindow: 200_000,
	cost: COST,
});

const ANTHROPIC = ids.thing("p1");
const OTHER = ids.thing("p2");

const ROWS: readonly ProviderRows[] = [
	{
		provider: ANTHROPIC as ProviderRows["provider"],
		name: "Anthropic",
		providerName: "Anthropic",
		models: [info("claude-opus-4-5", "Claude Opus 4.5"), info("claude-haiku-4-5", "Claude Haiku 4.5")],
	},
	{
		provider: OTHER as ProviderRows["provider"],
		name: "Gateway",
		providerName: "Gateway",
		models: [info("claude-opus-4-5", "Claude Opus 4.5")],
	},
];

describe("the models source", () => {
	it("matches by name, id or provider, labelled by name with the provider as hint, naming provider and id", () => {
		const opus = matchingModels(ROWS, "opus");
		assert.deepEqual(
			opus.map(({ label, hint, subject }) => [label, hint, subject.provider, subject.model]),
			[
				["Claude Opus 4.5", "Anthropic", ANTHROPIC, "claude-opus-4-5"],
				["Claude Opus 4.5", "Gateway", OTHER, "claude-opus-4-5"],
			],
		);
		assert.notEqual(opus[0]!.key, opus[1]!.key, "one model id of two providers is two items");
		assert.deepEqual(
			matchingModels(ROWS, "claude-haiku").map(({ label }) => label),
			["Claude Haiku 4.5"],
			"an id matches",
		);
		assert.deepEqual(
			matchingModels(ROWS, "anthropic haiku").map(({ label }) => label),
			["Claude Haiku 4.5"],
			"the provider's name with the model's name matches",
		);
	});

	it("lists the newest first among equal matches, as the group shows them", () => {
		const versions = ["4.5", "4.5 (latest)", "4.6", "4.7", "4.8", "5", "5.5"];
		const many: ProviderRows[] = [
			{
				provider: ANTHROPIC as ProviderRows["provider"],
				name: "Anthropic",
				providerName: "Anthropic",
				models: versions.map((version) => info(`opus-${version}`, `Claude Opus ${version}`)),
			},
		];
		// The suggestions' group orders by score, then label, and shows its first five (three on a phone).
		const shown = [...matchingModels(many, "opus")].sort(byRank).slice(0, 3);
		assert.deepEqual(
			shown.map(({ label }) => label),
			["Claude Opus 5.5", "Claude Opus 5", "Claude Opus 4.8"],
			"the newest models first",
		);
	});

	it("leaves out letters merely in order", () => {
		// `c`, `o`, `s` appear in order in "Claude Opus", in no word, prefix or substring.
		assert.deepEqual(matchingModels(ROWS, "cos"), [], "letters merely in order are left out");
	});

	it("lists every model for a bare query, in the picker's order: the nearest provider first, its models by name", () => {
		for (const query of ["", "  "]) {
			const every = [...matchingModels(ROWS, query)].sort(byRank);
			assert.deepEqual(
				every.map(({ label, subject }) => [label, subject.provider]),
				[
					["Claude Opus 4.5", OTHER],
					["Claude Haiku 4.5", ANTHROPIC],
					["Claude Opus 4.5", ANTHROPIC],
				],
				"the group shows them in the picker's order",
			);
		}
	});

	it("lists the first 20 models for a bare query", () => {
		const many: ProviderRows[] = [
			{
				provider: ANTHROPIC as ProviderRows["provider"],
				name: "Anthropic",
				providerName: "Anthropic",
				models: Array.from({ length: 30 }, (_, at) => info(`m${at}`, `Model ${String(at).padStart(2, "0")}`)),
			},
		];
		const every = matchingModels(many, "");
		assert.deepEqual(
			every.map(({ label }) => label),
			Array.from({ length: 20 }, (_, at) => `Model ${String(at).padStart(2, "0")}`),
		);
	});

	it("reports the best 20 by score", () => {
		const many: ProviderRows[] = [
			{
				provider: ANTHROPIC as ProviderRows["provider"],
				name: "Anthropic",
				providerName: "Anthropic",
				models: Array.from({ length: 30 }, (_, at) => info(`m${at}`, `Model ${at}`)),
			},
		];
		const found = matchingModels(many, "model");
		assert.equal(found.length, 20);
		assert.ok(found.every(({ score }, at) => at === 0 || found[at - 1]!.score >= score));
	});
});

describe("two logins of one provider", () => {
	it("hint each model with its login's own name, found by it and by the provider's", () => {
		const personal = ids.thing("p3") as ProviderRows["provider"];
		const rows: readonly ProviderRows[] = [
			{ ...ROWS[0]!, name: "Radius models", providerName: "Radius" },
			{ ...ROWS[0]!, provider: personal, name: "Personal Radius", providerName: "Radius" },
		];
		const hints = (items: readonly { readonly hint?: string }[]) => [...new Set(items.map(({ hint }) => hint))];
		assert.deepEqual(hints(matchingModels(rows, "")), ["Personal Radius", "Radius models"]);
		assert.deepEqual(hints(matchingModels(rows, "personal opus")), ["Personal Radius"]);
		assert.deepEqual(hints(matchingModels(rows, "radius opus")).sort(), ["Personal Radius", "Radius models"]);
	});
});

describe("a model's chip", () => {
	it("opens its provider's Settings face, seen from the composer's place", () => {
		const subject = { provider: ANTHROPIC as ProviderRows["provider"], model: ids.model("claude-opus-4-5") };
		const where = { workspace: ids.workspace("webshop"), session: ids.session("s1") };
		assert.deepEqual(openProvider(subject, "Claude Opus 4.5", where), {
			kind: "target",
			target: { kind: "thing", workspace: where.workspace, thing: ANTHROPIC },
			face: { kind: "settings" },
		});
	});
});

describe("the thinking levels source", () => {
	it("matches by the label, in Durable's order among equal matches; every level for a bare query", () => {
		// As the group shows them: by score, then by label.
		assert.deepEqual(
			[...matchingLevels("thinking")].sort(byRank).map(({ label }) => label),
			THINKING_LEVELS.map((level) => `thinking ${level}`),
			"equal matches in Durable's order",
		);
		assert.deepEqual(
			matchingLevels("high").map(({ subject }) => subject.level),
			["high", "xhigh"],
		);
		assert.deepEqual(
			[...matchingLevels("")].sort(byRank).map(({ subject }) => subject.level),
			[...THINKING_LEVELS],
			"a bare query lists every level, in Durable's order",
		);
	});
});

describe("model mentions on a page", { skip: BROWSER_SKIP }, () => {
	for (const look of MENTION_LOOKS) {
		describe(`${look.name}, ${look.scheme}`, () => {
			let w: MentionsWorld;
			beforeEach(async () => {
				w = await mentionsWorld(look);
				const { page, team } = w.world;
				// Made by server code in the session's parent: the session's agents may use its faux models.
				await testModelProvider(page.server, { workspace: team, by: page.as }, context);
			});
			afterEach(() => closing(w));

			it("a bare @ lists the models and the thinking levels", async () => {
				await w.show();
				await w.world.page.browser.type("[data-message]", "@");
				const listed = (label: string) =>
					`[data-suggestions]:not([data-stale]) [data-suggestion=${JSON.stringify(label)}]`;
				await w.world.shows(listed("faux-1"));
				await w.world.shows(listed("thinking off"));
			});

			it("a picked model and thinking level are readable chips, sent as their mentions", async () => {
				const browser = w.world.page.browser;
				await w.show();
				await browser.type("[data-message]", "use @faux-1");
				await pick(w.world, "faux-1");
				await browser.call("Input.insertText", { text: "with @hig" });
				await pick(w.world, "thinking high");
				await browser.call("Input.insertText", { text: "not @secret" });
				await pick(w.world, "Secret plan");
				// The answer that marks the secret plan covers both chips before it: neither is marked.
				await w.world.shows("[data-message] [data-mention-unavailable]");
				assert.deepEqual(
					await browser.evaluate<string[]>(
						`[...document.querySelectorAll("[data-message] [data-mention-unavailable]")].map((chip) => chip.dataset.mentionType)`,
					),
					[PlanMention.name],
				);
				await browser.click("[data-composer-send]");
				const sent = (type: string) => `[data-transcript-user] [data-mention-type=${JSON.stringify(type)}]`;
				await w.world.shows(sent(ModelMention.name));
				await w.world.shows(sent(ThinkingMention.name));
				assert.equal(await browser.text(sent(ModelMention.name)), "@faux-1");
				assert.equal(await browser.text(sent(ThinkingMention.name)), "@thinking high");
			});
		});
	}
});
