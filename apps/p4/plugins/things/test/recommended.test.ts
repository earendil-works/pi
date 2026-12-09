// What "+ New" recommends (`recommended.ts`): the contributions composed by the place's workspace kind (`byPlace`) and
// read for a place and the app drawing it (`recommendedAt`): plugin order, each entry's own order, a kind named twice
// once at its first place, an entry naming an app only while that app draws, one naming none everywhere, only what
// `makes` offers, none for a place kind nobody recommends for.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { NotesKind, Pi, Plain, SessionWorkspace } from "@earendil-works/p4/v1";
import { ids } from "@earendil-works/p4/v1/testing";
import { Project } from "../../coding/contract.ts";
import { byPlace, type RecommendedEntry, recommendedAt } from "../recommended.ts";

const CODING = ids.view("pi.coding.app");
const OTHER = ids.view("acme.boards.app");

/** The built-ins' contributions in plugin order (coding < notes < sessions < things), as their facets give them. */
const ENTRIES: readonly RecommendedEntry[] = [
	{ place: Pi, app: CODING, kinds: [Project, SessionWorkspace] },
	{ place: Plain, app: CODING, kinds: [Project, SessionWorkspace] },
	{ place: Project, kinds: [SessionWorkspace, NotesKind] },
	{ place: Plain, kinds: [NotesKind] },
	{ place: Plain, kinds: [SessionWorkspace] },
	{ place: Pi, kinds: [Plain] },
	{ place: Plain, kinds: [Plain] },
];

const ALL = [Project.name, SessionWorkspace.name, NotesKind.name, Plain.name];

describe("Recommended", () => {
	const places = byPlace(ENTRIES);

	it("keys the entries by the place's workspace kind, each kind's in plugin order", () => {
		assert.deepEqual([...places.keys()], [Pi.name, Plain.name, Project.name]);
		assert.deepEqual(places.get(Plain.name), [ENTRIES[1], ENTRIES[3], ENTRIES[4], ENTRIES[6]]);
	});

	it("in the coding app: its entries first, in plugin order, a kind named twice once at its first place", () => {
		assert.deepEqual(recommendedAt(places, Plain.name, CODING, ALL), [
			Project.name,
			SessionWorkspace.name,
			NotesKind.name,
			Plain.name,
		]);
		assert.deepEqual(recommendedAt(places, Pi.name, CODING, ALL), [Project.name, SessionWorkspace.name, Plain.name]);
	});

	it("an entry naming an app counts only while that app draws; one naming none everywhere", () => {
		const elsewhere = [NotesKind.name, SessionWorkspace.name, Plain.name];
		assert.deepEqual(recommendedAt(places, Plain.name, undefined, ALL), elsewhere);
		assert.deepEqual(recommendedAt(places, Plain.name, OTHER, ALL), elsewhere);
		assert.deepEqual(recommendedAt(places, Project.name, undefined, ALL), [SessionWorkspace.name, NotesKind.name]);
		assert.deepEqual(recommendedAt(places, Project.name, CODING, ALL), [SessionWorkspace.name, NotesKind.name]);
	});

	it("only what makes offers, never greyed: a kind the reader can't make here is left out", () => {
		assert.deepEqual(recommendedAt(places, Plain.name, CODING, [NotesKind.name, Plain.name]), [
			NotesKind.name,
			Plain.name,
		]);
		assert.deepEqual(recommendedAt(places, Project.name, CODING, []), []);
	});

	it("none for a place kind nobody recommends for (a session)", () => {
		assert.deepEqual(recommendedAt(places, SessionWorkspace.name, CODING, ALL), []);
	});
});
