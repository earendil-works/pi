// How a source ranks a label against a query (`rank.ts`): exact, prefix, a word's start, pieces starting words one
// after another, a substring, characters in order (at word starts and side by side higher, the best of every way they
// land), else nothing; every word of the query matching; context labels narrowing by a word or named whole, never
// matching the whole query as the item; of several labels the best; a label folded once ranking as its text; case and
// accents folded; an empty query keeps every label; a query of punctuation alone matches no label's words; characters
// outside the Basic Multilingual Plane score on one scale; a group's order by score, then label; a source's top 20.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { byRank, foldedLabel, rankLabel, topItems } from "../rank.ts";

describe("rankLabel", () => {
	it("orders exact, prefix, word start, pieces of words, substring, in order, none", () => {
		assert.equal(rankLabel("release", "Release"), 100);
		assert.equal(rankLabel("rel", "Release checklist"), 80);
		assert.equal(rankLabel("check", "Release checklist"), 60);
		assert.equal(rankLabel("rc", "Release checklist"), 55);
		assert.equal(rankLabel("lease", "Release checklist"), 50);
		const fuzzy = rankLabel("rlck", "Release checklist");
		assert.ok(fuzzy >= 1 && fuzzy <= 40, `in order: ${fuzzy}`);
		assert.equal(rankLabel("xyz", "Release checklist"), 0);
	});

	it("matches only when every word of the query matches", () => {
		assert.equal(rankLabel("check xyz", "Release checklist"), 0, "a word matching nowhere: no match");
		assert.equal(rankLabel("check rel", "Release checklist"), 60, "in any order");
	});

	it("scores characters closer together higher", () => {
		assert.ok(rankLabel("dpl", "deploy") > rankLabel("dpl", "d is p and then l"));
	});

	it("folds case and accents, and keeps every label for an empty query", () => {
		assert.equal(rankLabel("ARGER", "Ärger"), 100, "case and accents folded");
		assert.equal(rankLabel("  ", "anything"), 1);
	});

	// Astra, ERNDL-1496 review round 1 (nit): "..." matched every label at 60, as a query of no words.
	it("matches a query of punctuation alone only where the label has it", () => {
		assert.equal(rankLabel("...", "Release checklist"), 0, "no words: no word match");
		assert.equal(rankLabel("...", "Wait..."), 50);
	});

	// Astra, ERNDL-1496 review round 1 (nit): the fuzzy width mixed UTF-16 lengths with character places.
	it("scores characters outside the Basic Multilingual Plane on the same scale", () => {
		assert.equal(rankLabel("😀", "a😀b"), 50);
		assert.equal(rankLabel("😀b", "a😀xb"), rankLabel("ob", "aoxb"), "an emoji counts as one character, as a letter");
		assert.equal(rankLabel("😀b", "a😀xb"), 12);
	});
});

describe("pieces starting words", () => {
	it("match a query word typed without its words' separators", () => {
		assert.equal(rankLabel("ns", "New Session"), 55, "the words' first letters");
		assert.equal(rankLabel("gpt5", "GPT-5.1 Codex"), 55, "a word and a number");
		assert.equal(rankLabel("opus47", "Claude Opus 4.7"), 55, "a word and a version");
		assert.equal(rankLabel("sonnet45", "claude-sonnet-4-5"), 55);
	});

	it("take words one after another only", () => {
		const scattered = rankLabel("nw", "New Session in Worktree");
		assert.ok(scattered < 50, `"in" and "Session" between them: letters in order, ${scattered}`);
	});

	it("cost the word's length per label word, never the ways it cuts", () => {
		// 2^40 ways to cut forty a's over words of "aa"; one pass finds there is none ending at the last word.
		const label = `${Array.from({ length: 40 }, () => "aa").join(" ")} b`;
		assert.equal(rankLabel(`${"a".repeat(60)}c`, label), 0);
	});

	it("rank below a query whose words each start a word", () => {
		assert.ok(rankLabel("cl op", "Claude Opus") > rankLabel("cl op", "Chat Latest Opera"));
	});
});

describe("characters in order", () => {
	it("score where they land best, not where they are first found", () => {
		// The first a, u, d, o, p are scattered over "axuxdxoxp"; "aud" and "op" sit side by side in the words after it.
		assert.equal(
			rankLabel("audop", "axuxdxoxp claude opus"),
			rankLabel("audop", "claude opus"),
			"as without the scatter",
		);
	});

	it("score a typo well above letters strewn over a long label", () => {
		const typo = rankLabel("sonet", "Claude Sonnet 4.5");
		const strewn = rankLabel("sonet", "amazon.nova-pro-v1 premier extra");
		assert.ok(typo >= 30, `a letter left out: ${typo}`);
		assert.ok(typo > strewn + 10, `${typo} against ${strewn}`);
	});

	it("score a word's start higher than its middle", () => {
		assert.ok(rankLabel("ns", "Next Steps") > rankLabel("ns", "Settings"));
		assert.ok(rankLabel("thnk", "Thinking level") > rankLabel("thnk", "path to the link"));
	});

	it("keep the query's punctuation: a dotted name finds dotted labels", () => {
		assert.ok(rankLabel(".e", "a.env") > 0);
		assert.equal(rankLabel(".e", "README.md"), 0);
	});
});

describe("context labels", () => {
	const opus = ["Claude Opus 4.5", "claude-opus-4-5"];
	const ranked = (query: string, context = ["Anthropic"]) => rankLabel(query, opus, context);

	it("match a word of the query, never the whole query as the item", () => {
		assert.equal(ranked("anth opus"), 60, "the provider by a word, the model by another");
		assert.equal(ranked("anthropic"), 80, "named whole: as a prefix of the item's own label");
		assert.equal(ranked("anthropic", []), 0, "without it: no match");
		assert.ok(ranked("or opus", ["OpenRouter"]) > 0, "letters in order in a context too");
	});

	it("never make the item's own label a path", () => {
		assert.equal(rankLabel("a/b", "ab", ["a/b"]), 0, "a context is no path");
	});
});

describe("folded labels", () => {
	it("rank as the labels they were folded from, alone and among others", () => {
		for (const [query, label] of [
			["ns", "New Session"],
			["Ärger", "ARGER"],
			["sonet", "Claude Sonnet"],
		] as const) {
			assert.equal(rankLabel(query, foldedLabel(label)), rankLabel(query, label), query);
			assert.equal(rankLabel(query, ["x", foldedLabel(label)]), rankLabel(query, ["x", label]), query);
		}
	});
});

// Astra, ERNDL-710 path completion review: at `@./pi` the agent matched the path's last name and came first.
describe("a path-shaped query", () => {
	it("matches only labels that are paths", () => {
		assert.equal(rankLabel("./pi", "pi"), 0, "a name is no step of a path");
		assert.ok(rankLabel("src/ap", "src/app.ts") > 0);
	});
});

describe("a group's order", () => {
	it("is by score, then label; a source reports its top 20", () => {
		const item = (label: string, score: number) => ({ key: label, subject: null, label, score });
		const items = [item("b", 50), item("a", 50), item("c", 80)];
		assert.deepEqual(
			[...items].sort(byRank).map(({ label }) => label),
			["c", "a", "b"],
		);
		const many = Array.from({ length: 30 }, (_, index) => item(`n${String(index).padStart(2, "0")}`, index));
		const top = topItems(many);
		assert.equal(top.length, 20);
		assert.equal(top[0]!.label, "n29");
	});
});
