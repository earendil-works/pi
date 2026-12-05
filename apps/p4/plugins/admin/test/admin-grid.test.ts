// Super Admin's stored grid (admin-grid.ts): the focused tab's state as the address names it, written only on a change
// (an unresolved face keeps what was stored), and the grid read back from storage keeping only what is a tab's.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { ids } from "@earendil-works/p4/v1/testing";
import { type AdminGrid, EMPTY, parseGrid, withFocused } from "../admin-grid.ts";
import { paneOf, type TabKey } from "../admin-route.ts";

describe("withFocused", () => {
	const recipes: TabKey = { kind: "thing", workspace: ids.workspace("pi"), thing: ids.thing("r") };
	const pane = paneOf(recipes);
	const notes = ids.view("notes.notes");

	it("adds the focused tab active with the address's face and piece, and is the same grid when nothing changes", () => {
		const grid = withFocused(EMPTY, {
			pane,
			tab: recipes,
			face: { kind: "view", view: notes },
			piece: ["x"],
		});
		assert.deepEqual(grid.tabs, { "t.pi.r": { settings: false, view: "notes.notes", piece: ["x"] } });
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
		assert.deepEqual(settings.tabs[pane], { settings: true, view: "notes.notes", piece: ["x"] });
		assert.equal(withFocused(grid, { pane, tab: recipes, face: undefined, piece: [] }), grid);
	});
});

describe("parseGrid", () => {
	it("keeps the tabs both the tree and the states name, of the right shape", () => {
		const tree = { kind: "group", id: "g1", tabs: ["w.a", "t.a.b", "bad key"], active: "w.a" };
		const grid = parseGrid({
			tree,
			tabs: {
				"w.a": { settings: true, view: undefined, piece: [] },
				"t.a.b": { settings: false, view: "notes.notes", piece: ["x"] },
				"bad key": { settings: false, view: undefined, piece: [] },
				"w.c": { settings: false, view: undefined, piece: [] },
			},
		});
		assert.deepEqual(Object.keys(grid?.tabs ?? {}), ["w.a", "t.a.b"]);
		// A grid stored before groups were named `paneGroup` reads its `id` as one (the layout's `parsePaneTree`).
		assert.deepEqual(grid?.tree, { kind: "group", paneGroup: "g1", tabs: ["w.a", "t.a.b"], active: "w.a" });
	});

	it("refuses what isn't a grid", () => {
		for (const value of [null, 1, "x", { tree: 1, tabs: {} }, { tree: { kind: "group" } }])
			assert.equal(parseGrid(value), undefined);
		const tree = { kind: "group", id: "g1", tabs: ["w.a"], active: "w.a" };
		assert.deepEqual(parseGrid({ tree, tabs: { "w.a": { settings: "yes", piece: [] } } })?.tabs, {});
	});
});
