// Names folded and searched (`fold.ts`): folded is decomposed, marks dropped, lower case, the same string when nothing
// changes; a search's folded words each start a word of the name; the page's rule over whole lists (`compareNames`,
// `matchesWords`) is the same fold and word rule, its folded names kept per row object only while the row lives.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { ids } from "@earendil-works/p4/v1/testing";
import { collected } from "../../../test/until.ts";
import { compareNames, foldName, matches, matchesWords, wordsOf } from "../fold.ts";

describe("a name folded and searched", () => {
	it("folds case and accents, and gives the name itself when nothing changes", () => {
		assert.deepEqual(["Zebra", "Ärger", "apple"].map(foldName), ["zebra", "arger", "apple"]);
		const plain = "already plain";
		assert.equal(foldName(plain), plain);
		assert.deepEqual(["Zebra", "apple", "Arm", "Ärger"].map(foldName).sort(), ["apple", "arger", "arm", "zebra"]);
	});

	it("matches when each of the search's words starts a word of the name", () => {
		assert.deepEqual(wordsOf("Ärger  Box-2"), ["arger", "box", "2"]);
		assert.equal(matches("This device", ["dev"]), true);
		assert.equal(matches("This device", ["vice"]), false);
		assert.equal(matches("Cloud box", ["bo", "cl"]), true);
		assert.equal(matches("Leo's Wish list", wordsOf("li wi")), true);
		assert.equal(matches("anything", []), true);
	});
});

describe("the page's name rule", () => {
	// Names with accents, case and several words: what the server folds and searches.
	const NAMES = ["Ärger", "apple", "Zebra", "Leo's Wish list", "Wild lilies", "Ölbild", "arm"];

	it("compareNames orders by the folded name, as the server's lists did, the id breaking ties", () => {
		const rows = NAMES.map((name, i) => ({ thing: ids.thing(`r${i}`), name }));
		const sorted = [...rows].sort(compareNames).map(({ name }) => name);
		const server = [...NAMES].sort((a, b) => (foldName(a) < foldName(b) ? -1 : foldName(a) > foldName(b) ? 1 : 0));
		assert.deepEqual(sorted, server);
		assert.deepEqual(
			[
				{ thing: ids.thing("b"), name: "Same" },
				{ thing: ids.thing("a"), name: "same" },
			]
				.sort(compareNames)
				.map(({ thing }) => thing),
			["a", "b"],
		);
	});

	it("matchesWords is the server's word rule: each folded word of the query starts a word of the name", () => {
		for (const query of ["", "ar", "li WI", "ish", "ÖL", "z"]) {
			for (const name of NAMES)
				assert.equal(matchesWords(name, query), matches(name, wordsOf(query)), `${name}/${query}`);
		}
		assert.equal(matchesWords("Leo's Wish list", "li WI"), true);
		assert.equal(matchesWords("Leo's Wish list", "ish"), false);
		assert.equal(matchesWords("Ärger", "ar"), true);
	});

	it("breaks a tie of equal folded names by the row's own key: a kind's title by its kind, a machine by its id", () => {
		const titles = [
			{ kind: ids.kind("z.kind"), name: "Same" },
			{ kind: ids.kind("a.kind"), name: "same" },
		];
		assert.deepEqual(
			titles.sort(compareNames).map(({ kind }) => kind),
			["a.kind", "z.kind"],
		);
		const machines = [
			{ machine: ids.thing("m2"), name: "Box" },
			{ machine: ids.thing("m1"), name: "box" },
		];
		assert.deepEqual(
			machines.sort(compareNames).map(({ machine }) => machine),
			["m1", "m2"],
		);
		// @ts-expect-error a row with no key of its own would tie with every row of its name
		compareNames({ name: "a" }, { name: "b" });
	});

	it("keeps a row's folded name no longer than the row (a WeakMap by the row)", async () => {
		const ref = (() => {
			const rows = [
				{ thing: ids.thing("a"), name: "Zebra" },
				{ thing: ids.thing("b"), name: "Ärger" },
			];
			rows.sort(compareNames);
			return new WeakRef(rows[0]!);
		})();
		assert.ok(await collected([ref]));
	});
});
