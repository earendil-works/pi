// A session's area as the coding app keeps it (`area-grid.ts`): the placement rule (the first view split off to the
// transcript's right at 60/40, later ones as tabs in the group that last took a view, else beside the transcript; a
// side entry placed below in a group split under the transcript's at 65/35, never a tab of the last group, every
// group's tab in use kept, and staying where the person moves it; one placed grouped with its entry's other tabs, else
// in a group split off right beside the transcript's (60/40 the first time); the pending tab (the next pending view in
// its place, kept by the person's keep or an open kept, staying pending when the address focuses it, gone with its
// close); a view open already stays; without the focus a new tab is active only in a group not focused, and unseen;
// a view the person adds from a group's "+" menu a tab of that group, a view beside making it the last; from the
// transcript's group placed from it: below it, as a tab of the group right of it, else split off to its right, that
// group then the last, grouped a tab of it),
// what a drag changes (a view moved into another group makes it the last; the transcript moving doesn't; an edit
// applied by id to the whole area, a view the layout hides kept, and the area itself for an edit that no longer fits),
// what a close leaves (the transcript whole once the last view goes, the focus to the neighbour where nothing was
// focused, else back to the tab of its group focused last, else the pane focused last; a closed file's room back to the
// transcript so Files keeps its width), the address's focused view (opened, active, seen, first of the panes focused
// last; the same area when nothing changes), each conversation's area under its own key
// (the main one's the key areas had before), a side entry with a tab per piece (a tab each, a piece open already its
// own tab again), and the stored area read back (a trust boundary; an area stored with a conversation reads as main's,
// a side entry's view stored without its tabs as one tab, an area stored before tabs, the pending view and the panes
// focused last as it was).

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import { groupOf, groupsOf, type PaneGroupId, type PaneId, panesOf } from "@earendil-works/pi-roam/v1/web/layout";
import {
	type AreaFocus,
	type AreaGrid,
	type AreaView,
	arranged,
	closeViews,
	FRESH_AREA,
	openView,
	paneOfView,
	parseAreaGrid,
	TRANSCRIPT,
	TRANSCRIPT_ABOVE_SHARE,
	TRANSCRIPT_SHARE,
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
	return { kind: "part", part: name, tabs: "one", piece: [] };
}

/** A side entry's view with a tab per piece, at `piece`. */
function each(name: string, piece: readonly string[]): AreaView {
	return { kind: "part", part: name, tabs: "each", piece };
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
		const placed = groupOf(moved.tree, terms);
		assert.ok(placed?.paneGroup, "the split placed Terms");
		assert.equal(groupOf(again.tree, terms)?.paneGroup, placed.paneGroup);
	});
});

describe("a side entry added from a group's + menu", () => {
	it("opens any placement as a tab of a picked group without the transcript, a view beside making it the last", () => {
		const one = openView(FRESH_AREA, thing("plan"), FOCUSED);
		const side = groupOfView(one, thing("plan"))!;
		const terms = openView(one, part("terms"), { ...BELOW, group: side });
		assert.equal(groupOfView(terms, part("terms")), side, "placed below: a tab of the picked group");
		assert.equal(terms.lastThing, one.lastThing, "a view placed below is no view beside");
		const grid = openView({ ...terms, lastThing: null }, part("other"), { ...FOCUSED, group: side });
		assert.equal(groupsOf(grid.tree).length, 2, "no split");
		assert.equal(groupOfView(grid, part("other")), side, "placed beside: a tab of the picked group");
		assert.equal(groupOf(grid.tree, paneOfView(part("other")))?.active, paneOfView(part("other")), "shown");
		assert.equal(grid.lastThing, side);
	});

	it("opens one placed below from the transcript's group in a group split under it, which keeps 65 % of the height", () => {
		const one = openView(FRESH_AREA, thing("plan"), FOCUSED);
		const transcript = groupOf(one.tree, TRANSCRIPT)!.paneGroup;
		const grid = openView(one, part("terms"), { ...BELOW, group: transcript });
		if (grid.tree.kind !== "split") return assert.fail("a split");
		const column = grid.tree.children[0]!;
		if (column.kind !== "split") return assert.fail("the picked group split");
		assert.equal(column.direction, "column");
		assert.deepEqual(
			groupsOf(column).map((group) => group.tabs),
			[[TRANSCRIPT], [paneOfView(part("terms"))]],
		);
		assert.deepEqual(column.sizes, [TRANSCRIPT_ABOVE_SHARE, 1 - TRANSCRIPT_ABOVE_SHARE]);
		assert.equal(grid.lastThing, one.lastThing, "no group the next view beside joins");
	});

	it("opens one placed beside as a tab of the group right of the picked one, that group then the last", () => {
		const one = openView(FRESH_AREA, thing("plan"), FOCUSED);
		const side = groupOfView(one, thing("plan"))!;
		const transcript = groupOf(one.tree, TRANSCRIPT)!.paneGroup;
		const grid = openView({ ...one, lastThing: null }, part("files"), { ...FOCUSED, group: transcript });
		assert.equal(groupsOf(grid.tree).length, 2, "no split");
		assert.equal(groupOfView(grid, part("files")), side, "beside Chat: a tab of the plan's group");
		assert.equal(groupOf(grid.tree, paneOfView(part("files")))?.active, paneOfView(part("files")), "shown");
		assert.equal(grid.lastThing, side);
	});

	it("splits one placed beside off to the right of the transcript's group where none is right of it", () => {
		const transcript = groupOf(FRESH_AREA.tree, TRANSCRIPT)!.paneGroup;
		const grid = openView(FRESH_AREA, part("files"), { ...FOCUSED, group: transcript });
		assert.deepEqual(
			groupsOf(grid.tree).map((group) => group.tabs),
			[[TRANSCRIPT], [paneOfView(part("files"))]],
			"split off right of Chat",
		);
		assert.deepEqual(grid.tree.kind === "split" && grid.tree.sizes, [TRANSCRIPT_SHARE, 1 - TRANSCRIPT_SHARE]);
		assert.equal(grid.lastThing, groupOfView(grid, part("files")), "the new group took the last view");
	});

	it("opens one placed grouped from the transcript's group as a tab of it", () => {
		const one = openView(FRESH_AREA, thing("plan"), FOCUSED);
		const transcript = groupOf(one.tree, TRANSCRIPT)!.paneGroup;
		const grid = openView(one, each("file", ["a"]), { ...FOCUSED, placement: "grouped", group: transcript });
		assert.equal(groupOfView(grid, each("file", ["a"])), transcript);
	});

	it("falls back to the placement rule for a group the tree no longer has", () => {
		const grid = openView(FRESH_AREA, part("terms"), { ...BELOW, group: "g9" as PaneGroupId });
		assert.equal(grid.tree.kind === "split" && grid.tree.direction, "column", "under the transcript");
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

/** Opening a side entry placed grouped, with the focus. */
const GROUPED = { ...FOCUSED, placement: "grouped" } as const;

describe("a side entry placed grouped", () => {
	it("opens in a group split off right beside the transcript, Files staying where it is, and joins its own tabs there", () => {
		const files = openView(FRESH_AREA, part("files"), FOCUSED);
		const a = each("file", ["m", "a.txt"]);
		const one = openView(files, a, GROUPED);
		assert.deepEqual(
			groupsOf(one.tree).map((group) => group.tabs),
			[[TRANSCRIPT], [paneOfView(a)], [paneOfView(part("files"))]],
			"chat, the file, Files",
		);
		assert.equal(one.lastThing, files.lastThing, "no group the next view beside joins");
		const b = each("file", ["m", "b.txt"]);
		const two = openView(one, b, GROUPED);
		assert.deepEqual(groupOf(two.tree, paneOfView(b))?.tabs, [paneOfView(a), paneOfView(b)], "the files together");
		const next = openView(two, thing("plan"), FOCUSED);
		assert.equal(groupOfView(next, thing("plan")), groupOfView(next, part("files")), "the next view beside Files");
	});

	it("splits off the transcript's right the first time, the transcript keeping its share", () => {
		const grid = openView(FRESH_AREA, each("file", ["m", "a.txt"]), GROUPED);
		if (grid.tree.kind !== "split") return assert.fail("a split");
		assert.deepEqual(grid.tree.sizes, [TRANSCRIPT_SHARE, 1 - TRANSCRIPT_SHARE]);
		assert.equal(groupOf(grid.tree, TRANSCRIPT)?.active, TRANSCRIPT);
	});
});

/** The pane pending in `grid`'s tree, if any (one at most in these cases). */
function pendingOf(grid: AreaGrid): PaneId | null {
	return groupsOf(grid.tree).find((group) => group.pending !== null)?.pending ?? null;
}

/** Opening as the pending tab, with the focus. */
const PENDING = { ...GROUPED, tab: "pending" } as const;

describe("the pending tab", () => {
	it("takes the next pending view in its place, its tab and group, the one before gone", () => {
		const a = each("file", ["m", "a.txt"]);
		const b = each("file", ["m", "b.txt"]);
		const one = openView(openView(FRESH_AREA, part("files"), FOCUSED), a, PENDING);
		assert.equal(pendingOf(one), paneOfView(a));
		const two = openView(one, b, PENDING);
		assert.equal(pendingOf(two), paneOfView(b));
		assert.equal(groupOfView(two, b), groupOfView(one, a), "in its group");
		assert.equal(groupOf(two.tree, paneOfView(b))?.active, paneOfView(b));
		assert.equal(two.views[paneOfView(a)], undefined, "the replaced view is no view of the area");
		assert.equal(groupsOf(two.tree).length, 3, "no new group");
	});

	it("is kept by the person's keep or an open kept, and then the next pending view opens beside it", () => {
		const a = each("file", ["m", "a.txt"]);
		const b = each("file", ["m", "b.txt"]);
		const one = openView(FRESH_AREA, a, PENDING);
		const keptOne = arranged(one, { kind: "keep", pane: paneOfView(a) });
		assert.equal(pendingOf(keptOne), null);
		assert.equal(pendingOf(openView(one, a, { ...GROUPED, tab: "kept" })), null, "opened kept");
		const two = openView(keptOne, b, PENDING);
		assert.deepEqual(groupOf(two.tree, paneOfView(b))?.tabs, [paneOfView(a), paneOfView(b)], "a tab beside it");
		assert.equal(pendingOf(two), paneOfView(b));
	});

	it("stays pending when the address focuses it, and goes when it closes", () => {
		const a = each("file", ["m", "a.txt"]);
		const one = openView(FRESH_AREA, a, { ...PENDING, focus: false });
		assert.equal(pendingOf(withFocused(one, view(a), "grouped")), paneOfView(a), "still pending");
		assert.equal(pendingOf(openView(one, a, PENDING)), paneOfView(a), "a pending open of itself: still pending");
		assert.equal(pendingOf(closeViews(one, [paneOfView(a)], TRANSCRIPT).grid), null);
	});
});

describe("a side entry with a tab per piece", () => {
	it("opens a tab per piece, and a piece open already shows its own tab", () => {
		const a = each("file", ["m", "a.txt"]);
		const b = each("file", ["m", "b.txt"]);
		assert.notEqual(paneOfView(a), paneOfView(b), "a pane each");
		const two = openView(openView(FRESH_AREA, a, FOCUSED), b, FOCUSED);
		assert.deepEqual(
			groupsOf(two.tree).map((group) => group.tabs),
			[[TRANSCRIPT], [paneOfView(a), paneOfView(b)]],
			"tabs of one group",
		);
		const back = withFocused(two, view(a));
		assert.equal(groupOf(back.tree, paneOfView(a))?.active, paneOfView(a), "the first one's tab shown again");
		assert.equal(Object.keys(back.views).length, 2, "no third view");
	});

	it("tells pieces apart whose segments joined would read the same", () => {
		assert.notEqual(paneOfView(each("file", ["a/b"])), paneOfView(each("file", ["a", "b"])));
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

	it("gives the focus back to the tab of its group focused last, not its neighbour, the group showing it", () => {
		const opened = [part("files"), thing("plan"), thing("notes")].reduce(
			(grid, each) => openView(grid, each, FOCUSED),
			FRESH_AREA,
		);
		// Files focused, then notes: plan, notes' neighbour, was never focused.
		const grid = withFocused(withFocused(opened, view(part("files"))), view(thing("notes")));
		const notes = paneOfView(thing("notes"));
		const closed = closeViews(grid, [notes], notes);
		assert.equal(closed.focus, paneOfView(part("files")), "the tab focused last, not the neighbour");
		assert.equal(groupOf(closed.grid.tree, closed.focus)?.active, closed.focus, "its group shows it");
		assert.deepEqual(closed.grid.recent, [paneOfView(part("files"))], "the closed view leaves the order");
	});

	it("gives the focus to the pane focused last once its group went, the first of the panes left", () => {
		// The transcript and Y below it in one column, the plan right of them: the tree's order is transcript, Y, plan.
		const opened = openView(openView(FRESH_AREA, thing("plan"), FOCUSED), part("y"), BELOW);
		assert.deepEqual(panesOf(opened.tree), [TRANSCRIPT, paneOfView(part("y")), paneOfView(thing("plan"))]);
		const plan = paneOfView(thing("plan"));
		const grid = [view(part("y")), MAIN, view(thing("plan"))].reduce((now, focus) => withFocused(now, focus), opened);
		const closed = closeViews(grid, [plan], plan);
		assert.equal(closed.focus, TRANSCRIPT, "not Y, the plan's neighbour in the tree");
		assert.deepEqual(closed.grid.recent, [TRANSCRIPT, paneOfView(part("y"))], "what a phone shows next first");
	});

	it("gives a closed file's room back to the transcript, Files keeping its width however often files open and close", () => {
		const files = openView(FRESH_AREA, part("files"), FOCUSED);
		let grid = files;
		for (const name of ["a.txt", "b.txt", "c.txt"]) {
			const file = each("file", ["m", name]);
			grid = closeViews(openView(grid, file, GROUPED), [paneOfView(file)], TRANSCRIPT).grid;
		}
		if (grid.tree.kind !== "split") return assert.fail("a split");
		assert.deepEqual(
			grid.tree.sizes.map((size) => size.toFixed(6)),
			[TRANSCRIPT_SHARE, 1 - TRANSCRIPT_SHARE].map((size) => size.toFixed(6)),
		);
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
		assert.deepEqual(withFocused(FRESH_AREA, MAIN).recent, [TRANSCRIPT], "the transcript focused");
		const back = withFocused(withFocused(focused, MAIN), view(thing("plan")));
		assert.deepEqual(back.recent, [paneOfView(thing("plan")), TRANSCRIPT], "each pane once, the last focused first");
		assert.equal(withFocused(back, view(thing("plan"))), back, "focused last already: nothing to write");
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
		const plan = paneOfView(thing("plan"));
		assert.deepEqual(
			parseAreaGrid({ ...stored, recent: [plan, "thing:gone", TRANSCRIPT, plan, 3] })?.recent,
			[plan, TRANSCRIPT],
			"the panes focused last: those in the tree, each once",
		);
		assert.deepEqual(parseAreaGrid({ ...stored, conversation: "7" }), grid, "stored with a conversation: main's");
		assert.equal(parseAreaGrid("nonsense"), undefined);
	});

	it("reads a side entry's tabs back, a view stored without them as one tab", () => {
		const files = part("files");
		const file = each("file", ["m", "a.txt"]);
		const grid = openView(openView(FRESH_AREA, files, FOCUSED), file, FOCUSED);
		const stored = JSON.parse(JSON.stringify(grid));
		assert.deepEqual(parseAreaGrid(stored), grid, "both kept");
		const pane = paneOfView(files);
		const { tabs: _, ...before } = stored.views[pane];
		assert.deepEqual(parseAreaGrid({ ...stored, views: { ...stored.views, [pane]: before } })?.views[pane], files);
		const odd = { ...stored, views: { ...stored.views, [pane]: { ...before, tabs: "many" } } };
		assert.equal(parseAreaGrid(odd)?.views[pane], undefined, "tabs of no known kind: dropped");
	});

	it("reads an area stored before tabs and the pending view as it was", () => {
		const record = {
			tree: {
				kind: "split",
				direction: "row",
				children: [
					{ kind: "group", paneGroup: "g1", tabs: [TRANSCRIPT], active: TRANSCRIPT },
					{ kind: "group", paneGroup: "g2", tabs: ["side:pi.files.pane"], active: "side:pi.files.pane" },
				],
				sizes: [0.6, 0.4],
			},
			views: { "side:pi.files.pane": { kind: "part", part: "pi.files.pane", piece: ["m", "w"] } },
			lastThing: "g2",
			unseen: [],
		};
		const read = parseAreaGrid(record);
		assert.deepEqual(read?.views, {
			"side:pi.files.pane": { kind: "part", part: "pi.files.pane", tabs: "one", piece: ["m", "w"] },
		});
		assert.equal(read === undefined ? undefined : pendingOf(read), null, "nothing pending");
		assert.equal(read?.lastThing, "g2");
		assert.deepEqual(read?.recent, [], "no pane focused yet");
	});
});
