// Super Admin's stored grid (admin-grid.ts): the focused tab's state as the address names it, written only on a change
// (an unresolved face keeps what was stored), and the grid read back from storage keeping only what is a tab's.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { type AdminGrid, EMPTY, parseGrid, withFocused } from "../admin-grid.ts";

describe("withFocused", () => {
	const recipes = { kind: "thing", workspace: "pi", thing: "r" } as const;

	it("adds the focused tab active with the address's face and piece, and is the same grid when nothing changes", () => {
		const grid = withFocused(EMPTY, {
			key: "t.pi.r",
			tab: recipes,
			face: { kind: "view", view: "notes.notes" },
			piece: ["x"],
		});
		assert.deepEqual(grid.tabs, { "t.pi.r": { settings: false, view: "notes.notes", piece: ["x"] } });
		assert.equal(grid.tree.kind === "group" ? grid.tree.active : undefined, "t.pi.r");
		const same = withFocused(grid, {
			key: "t.pi.r",
			tab: recipes,
			face: { kind: "view", view: "notes.notes" },
			piece: ["x"],
		});
		assert.equal(same, grid);
	});

	it("keeps the last view and its piece on the Settings face, and what was stored for an unresolved face", () => {
		const grid: AdminGrid = withFocused(EMPTY, {
			key: "t.pi.r",
			tab: recipes,
			face: { kind: "view", view: "notes.notes" },
			piece: ["x"],
		});
		const settings = withFocused(grid, { key: "t.pi.r", tab: recipes, face: { kind: "settings" }, piece: [] });
		assert.deepEqual(settings.tabs["t.pi.r"], { settings: true, view: "notes.notes", piece: ["x"] });
		assert.equal(withFocused(grid, { key: "t.pi.r", tab: recipes, face: undefined, piece: [] }), grid);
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
		assert.deepEqual(grid?.tree, { kind: "group", id: "g1", tabs: ["w.a", "t.a.b"], active: "w.a" });
	});

	it("refuses what isn't a grid", () => {
		for (const value of [null, 1, "x", { tree: 1, tabs: {} }, { tree: { kind: "group" } }])
			assert.equal(parseGrid(value), undefined);
		const tree = { kind: "group", id: "g1", tabs: ["w.a"], active: "w.a" };
		assert.deepEqual(parseGrid({ tree, tabs: { "w.a": { settings: "yes", piece: [] } } })?.tabs, {});
	});
});
