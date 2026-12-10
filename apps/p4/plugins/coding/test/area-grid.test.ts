// A session's area as the coding app keeps it (`area-grid.ts`): the placement rule (the first view split off to the
// transcript's right at 60/40, later ones as tabs in the group that last took a view, else beside the transcript; a view
// open already stays; without the focus a new tab is active only in a group not focused, and unseen), what a drag
// changes (a view moved into another group makes it the last; the transcript moving doesn't), what a close leaves (the
// transcript whole once the last view goes, the focus to the neighbour), the address's focused view (opened, active,
// seen; the same area when nothing changes; a subagent's conversation in the transcript, kept beside another view),
// and the stored area read back (a trust boundary).

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { ConversationKey } from "@earendil-works/p4/v1";
import { ids } from "@earendil-works/p4/v1/testing";
import { groupOf, groupsOf, type PaneGroupId, type PaneId, splitPane } from "@earendil-works/p4/v1/web";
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

/** The address focusing the transcript on the main conversation. */
const MAIN: AreaFocus = { kind: "transcript", conversation: null };

/** A subagent's conversation. */
const SEVEN: ConversationKey = ids.conversation("7");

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
		const dragged = arranged(two, splitPane(two.tree, notes, groupOfView(two, thing("notes"))!, "bottom"));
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
		const moved = arranged(one, splitPane(one.tree, TRANSCRIPT, side, "left"));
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

	it("shows a subagent's conversation in the transcript, kept while another view has the focus (ERNDL-1631)", () => {
		const reviewer = withFocused(FRESH_AREA, { kind: "transcript", conversation: SEVEN });
		assert.equal(reviewer.conversation, SEVEN, "the subagent's");
		const beside = withFocused(reviewer, view(thing("plan")));
		assert.equal(beside.conversation, SEVEN, "kept beside another view");
		assert.equal(withFocused(beside, { kind: "transcript", conversation: SEVEN }).conversation, SEVEN);
		const back = withFocused(beside, MAIN);
		assert.equal(back.conversation, null, "the main one again");
		assert.equal(groupOf(back.tree, TRANSCRIPT)?.active, TRANSCRIPT);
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
		assert.equal(parseAreaGrid({ ...stored, conversation: "7" })?.conversation, "7", "a subagent's conversation");
		assert.equal(parseAreaGrid({ ...stored, conversation: "x7" })?.conversation, null, "not a conversation's key");
		const { conversation: _none, ...older } = stored;
		assert.equal(parseAreaGrid(older)?.conversation, null, "an area stored before it had one: the main one");
		assert.equal(parseAreaGrid("nonsense"), undefined);
	});
});
