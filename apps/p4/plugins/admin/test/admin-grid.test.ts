// Super Admin's stored grid (admin-grid.ts): the focused tab's state as the address names it, written only on a change
// (an unresolved face keeps what was stored), the grid read back from storage keeping only what is a tab's, and the
// key it is stored under, which no other package's name makes.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { plugin } from "@earendil-works/p4/v1";
import { ids } from "@earendil-works/p4/v1/testing";
import { gridRecord } from "../../layout/grid-store.ts";
import { type AdminGrid, adminGridKey, EMPTY, parseGrid, withFocused } from "../admin-grid.ts";
import { paneOf, type TabKey } from "../admin-route.ts";

describe("withFocused", () => {
	const recipes: TabKey = { kind: "thing", workspace: ids.workspace("pi"), thing: ids.thing("r") };
	const pane = paneOf(recipes);
	const notes = ids.view("@earendil-works/p4-notes.notes");

	it("adds the focused tab active with the address's face and piece, and is the same grid when nothing changes", () => {
		const grid = withFocused(EMPTY, {
			pane,
			tab: recipes,
			face: { kind: "view", view: notes },
			piece: ["x"],
		});
		assert.deepEqual(grid.tabs, {
			"t.pi.r": { settings: false, view: "@earendil-works/p4-notes.notes", piece: ["x"] },
		});
		assert.equal(grid.tree.kind === "group" ? grid.tree.active : undefined, "t.pi.r");
		const same = withFocused(grid, {
			pane,
			tab: recipes,
			face: { kind: "view", view: notes },
			piece: ["x"],
		});
		assert.equal(same, grid);
	});

	it("keeps the last view and its piece on the Settings face, and what was stored for an unresolved face", () => {
		const grid: AdminGrid = withFocused(EMPTY, {
			pane,
			tab: recipes,
			face: { kind: "view", view: notes },
			piece: ["x"],
		});
		const settings = withFocused(grid, { pane, tab: recipes, face: { kind: "settings" }, piece: [] });
		assert.deepEqual(settings.tabs[pane], { settings: true, view: "@earendil-works/p4-notes.notes", piece: ["x"] });
		assert.equal(withFocused(grid, { pane, tab: recipes, face: undefined, piece: [] }), grid);
	});
});

describe("parseGrid", () => {
	it("keeps the tabs both the tree and the states name, of the right shape", () => {
		const tree = { kind: "group", paneGroup: "g1", tabs: ["w.a", "t.a.b", "bad key"], active: "w.a" };
		const grid = parseGrid({
			tree,
			tabs: {
				"w.a": { settings: true, view: undefined, piece: [] },
				"t.a.b": { settings: false, view: "@earendil-works/p4-notes.notes", piece: ["x"] },
				"bad key": { settings: false, view: undefined, piece: [] },
				"w.c": { settings: false, view: undefined, piece: [] },
			},
		});
		assert.deepEqual(Object.keys(grid?.tabs ?? {}), ["w.a", "t.a.b"]);
		assert.deepEqual(grid?.tree, { kind: "group", paneGroup: "g1", tabs: ["w.a", "t.a.b"], active: "w.a" });
	});

	it("refuses what isn't a grid", () => {
		for (const value of [null, 1, "x", { tree: 1, tabs: {} }, { tree: { kind: "group" } }])
			assert.equal(parseGrid(value), undefined);
		const tree = { kind: "group", paneGroup: "g1", tabs: ["w.a"], active: "w.a" };
		assert.deepEqual(parseGrid({ tree, tabs: { "w.a": { settings: "yes", piece: [] } } })?.tabs, {});
	});
});

describe("adminGridKey", () => {
	// Astra, ERNDL-1539 round 1, should 5 (probe 8): `<admin>.grid.home` was also the dotted package
	// `@earendil-works/p4-admin.grid`'s id `home`, so that app's grid replaced Super Admin's.
	it("is no other package's name, so no other host's grid shares Super Admin's record", () => {
		const anna = ids.person("anna");
		const dotted = plugin("@earendil-works/p4-admin.grid");
		assert.notEqual(
			gridRecord(anna, adminGridKey(undefined)),
			gridRecord(anna, dotted.id("home")),
			"no other package's name makes Super Admin's grid record",
		);
		assert.equal(adminGridKey(undefined), "@earendil-works/p4-admin.grid:home");
		assert.equal(adminGridKey(ids.workspace("w1")), "@earendil-works/p4-admin.grid:w1");
	});
});
