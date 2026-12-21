// How a source ranks a label against a query (`rank.ts`): exact, prefix, a word's start, a substring, characters in
// order (closer together higher), else nothing; case and accents folded; an empty query keeps every label; a query of
// punctuation alone matches no label's words; characters outside the Basic Multilingual Plane score on one scale; a
// group's order by score, then label; a source's top 20.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { byRank, prepareLabel, rankLabel, rankPreparedLabel, topItems } from "../rank.ts";

describe("rankLabel", () => {
	it("orders exact, prefix, word start, substring, in order, none", () => {
		assert.equal(rankLabel("release", "Release"), 100);
		assert.equal(rankLabel("rel", "Release checklist"), 80);
		assert.equal(rankLabel("check", "Release checklist"), 60);
		assert.equal(rankLabel("lease", "Release checklist"), 50);
		const fuzzy = rankLabel("rck", "Release checklist");
		assert.ok(fuzzy >= 1 && fuzzy <= 20, `in order: ${fuzzy}`);
		assert.equal(rankLabel("xyz", "Release checklist"), 0);
	});

	it("scores prepared titles and queries exactly like ordinary labels", () => {
		for (const title of ["Café release notes", "Release", "src/app.ts", "a😀xb", "Wait...", "pi"]) {
			const label = prepareLabel(title);
			for (const query of ["", "  ", "Release", " ReL ", "fé", "CAFE no", "rle", "...", "./pi", "src/ap", "😀b"]) {
				assert.equal(
					rankPreparedLabel(prepareLabel(query.trim()), label),
					rankLabel(query, title),
					`${query} in ${title}`,
				);
			}
		}
	});

	it("scores characters closer together higher", () => {
		assert.ok(rankLabel("dpl", "deploy") > rankLabel("dpl", "d is p and then l"));
	});

	it("folds case and accents, and keeps every label for an empty query", () => {
		assert.equal(rankLabel("ARGER", "Ärger"), 100);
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
		assert.equal(rankLabel("😀b", "a😀xb"), 15, "its three units over a span of four");
		assert.equal(rankLabel("ab", "a😀b"), 10, "two units over a span of four");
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
