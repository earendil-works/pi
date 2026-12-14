// A session's area as the coding app keeps it (`area-grid.ts`): the placement rule (the first view split off to the
// transcript's right at 60/40, later ones as tabs in the group that last took a view, else beside the transcript; a
// side entry placed below in a group split under the transcript's at 65/35, never a tab of the last group, every
// group's tab in use kept, and staying where the person moves it; one placed apart in a group split under the last
// group's right, that group's tab in use kept, beside the transcript the first time; a view open already stays; without
// the focus a new tab is active only in a group not focused, and unseen), what a drag changes (a view moved into
// another group makes it the last; the transcript moving doesn't; an edit applied by id to the whole area, a view the
// layout hides kept, and the area itself for an edit that no longer fits), what a close leaves (the transcript whole
// once the last view goes, the focus to the neighbour), the address's focused view (opened, active, seen; the same
// area when nothing changes), each conversation's area under its own key (the main one's the key areas had before),
// and the stored area read back (a trust boundary; an area stored with a conversation reads as main's).

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { ids } from "@earendil-works/p4/v1/testing";
import { groupOf, groupsOf, type PaneGroupId, type PaneId, panesOf } from "@earendil-works/p4/v1/web/layout";
import {
	type AreaFocus,
	type AreaGrid,
	type AreaView,
	areaPart,
	arranged,
	closeViews,
	FRESH_AREA,
	openView,
	paneOfView,
	parseAreaGrid,
	TRANSCRIPT,
	TRANSCRIPT_ABOVE_SHARE,
	withFocused,
} from "../area-grid.ts";

/** A thing's view at its start. */
function thing(name: string): AreaView {
	return { kind: "thing", thing: ids.thing(name), piece: [] };
}

/** The group holding view `view`'s pane in `grid`. */
function groupOfView(grid: AreaGrid, view: AreaView): PaneGroupId | undefined {
	return groupOf(grid.tree, paneOfView(view))?.paneGroup;
}

const FOCUSED = { focus: true, focusedGroup: undefined } as const;

/** The address focusing `area`. */
function view(area: AreaView): AreaFocus {
	return { kind: "view", view: area };
}

/** The address focusing the transcript. */
const MAIN: AreaFocus = { kind: "transcript" };

/** A side entry's view at its start. */
function part(name: string): AreaView {
	return { kind: "part", part: name, piece: [] };
}

/** Opening a side entry placed below the transcript, with the focus. */
const BELOW = { ...FOCUSED, placement: "below" } as const;

describe("the placement rule", () => {
	it("splits the first view off to the transcript's right, the transcript keeping 60 %", () => {
		const grid = openView(FRESH_AREA, thing("plan"), FOCUSED);
		assert.equal(grid.tree.kind, "split");
		if (grid.tree.kind !== "split") return;
		assert.equal(grid.tree.direction, "row");
		assert.deepEqual(grid.tree.sizes, [0.6, 0.4], "the transcript keeps 60 %");
		assert.deepEqual(
			groupsOf(grid.tree).map((group) => group.tabs),
			[[TRANSCRIPT], [paneOfView(thing("plan"))]],
		);
		assert.equal(grid.lastThing, groupOfView(grid, thing("plan")), "the new group took the last view");
	});

	it("puts later views as tabs into the group that last took one", () => {
		const two = openView(openView(FRESH_AREA, thing("plan"), FOCUSED), thing("notes"), FOCUSED);
		assert.equal(groupsOf(two.tree).length, 2);
		assert.equal(groupOfView(two, thing("notes")), groupOfView(two, thing("plan")), "a tab beside the first");
		assert.equal(groupOf(two.tree, paneOfView(thing("notes")))?.active, paneOfView(thing("notes")));
	});

	it("puts a view where the last one landed after a drag", () => {
		const two = openView(openView(FRESH_AREA, thing("plan"), FOCUSED), thing("notes"), FOCUSED);
		const notes = paneOfView(thing("notes"));
		const dragged = arranged(two, {
			kind: "split",
			pane: notes,
			paneGroup: groupOfView(two, thing("notes"))!,
			edge: "bottom",
		});
		assert.equal(groupsOf(dragged.tree).length, 3);
		assert.equal(dragged.lastThing, groupOfView(dragged, thing("notes")), "the drop's group took the last view");
		const three = openView(dragged, thing("ideas"), FOCUSED);
		assert.equal(
			groupOfView(three, thing("ideas")),
			groupOfView(three, thing("notes")),
			"the next view where the last one landed",
		);
	});

	it("keeps the last group when the transcript moves, and goes beside the transcript once the last group went", () => {
		const one = openView(FRESH_AREA, thing("plan"), FOCUSED);
		const side = groupOfView(one, thing("plan"))!;
		// The transcript dragged into the side group: no view of a thing moved.
		const moved = arranged(one, { kind: "split", pane: TRANSCRIPT, paneGroup: side, edge: "left" });
		assert.equal(moved.lastThing, one.lastThing);
		const gone = { ...one, lastThing: "g9" as PaneGroupId };
		const next = openView(gone, thing("notes"), FOCUSED);
		assert.equal(groupOfView(next, thing("notes")), side, "the first group without the transcript");
	});

	it("leaves a view open already where it is, active only with the focus", () => {
		const two = openView(openView(FRESH_AREA, thing("plan"), FOCUSED), thing("notes"), FOCUSED);
		const kept = openView(two, { ...thing("plan"), piece: ["x"] }, { focus: false, focusedGroup: undefined });
		assert.equal(groupOf(kept.tree, paneOfView(thing("plan")))?.active, paneOfView(thing("notes")));
		assert.deepEqual(kept.views[paneOfView(thing("plan"))]?.piece, ["x"], "its piece taken");
		const shown = openView(two, thing("plan"), FOCUSED);
		assert.equal(groupOf(shown.tree, paneOfView(thing("plan")))?.active, paneOfView(thing("plan")));
	});

	it("without the focus: a new tab active in a group not focused, inactive in the focused one, unseen in both", () => {
		const one = openView(FRESH_AREA, thing("plan"), FOCUSED);
		const side = groupOfView(one, thing("plan"));
		const elsewhere = openView(one, thing("notes"), {
			focus: false,
			focusedGroup: groupOf(one.tree, TRANSCRIPT)?.paneGroup,
		});
		assert.equal(groupOf(elsewhere.tree, paneOfView(thing("notes")))?.active, paneOfView(thing("notes")));
		assert.deepEqual(elsewhere.unseen, [paneOfView(thing("notes"))]);
		const looked = openView(one, thing("notes"), { focus: false, focusedGroup: side });
		assert.equal(
			groupOf(looked.tree, paneOfView(thing("notes")))?.active,
			paneOfView(thing("plan")),
			"the shown tab stays",
		);
		assert.deepEqual(looked.unseen, [paneOfView(thing("notes"))]);
	});
});

describe("a side entry placed below the transcript", () => {
	it("opens in a group split under the transcript's, the transcript keeping 65 % of the height", () => {
		const grid = openView(FRESH_AREA, part("terms"), BELOW);
		assert.equal(grid.tree.kind, "split");
		if (grid.tree.kind !== "split") return;
		assert.equal(grid.tree.direction, "column");
		assert.deepEqual(grid.tree.sizes, [TRANSCRIPT_ABOVE_SHARE, 1 - TRANSCRIPT_ABOVE_SHARE]);
		assert.deepEqual(
			groupsOf(grid.tree).map((group) => group.tabs),
			[[TRANSCRIPT], [paneOfView(part("terms"))]],
		);
		assert.equal(grid.lastThing, null, "no group the next view beside joins");
	});

	it("goes under the transcript, never as a tab of the last group, and keeps every group's tab in use", () => {
		const two = openView(openView(FRESH_AREA, thing("plan"), FOCUSED), thing("notes"), FOCUSED);
		const side = groupOfView(two, thing("notes"))!;
		const shown = openView(two, thing("plan"), FOCUSED);
		const grid = openView(shown, part("terms"), BELOW);
		assert.notEqual(groupOfView(grid, part("terms")), side);
		assert.deepEqual(groupOf(grid.tree, paneOfView(part("terms")))?.tabs, [paneOfView(part("terms"))]);
		assert.equal(groupOf(grid.tree, paneOfView(thing("plan")))?.active, paneOfView(thing("plan")), "its tab kept");
		assert.equal(grid.lastThing, shown.lastThing);
		if (grid.tree.kind !== "split") return assert.fail("a split");
		assert.equal(grid.tree.direction, "row", "the transcript and the entry below it, beside the side group");
		const column = grid.tree.children[0]!;
		assert.equal(column.kind === "split" && column.direction, "column");
	});

	it("stays where the person moved it", () => {
		const grid = openView(openView(FRESH_AREA, thing("plan"), FOCUSED), part("terms"), BELOW);
		const terms = paneOfView(part("terms"));
		const moved = arranged(grid, {
			kind: "split",
			pane: terms,
			paneGroup: groupOfView(grid, thing("plan"))!,
			edge: "right",
		});
		const again = withFocused(moved, view(part("terms")), "below");
		assert.equal(groupOf(again.tree, terms)?.paneGroup, groupOf(moved.tree, terms)?.paneGroup);
	});
});

// The contexts report's C3: the area handed the layout a tree without the views of entries the registry lacked, and
// stored the tree the layout handed back, so a tab shown while a plugin was away lost that plugin's view for good.
describe("an edit while a view is hidden", () => {
	it("keeps the hidden view's place: a tab shown, a move, a resize of the views shown", () => {
		const grid = openView(openView(FRESH_AREA, thing("plan"), FOCUSED), part("terms"), FOCUSED);
		const plan = paneOfView(thing("plan"));
		const terms = paneOfView(part("terms"));
		const side = groupOfView(grid, thing("plan"))!;
		const transcript = groupOf(grid.tree, TRANSCRIPT)!.paneGroup;
		// The terms entry's plugin is away: the layout shows the transcript and Plan only, and hands edits of them.
		const shown = arranged(grid, { kind: "activate", pane: plan });
		const moved = arranged(shown, { kind: "move", pane: TRANSCRIPT, paneGroup: side, before: plan });
		const resized = arranged(grid, { kind: "resize", direction: "row", first: transcript, second: side, share: 0.3 });
		for (const each of [shown, moved, resized]) assert.ok(panesOf(each.tree).includes(terms), "terms kept");
		assert.equal(groupOf(shown.tree, terms)?.paneGroup, side, "in its group");
		assert.equal(groupOf(shown.tree, plan)?.active, plan);
		assert.deepEqual(groupOf(moved.tree, plan)?.tabs, [TRANSCRIPT, plan, terms]);
	});

	// Astra, ERNDL-1790 round 1: a view alone in its group split off to another group's edge left its old group, and the
	// new one took the old id, so the last group stayed the one that held it before and the next view went elsewhere.
	it("makes the group a lone view split into the last group, so the next view joins it", () => {
		const files = part("pi.files.pane");
		const terms = part("pi.terminals.pane");
		const second = openView(openView(FRESH_AREA, files, FOCUSED), terms, BELOW);
		const into = groupOfView(second, files)!;
		const dragged = arranged(second, { kind: "split", pane: paneOfView(terms), paneGroup: into, edge: "right" });
		const next = openView(dragged, part("notes"), FOCUSED);
		assert.equal(groupOfView(next, part("notes")), groupOfView(next, terms), "the next view joins the split-off one");
	});

	it("answers the area itself for an edit that no longer fits", () => {
		const grid = openView(FRESH_AREA, thing("plan"), FOCUSED);
		assert.equal(arranged(grid, { kind: "activate", pane: paneOfView(thing("gone")) }), grid);
	});
});

/** Opening a side entry placed apart from the last group, with the focus. */
const APART = { ...FOCUSED, placement: "apart" } as const;

describe("a side entry placed apart", () => {
	it("opens in a group split under the last group, halving it, which keeps its tab in use", () => {
		const one = openView(FRESH_AREA, part("files"), FOCUSED);
		const grid = openView(one, part("file"), APART);
		assert.deepEqual(
			groupsOf(grid.tree).map((group) => group.tabs),
			[[TRANSCRIPT], [paneOfView(part("files"))], [paneOfView(part("file"))]],
			"a pane of its own under the last group",
		);
		if (grid.tree.kind !== "split") return assert.fail("a split");
		assert.deepEqual(grid.tree.sizes, [0.6, 0.4], "the transcript keeps its share");
		const column = grid.tree.children[1]!;
		assert.equal(column.kind === "split" && column.direction, "column", "the last group's column halved");
		assert.deepEqual(column.kind === "split" && column.sizes, [0.5, 0.5]);
		assert.equal(groupOf(grid.tree, paneOfView(part("files")))?.active, paneOfView(part("files")));
		assert.equal(grid.lastThing, one.lastThing, "no group the next view beside joins");
		const next = openView(grid, thing("plan"), FOCUSED);
		assert.equal(
			groupOfView(next, thing("plan")),
			groupOfView(next, part("files")),
			"the next view beside the first",
		);
	});

	it("goes beside the transcript when no view is open, and stays where it is once open", () => {
		const grid = openView(FRESH_AREA, part("file"), APART);
		assert.deepEqual(
			groupsOf(grid.tree).map((group) => group.tabs),
			[[TRANSCRIPT], [paneOfView(part("file"))]],
		);
		const again = withFocused(grid, view({ ...part("file"), piece: ["x"] }), "apart");
		assert.equal(groupsOf(again.tree).length, 2, "no second split");
	});
});

describe("closing views", () => {
	it("gives the transcript the whole area when the last view goes, the focus to its neighbour, and never closes the transcript", () => {
		const two = openView(openView(FRESH_AREA, thing("plan"), FOCUSED), thing("notes"), FOCUSED);
		const first = closeViews(two, [paneOfView(thing("notes"))], paneOfView(thing("notes")));
		assert.equal(first.focus, paneOfView(thing("plan")));
		const last = closeViews(first.grid, [paneOfView(thing("plan")), TRANSCRIPT], first.focus);
		assert.deepEqual(last.grid.tree, FRESH_AREA.tree);
		assert.equal(last.grid.lastThing, null);
		assert.deepEqual(last.grid.views, {});
		assert.equal(last.focus, TRANSCRIPT);
	});
});

describe("the address's focused view", () => {
	it("opens a view the area lacks, active and seen; the same area once it is in", () => {
		const unseen = openView(FRESH_AREA, thing("plan"), { focus: false, focusedGroup: undefined });
		const focused = withFocused(unseen, view(thing("plan")));
		assert.deepEqual(focused.unseen, [], "shown");
		assert.equal(withFocused(focused, view(thing("plan"))), focused, "nothing to write");
		const linked = withFocused(FRESH_AREA, view(thing("notes")));
		assert.equal(groupOf(linked.tree, paneOfView(thing("notes")))?.active, paneOfView(thing("notes")));
		assert.equal(withFocused(FRESH_AREA, MAIN), FRESH_AREA, "the transcript");
	});

	it("keeps each conversation's area in its own part (ERNDL-1631)", () => {
		const session = ids.session("s1");
		assert.equal(areaPart(session, null), session, "the main one's: the session's");
		assert.equal(areaPart(session, ids.conversation("7")), `${session}:7`);
	});
});

describe("the stored area read back", () => {
	it("keeps what is well formed, drops what isn't, and refuses an area without the transcript", () => {
		const grid = openView(openView(FRESH_AREA, thing("plan"), FOCUSED), thing("notes"), {
			focus: false,
			focusedGroup: undefined,
		});
		const stored = JSON.parse(JSON.stringify(grid));
		assert.deepEqual(parseAreaGrid(stored), grid);
		const notes = paneOfView(thing("notes"));
		const broken = { ...stored, views: { ...stored.views, [notes]: { kind: "thing", thing: 3, piece: [] } } };
		const read = parseAreaGrid(broken)!;
		assert.equal(groupOf(read.tree, notes), undefined, "a view of the wrong shape leaves the tree");
		assert.deepEqual(read.unseen, [], "and the unseen views");
		const misnamed = { ...stored, views: { ["thing:other" as PaneId]: stored.views[notes] } };
		assert.equal(Object.keys(parseAreaGrid(misnamed)!.views).length, 0, "a key not its view's pane id");
		assert.equal(
			parseAreaGrid({ ...stored, tree: { kind: "group", paneGroup: "g1", tabs: [notes], active: notes } }),
			undefined,
		);
		assert.equal(parseAreaGrid({ ...stored, lastThing: "g7" })?.lastThing, null, "a last group the tree lacks");
		assert.deepEqual(parseAreaGrid({ ...stored, conversation: "7" }), grid, "stored with a conversation: main's");
		assert.equal(parseAreaGrid("nonsense"), undefined);
	});
});
