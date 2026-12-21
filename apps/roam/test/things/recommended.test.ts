// What "+ New" recommends (`recommended.ts`): the contributions composed by the place's workspace kind (`byPlace`) and
// read for a place and the app drawing it (`recommendedAt`): plugin order, each entry's own order, a kind named twice
// once at its first place, an entry naming an app only while that app draws, one naming none everywhere, only what
// `makes` offers, none for a place kind nobody recommends for.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { editor, obj, Pi, plugin } from "@earendil-works/pi-roam/v1";
import { Project } from "@earendil-works/pi-roam/v1/coding";
import { DocumentKind } from "@earendil-works/pi-roam/v1/markdown-documents";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import { recommendedAt } from "@earendil-works/pi-roam/v1/web/kit";
import { byPlace, type RecommendedEntry } from "../../src/things/recommended.ts";

const CODING = ids.view("pi.coding.app");
const OTHER = ids.view("acme.boards.app");

/** A team plugin's workspace kind: a place another plugin recommends in, and recommends itself in. */
const Team = plugin("acme.team").workspace("team", { leaf: false, make: { atLeast: editor }, input: obj({}) });

/**
 * Contributions in plugin order, as facets give them: the coding plugin's, then a team plugin recommending documents,
 * sessions and teams in a team and teams at Pi.
 */
const ENTRIES: readonly RecommendedEntry[] = [
	{ place: Pi, app: CODING, kinds: [Project, SessionWorkspace] },
	{ place: Team, app: CODING, kinds: [Project, SessionWorkspace] },
	{ place: Project, kinds: [SessionWorkspace, DocumentKind] },
	{ place: Team, kinds: [DocumentKind] },
	{ place: Team, kinds: [SessionWorkspace] },
	{ place: Pi, kinds: [Team] },
	{ place: Team, kinds: [Team] },
];

const ALL = [Project.name, SessionWorkspace.name, DocumentKind.name, Team.name];

describe("Recommended", () => {
	const places = byPlace(ENTRIES);

	it("keys the entries by the place's workspace kind, each kind's in plugin order", () => {
		assert.deepEqual([...places.keys()], [Pi.name, Team.name, Project.name]);
		assert.deepEqual(places.get(Team.name), [ENTRIES[1], ENTRIES[3], ENTRIES[4], ENTRIES[6]]);
	});

	it("in the coding app: its entries first, in plugin order, a kind named twice once at its first place", () => {
		assert.deepEqual(recommendedAt(places, Team.name, CODING, ALL), [
			Project.name,
			SessionWorkspace.name,
			DocumentKind.name,
			Team.name,
		]);
		assert.deepEqual(recommendedAt(places, Pi.name, CODING, ALL), [Project.name, SessionWorkspace.name, Team.name]);
	});

	it("an entry naming an app counts only while that app draws; one naming none everywhere", () => {
		const elsewhere = [DocumentKind.name, SessionWorkspace.name, Team.name];
		assert.deepEqual(recommendedAt(places, Team.name, undefined, ALL), elsewhere);
		assert.deepEqual(recommendedAt(places, Team.name, OTHER, ALL), elsewhere);
		assert.deepEqual(recommendedAt(places, Project.name, undefined, ALL), [SessionWorkspace.name, DocumentKind.name]);
		assert.deepEqual(recommendedAt(places, Project.name, CODING, ALL), [SessionWorkspace.name, DocumentKind.name]);
	});

	it("only what makes offers, never greyed: a kind the reader can't make here is left out", () => {
		assert.deepEqual(recommendedAt(places, Team.name, CODING, [DocumentKind.name, Team.name]), [
			DocumentKind.name,
			Team.name,
		]);
		assert.deepEqual(recommendedAt(places, Project.name, CODING, []), []);
	});

	it("none for a place kind nobody recommends for (a session)", () => {
		assert.deepEqual(recommendedAt(places, SessionWorkspace.name, CODING, ALL), []);
	});
});
