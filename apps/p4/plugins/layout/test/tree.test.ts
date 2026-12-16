// The pane layout's tree (`tree.ts`) as plain functions: opening beside an anchor (a new right split when no other
// group exists), moving within and between groups before an anchor tab (last where the anchor left), splitting at each
// edge (merging into a split of the same direction), closing with the neighbour activated and empty groups collapsed
// (a closed group's share to its neighbour before it, else after it),
// resizing by a group on each side of a split, clamped to the smallest share (or what a side has, where a split of many
// children leaves the pair less: no share reaches 0, a tiny share beside a large one included, the tree still reads
// back), keeping only known panes, reading a tree from untrusted JSON, and each edit (`applyPaneEdit`) applied by id
// to the host's whole tree: hidden panes kept, a tree changed since the edit was made still taking it, an edit that no
// longer fits leaving the tree itself (a kept pending tab among them); and a group's pending tab (opened in a group,
// the next one taking its place, kept, gone with its close, carried by a move into a group without one, marked once a
// host placed it, read back from JSON, a tree stored before pending tabs with none).

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
	applyPaneEdit,
	closePane,
	closePanes,
	groupOf,
	groupsOf,
	keepPane,
	keepPanes,
	MIN_SHARE,
	markPending,
	movePane,
	neighbourOf,
	openPane,
	openPending,
	type PaneEdit,
	type PaneGroupId,
	type PaneId,
	type PaneNode,
	type PaneSplit,
	pairShare,
	panesOf,
	paneTree,
	parsePaneTree,
	splitPane,
	splitRange,
	zoomedGroup,
	zoomPane,
} from "../tree.ts";

/** A test's pane ids and group ids, made here as a host and the tree make theirs. */
const pane = (name: string) => name as PaneId;
const group = (name: string) => name as PaneGroupId;
const [TRANSCRIPT, NOTES, CANVAS, FILES, P1] = ["transcript", "notes", "canvas", "files", "p1"].map(pane);
const [A, B, C, D, E, F, G, H] = ["a", "b", "c", "d", "e", "f", "g", "h"].map(pane);
const [G1, G2, G3] = ["g1", "g2", "g3"].map(group);

/** A group id made after a host's first tree (`freshGroupId`). */
const FRESH = /^g-[0-9a-f]{16}$/;

/** A row of two groups: `g1` with the transcript, `g2` with notes and canvas (canvas active). */
const TWO: PaneNode = {
	kind: "split",
	direction: "row",
	children: [
		{ kind: "group", paneGroup: G1, tabs: [TRANSCRIPT], active: TRANSCRIPT, pending: null },
		{ kind: "group", paneGroup: G2, tabs: [NOTES, CANVAS], active: CANVAS, pending: null },
	],
	sizes: [0.5, 0.5],
};

describe("opening", () => {
	it("splits a new group off to the right of the anchor's when there is no other group", () => {
		const tree = openPane(paneTree([TRANSCRIPT]), NOTES, TRANSCRIPT);
		const added = groupOf(tree, NOTES)!.paneGroup;
		assert.match(added, FRESH, "a fresh group id");
		assert.deepEqual(tree, {
			kind: "split",
			direction: "row",
			children: [
				{ kind: "group", paneGroup: G1, tabs: [TRANSCRIPT], active: TRANSCRIPT, pending: null },
				{ kind: "group", paneGroup: added, tabs: [NOTES], active: NOTES, pending: null },
			],
			sizes: [0.5, 0.5],
		});
	});

	it("adds to the group beside the anchor, active; an open pane is only activated", () => {
		const tree = openPane(TWO, FILES, TRANSCRIPT);
		assert.deepEqual(groupOf(tree, FILES), {
			kind: "group",
			paneGroup: G2,
			tabs: [NOTES, CANVAS, FILES],
			active: FILES,
			pending: null,
		});
		assert.equal(groupOf(openPane(TWO, NOTES, TRANSCRIPT), NOTES)?.active, NOTES);
		assert.deepEqual(panesOf(openPane(TWO, NOTES, TRANSCRIPT)), panesOf(TWO));
	});
});

describe("moving", () => {
	it("reorders within a group before the anchor tab, last without one", () => {
		const tree = movePane(TWO, CANVAS, G2, NOTES);
		assert.deepEqual(groupOf(tree, CANVAS)?.tabs, [CANVAS, NOTES]);
		assert.deepEqual(groupOf(movePane(tree, CANVAS, G2, null), CANVAS)?.tabs, [NOTES, CANVAS]);
		assert.deepEqual(groupOf(movePane(tree, CANVAS, G2, CANVAS), CANVAS)?.tabs, [CANVAS, NOTES], "before itself");
	});

	it("puts the pane last when the anchor left the group, and leaves the tree when the pane or group is gone", () => {
		assert.deepEqual(groupOf(movePane(TWO, TRANSCRIPT, G2, FILES), TRANSCRIPT)?.tabs, [NOTES, CANVAS, TRANSCRIPT]);
		assert.equal(movePane(TWO, FILES, G2, null), TWO);
		assert.equal(movePane(TWO, NOTES, G3, null), TWO);
	});

	it("moves into another group before the anchor, active there; a group left empty collapses", () => {
		const tree = movePane(TWO, NOTES, G1, null);
		assert.deepEqual(groupOf(tree, NOTES), {
			kind: "group",
			paneGroup: G1,
			tabs: [TRANSCRIPT, NOTES],
			active: NOTES,
			pending: null,
		});
		assert.equal(groupOf(tree, CANVAS)?.active, CANVAS);
		const collapsed = movePane(tree, CANVAS, G1, TRANSCRIPT);
		assert.deepEqual(collapsed, {
			kind: "group",
			paneGroup: G1,
			tabs: [CANVAS, TRANSCRIPT, NOTES],
			active: CANVAS,
			pending: null,
		});
	});
});

describe("splitting", () => {
	it("splits a group at each edge: left and right in a row, top and bottom in a column", () => {
		for (const [edge, direction, first] of [
			["left", "row", NOTES],
			["right", "row", CANVAS],
			["top", "column", NOTES],
			["bottom", "column", CANVAS],
		] as const) {
			const tree = splitPane(paneTree([CANVAS, NOTES]), NOTES, G1, edge);
			assert.equal(tree.kind, "split");
			if (tree.kind !== "split") continue;
			assert.equal(tree.direction, direction, edge);
			assert.deepEqual(panesOf(tree)[0], first, edge);
			assert.deepEqual(tree.sizes, [0.5, 0.5]);
		}
	});

	it("merges a split of the row's direction into the row, the split group's share halved", () => {
		const tree = splitPane(TWO, NOTES, G2, "right");
		assert.equal(tree.kind, "split");
		if (tree.kind !== "split") return;
		assert.deepEqual(
			groupsOf(tree).map((group) => group.tabs),
			[[TRANSCRIPT], [CANVAS], [NOTES]],
		);
		assert.deepEqual(tree.sizes, [0.5, 0.25, 0.25]);
	});

	it("leaves the tree when the pane is its group's only tab, split onto itself", () => {
		assert.equal(splitPane(TWO, TRANSCRIPT, G1, "right"), TWO);
	});

	it("collapses the pane's old group when it leaves it empty", () => {
		const tree = splitPane(TWO, TRANSCRIPT, G2, "bottom");
		const added = groupOf(tree, TRANSCRIPT)!.paneGroup;
		assert.match(added, FRESH, "a fresh group id");
		assert.deepEqual(tree, {
			kind: "split",
			direction: "column",
			children: [
				{ kind: "group", paneGroup: G2, tabs: [NOTES, CANVAS], active: CANVAS, pending: null },
				{ kind: "group", paneGroup: added, tabs: [TRANSCRIPT], active: TRANSCRIPT, pending: null },
			],
			sizes: [0.5, 0.5],
		});
	});
});

describe("closing", () => {
	it("activates the tab after the closed one, else the one before", () => {
		const three = paneTree([A, B, C]);
		assert.equal(groupOf(closePane({ ...three, active: B }, B), A)?.active, C);
		assert.equal(groupOf(closePane({ ...three, active: C }, C), A)?.active, B);
	});

	it("collapses an empty group and the split it leaves with one child", () => {
		const tree = closePane(closePane(TWO, NOTES), CANVAS);
		assert.deepEqual(tree, { kind: "group", paneGroup: G1, tabs: [TRANSCRIPT], active: TRANSCRIPT, pending: null });
	});

	it("gives a closed group's share to its neighbour before it, else after it, the others keeping theirs", () => {
		const middle = closePane(THREE, B);
		assert.deepEqual(middle.kind === "split" ? middle.sizes : [], [0.5, 0.5], "b's quarter to a");
		const first = closePane(THREE, A);
		assert.deepEqual(first.kind === "split" ? first.sizes : [], [0.5, 0.5], "a's quarter to b");
		const last = closePanes(THREE, [C, D], undefined).tree;
		assert.deepEqual(last.kind === "split" ? last.sizes : [], [0.25, 0.75], "c's half to b");
	});

	it("keeps one empty group when the last pane closes, under a fresh id", () => {
		const tree = closePane(paneTree([A]), A);
		assert.deepEqual(tree.kind === "group" ? [tree.tabs, tree.active] : [], [[], null]);
		assert.match(tree.kind === "group" ? tree.paneGroup : "", FRESH, "not g1 again");
	});
});

/**
 * `tree` with the boundary after child `index` of the split at `path` (child indexes from the root) moved by `delta`, a
 * share of the split's size: the layout's resize edit for that divider, applied.
 */
function resized(tree: PaneNode, path: readonly number[], index: number, delta: number): PaneNode {
	let split = tree;
	for (const at of path) split = (split as PaneSplit).children[at]!;
	if (split.kind !== "split") return tree;
	const firstGroup = (node: PaneNode) => groupsOf(node)[0]!.paneGroup;
	return applyPaneEdit(tree, {
		kind: "resize",
		direction: split.direction,
		first: firstGroup(split.children[index]!),
		second: firstGroup(split.children[index + 1]!),
		share: pairShare(split.sizes[index]!, split.sizes[index + 1]!, delta),
	});
}

describe("resizing", () => {
	it("moves the divider by the share, the two beside it changing", () => {
		const tree = resized(TWO, [], 0, 0.2);
		assert.equal(tree.kind === "split" ? tree.sizes.map((size) => size.toFixed(2)).join() : "", "0.70,0.30");
	});

	it("clamps each side to the smallest share", () => {
		for (const delta of [5, -5]) {
			const tree = resized(TWO, [], 0, delta);
			if (tree.kind !== "split") assert.fail("still a split");
			assert.ok(Math.min(...tree.sizes) >= MIN_SHARE - 1e-9);
			assert.ok(Math.abs(tree.sizes[0]! + tree.sizes[1]! - 1) < 1e-9);
		}
	});

	// Astra's round-2 probe: a share far smaller than its neighbour's, which subtracting rounded to 0.
	it("keeps a tiny share beside a large one in a split of 56, so the resized tree reads back", () => {
		const panes = Array.from({ length: 56 }, (_, i) => pane(`p${i}`));
		let tree: PaneNode = splitPane(paneTree(panes), P1, G1, "right");
		const second = groupOf(tree, P1)!.paneGroup;
		for (const pane of panes.slice(2)) tree = splitPane(tree, pane, second, "right");
		if (tree.kind !== "split") assert.fail("a split");
		assert.ok(tree.sizes[1]! < 1e-15, "one side tiny");
		assert.ok(parsePaneTree(tree));
		for (const delta of [0.01, -0.01, 5, -5]) {
			const after = resized(tree, [], 0, delta);
			if (after.kind !== "split") assert.fail("still a split");
			assert.ok(after.sizes[1]! >= tree.sizes[1]!, `${delta}: ${after.sizes.slice(0, 2)}`);
			assert.ok(parsePaneTree(JSON.parse(JSON.stringify(after))), `${delta}: reads back`);
		}
	});

	// Astra's round-2 control: every divider of eight, both ways, small and large moves.
	it("moves every divider of a split of eight within the floor, keeping the pair's sum and reading back", () => {
		let tree: PaneNode = paneTree([A, B, C, D, E, F, G, H]);
		for (const pane of [B, C, D, E, F, G, H]) tree = splitPane(tree, pane, G1, "right");
		if (tree.kind !== "split") assert.fail("a split");
		for (let index = 0; index + 1 < tree.sizes.length; index++) {
			for (const delta of [-100, -1, -0.01, 0, 0.01, 1, 100]) {
				const after = resized(tree, [], index, delta);
				if (after.kind !== "split") assert.fail("still a split");
				assert.ok(parsePaneTree(JSON.parse(JSON.stringify(after))));
				const floor = Math.min(MIN_SHARE, tree.sizes[index]!, tree.sizes[index + 1]!);
				const [first, second] = [after.sizes[index]!, after.sizes[index + 1]!];
				assert.ok(first >= floor - 1e-14 && second >= floor - 1e-14, `${index} ${delta}`);
				const sum = tree.sizes[index]! + tree.sizes[index + 1]!;
				assert.ok(Math.abs(first + second - sum) < 1e-14, `${index} ${delta}`);
			}
		}
	});

	// Astra's round-1 probe.
	it("keeps every share above 0 in a split of six, so the resized tree reads back", () => {
		let tree: PaneNode = paneTree([A, B, C, D, E, F]);
		for (const pane of [B, C, D, E, F]) tree = splitPane(tree, pane, G1, "right");
		if (tree.kind !== "split") assert.fail("a split");
		// The first two hold less than twice the smallest share together.
		assert.ok(tree.sizes[0]! + tree.sizes[1]! < 2 * MIN_SHARE);
		for (const delta of [0.01, -0.01, 5, -5]) {
			const after = resized(tree, [], 0, delta);
			if (after.kind !== "split") assert.fail("still a split");
			const least = Math.min(tree.sizes[0]!, tree.sizes[1]!);
			assert.ok(Math.min(after.sizes[0]!, after.sizes[1]!) >= least - 1e-12, `${delta}: ${after.sizes}`);
			assert.deepEqual(parsePaneTree(JSON.parse(JSON.stringify(after))), after);
		}
	});

	it("resizes a nested split, found by a group on each side", () => {
		const nested = splitPane(TWO, NOTES, G2, "bottom");
		const tree = resized(nested, [1], 0, -0.1);
		const inner = tree.kind === "split" ? tree.children[1] : undefined;
		assert.equal(inner?.kind === "split" ? inner.sizes.map((size) => size.toFixed(2)).join() : "", "0.40,0.60");
		assert.equal(tree.kind === "split" ? tree.sizes.join() : "", "0.5,0.5", "the outer split keeps its shares");
	});
});

/** A row of three groups, `g1` (a), `g2` (b, hidden from the view in the edit cases), `g3` (c), a third each. */
const THREE: PaneNode = {
	kind: "split",
	direction: "row",
	children: [
		{ kind: "group", paneGroup: G1, tabs: [A], active: A, pending: null },
		{ kind: "group", paneGroup: G2, tabs: [B], active: B, pending: null },
		{ kind: "group", paneGroup: G3, tabs: [C, D], active: C, pending: null },
	],
	sizes: [0.25, 0.25, 0.5],
};

describe("applyPaneEdit", () => {
	it("shows a tab; the tree itself when it is shown already or gone", () => {
		assert.equal(groupOf(applyPaneEdit(THREE, { kind: "activate", pane: D }), D)?.active, D);
		assert.equal(applyPaneEdit(THREE, { kind: "activate", pane: C }), THREE);
		assert.equal(applyPaneEdit(THREE, { kind: "activate", pane: E }), THREE);
	});

	it("moves before an anchor and splits off, a hidden pane elsewhere kept", () => {
		const moved = applyPaneEdit(THREE, { kind: "move", pane: A, paneGroup: G3, before: D });
		assert.deepEqual(panesOf(moved), [B, C, A, D]);
		const split = applyPaneEdit(THREE, { kind: "split", pane: D, paneGroup: G3, edge: "bottom" });
		assert.deepEqual(panesOf(split), [A, B, C, D]);
		assert.equal(groupOf(split, D)?.tabs.length, 1);
	});

	// Page audit round 2 (files-layout): the drop's index counted drawn tabs against the stored group, which held a
	// hidden tab before them, so the pane landed one place off.
	it("drops before the drawn tab it names, a hidden tab before it in the group", () => {
		const group: PaneNode = { kind: "group", paneGroup: G1, tabs: [B, C, D, A], active: C, pending: null };
		// The view hides b: drawn c, d, a; the drop lands between c and d.
		const moved = applyPaneEdit(group, { kind: "move", pane: A, paneGroup: G1, before: D });
		assert.deepEqual(moved.kind === "group" ? moved.tabs : [], [B, C, A, D]);
	});

	it("resizes the two shown neighbours around a hidden one, which keeps its share", () => {
		// Drawn: a and c (b hidden); the divider between them moves c's room to a.
		const edit: PaneEdit = { kind: "resize", direction: "row", first: G1, second: G3, share: 0.5 };
		const tree = applyPaneEdit(THREE, edit);
		assert.deepEqual(tree.kind === "split" ? tree.sizes : [], [0.375, 0.25, 0.375]);
	});

	// The contexts report's C4: a resize made from the tree at the drag's start replaced a pane added meanwhile.
	it("applies a resize to the tree as it is at release: a group added between the two since keeps its share", () => {
		const edit: PaneEdit = { kind: "resize", direction: "row", first: G1, second: G3, share: 0.6 };
		const added = splitPane(THREE, D, G1, "right");
		const tree = applyPaneEdit(added, edit);
		assert.deepEqual(panesOf(tree), [A, D, B, C]);
		if (tree.kind !== "split" || added.kind !== "split") assert.fail("a split");
		assert.equal(tree.sizes[1], added.sizes[1], "the new group's share");
		assert.ok(Math.abs(tree.sizes[0]! / (tree.sizes[0]! + tree.sizes[3]!) - 0.6) < 1e-12);
	});

	it("leaves the tree when a resize no longer fits: a group gone, the groups in another order or direction", () => {
		const edit: PaneEdit = { kind: "resize", direction: "row", first: G1, second: G3, share: 0.6 };
		assert.equal(applyPaneEdit(THREE, { ...edit, second: group("g9") }), THREE);
		assert.equal(applyPaneEdit(THREE, { ...edit, first: G3, second: G1 }), THREE);
		assert.equal(applyPaneEdit(THREE, { ...edit, direction: "column" }), THREE);
	});

	// Astra, ERNDL-1790 round 1: a split made after a group closed took the gone group's id again, so a resize begun
	// before the close resized the new split.
	it("never gives a new group a gone group's id: a resize begun before a close and a new split fits nothing", () => {
		const start = openPane(paneTree([A]), B, A);
		const edit: PaneEdit = {
			kind: "resize",
			direction: "row",
			first: groupOf(start, A)!.paneGroup,
			second: groupOf(start, B)!.paneGroup,
			share: 0.7,
		};
		const changed = openPane(closePanes(start, [B], A).tree, C, A);
		assert.notEqual(groupOf(changed, C)?.paneGroup, edit.second, "a new id for the new group");
		assert.equal(applyPaneEdit(changed, edit), changed, "the stale resize fits nothing");
	});

	it("leaves the tree when a move or split no longer fits: its pane or group gone, a lone tab split onto itself", () => {
		assert.equal(applyPaneEdit(THREE, { kind: "move", pane: E, paneGroup: G1, before: null }), THREE);
		assert.equal(applyPaneEdit(THREE, { kind: "move", pane: A, paneGroup: group("g9"), before: null }), THREE);
		assert.equal(applyPaneEdit(THREE, { kind: "split", pane: A, paneGroup: G1, edge: "left" }), THREE);
	});
});

describe("keeping and reading", () => {
	it("keeps only the panes the app still has, tidied; null when none is left", () => {
		assert.deepEqual(
			keepPanes(TWO, (pane) => pane !== NOTES && pane !== CANVAS),
			{
				kind: "group",
				paneGroup: G1,
				tabs: [TRANSCRIPT],
				active: TRANSCRIPT,
				pending: null,
			},
		);
		assert.equal(
			keepPanes(TWO, () => false),
			null,
		);
		assert.equal(groupOf(keepPanes(TWO, (pane) => pane !== CANVAS)!, NOTES)?.active, NOTES);
	});

	it("reads a tree from JSON, refusing what is not one", () => {
		assert.deepEqual(parsePaneTree(JSON.parse(JSON.stringify(TWO))), TWO);
		assert.equal(parsePaneTree({ kind: "split", direction: "diagonal", children: [], sizes: [] }), undefined);
		assert.equal(parsePaneTree({ kind: "group", paneGroup: "g1", tabs: [1], active: null }), undefined);
		assert.equal(parsePaneTree({ ...TWO, sizes: [1] }), undefined);
		assert.equal(parsePaneTree("tree"), undefined);
		// A pane twice, or a group id twice: not a tree this module made.
		assert.equal(parsePaneTree({ ...TWO, children: [TWO.children[1], TWO.children[1]] }), undefined);
		// An active tab that is none of the tabs: the first is active.
		assert.equal(groupOf(parsePaneTree({ kind: "group", paneGroup: "g1", tabs: ["a"], active: "z" })!, A)?.active, A);
	});
});

describe("closePanes", () => {
	const tree: PaneNode = {
		kind: "split",
		direction: "row",
		sizes: [0.5, 0.5],
		children: [
			{ kind: "group", paneGroup: G1, tabs: [A, B, C], active: B, pending: null },
			{ kind: "group", paneGroup: G2, tabs: [D], active: D, pending: null },
		],
	};

	it("keeps the focus when it stays", () => {
		assert.deepEqual(closePanes(tree, [C], D).focus, D);
	});

	it("moves the focus to the pane its group shows next, else the nearest left after it, else before", () => {
		assert.equal(closePanes(tree, [B], B).focus, C);
		assert.equal(closePanes(tree, [A, B, C], B).focus, D);
		assert.equal(closePanes(tree, [D], D).focus, C);
		assert.equal(closePanes(tree, [A, B, C, D], A).focus, undefined);
	});

	// Page audit round 2 (files-layout P12): a band of N tabs closed together was N passes over the tree.
	it("closes many in one pass: the group shows its nearest tab left, the right one first; emptied groups go", () => {
		const wide: PaneNode = { kind: "group", paneGroup: G1, tabs: [A, B, C, D], active: B, pending: null };
		assert.deepEqual(closePanes(wide, [B, C], undefined).tree, { ...wide, tabs: [A, D], active: D });
		assert.deepEqual(closePanes(wide, [B, C, D], undefined).tree, { ...wide, tabs: [A], active: A });
		assert.deepEqual(closePanes(tree, [D], undefined).tree, tree.children[0]);
		const many = Array.from({ length: 2000 }, (_, at) => `p${at}` as PaneId);
		const band: PaneNode = { kind: "group", paneGroup: G1, tabs: many, active: many[0]!, pending: null };
		assert.deepEqual(closePanes(band, many.slice(0, 1999), undefined).tree, {
			...band,
			tabs: [many[1999]],
			active: many[1999],
		});
	});
});

// Page audit round 2 (files-layout P10): the splitter announced 10 to 90 whatever the pair could reach.
describe("splitRange", () => {
	it("is what a resize can reach: from the least share to the pair less it; fixed when neither can move", () => {
		assert.deepEqual(splitRange(0.5, 0.5), { least: MIN_SHARE, min: MIN_SHARE, max: 0.9, fixed: false });
		const small = splitRange(0.05, 0.05);
		assert.deepEqual([small.min, small.max, small.fixed], [0.05, 0.05, true]);
		const uneven = splitRange(0.05, 0.4);
		assert.deepEqual([uneven.min, Math.round(uneven.max * 100)], [0.05, 40]);
	});
});

describe("zooming", () => {
	it("zooms the group of a pane, one at most, and none again; an unknown pane changes nothing", () => {
		const zoomed = applyPaneEdit(TWO, { kind: "zoom", pane: CANVAS });
		assert.equal(zoomedGroup(zoomed)?.paneGroup, G2);
		const moved = applyPaneEdit(zoomed, { kind: "zoom", pane: TRANSCRIPT });
		assert.deepEqual(
			groupsOf(moved).map((each) => [each.paneGroup, each.zoomed === true]),
			[
				[G1, true],
				[G2, false],
			],
			"the other group no longer zoomed",
		);
		assert.equal(zoomedGroup(applyPaneEdit(moved, { kind: "zoom", pane: null })), undefined);
		assert.equal(zoomPane(TWO, pane("gone")), TWO);
		assert.equal(zoomPane(zoomed, CANVAS), zoomed, "zoomed already: the tree itself");
	});

	it("keeps the zoom across other edits, drops it with its group, and reads it back from JSON", () => {
		const zoomed = zoomPane(TWO, NOTES);
		assert.equal(zoomedGroup(applyPaneEdit(zoomed, { kind: "activate", pane: NOTES }))?.paneGroup, G2);
		assert.equal(zoomedGroup(closePanes(zoomed, [NOTES, CANVAS], undefined).tree), undefined);
		assert.equal(zoomedGroup(parsePaneTree(JSON.parse(JSON.stringify(zoomed)))!)?.paneGroup, G2);
		assert.equal(zoomedGroup(parsePaneTree(JSON.parse(JSON.stringify(TWO)))!), undefined, "stored before zoom");
	});
});

describe("neighbours", () => {
	/** A row: g1 left; then a column of g2 above g3 on the right. */
	const L: PaneNode = {
		kind: "split",
		direction: "row",
		sizes: [0.5, 0.5],
		children: [
			{ kind: "group", paneGroup: G1, tabs: [A], active: A, pending: null },
			{
				kind: "split",
				direction: "column",
				sizes: [0.5, 0.5],
				children: [
					{ kind: "group", paneGroup: G2, tabs: [B], active: B, pending: null },
					{ kind: "group", paneGroup: G3, tabs: [C, D], active: C, pending: null },
				],
			},
		],
	};

	it("finds the group beside a pane's in each direction, none at the tree's edge", () => {
		assert.equal(neighbourOf(L, A, "right")?.paneGroup, G2, "of two on the right, the first in the tree's order");
		assert.equal(neighbourOf(L, A, "left"), undefined);
		assert.equal(neighbourOf(L, A, "up"), undefined);
		assert.equal(neighbourOf(L, B, "down")?.paneGroup, G3);
		assert.equal(neighbourOf(L, D, "up")?.paneGroup, G2, "any tab of the group");
		assert.equal(neighbourOf(L, C, "left")?.paneGroup, G1);
		assert.equal(neighbourOf(L, C, "down"), undefined);
		assert.equal(neighbourOf(L, pane("gone"), "left"), undefined);
		assert.equal(neighbourOf(paneTree([A]), A, "right"), undefined, "a lone group");
	});

	it("takes the group sharing most of the edge, by the shares", () => {
		// A column on the left (g1 the top 0.8, g2 the bottom 0.2) beside g3: from g3 leftwards, g1.
		const tree: PaneNode = {
			kind: "split",
			direction: "row",
			sizes: [0.5, 0.5],
			children: [
				{
					kind: "split",
					direction: "column",
					sizes: [0.8, 0.2],
					children: [
						{ kind: "group", paneGroup: G1, tabs: [A], active: A, pending: null },
						{ kind: "group", paneGroup: G2, tabs: [B], active: B, pending: null },
					],
				},
				{ kind: "group", paneGroup: G3, tabs: [C], active: C, pending: null },
			],
		};
		assert.equal(neighbourOf(tree, C, "left")?.paneGroup, G1);
		assert.equal(neighbourOf(tree, B, "right")?.paneGroup, G3);
	});
});

describe("a group's pending tab", () => {
	it("opens as a group's last tab, pending and active; the next takes its place, the one before closed", () => {
		const one = openPending(TWO, A, G2);
		assert.equal(one.replaced, null);
		assert.deepEqual(groupOf(one.tree, A), {
			kind: "group",
			paneGroup: G2,
			tabs: [NOTES, CANVAS, A],
			active: A,
			pending: A,
		});
		const two = openPending(one.tree, B, G2);
		assert.equal(two.replaced, A);
		assert.deepEqual(groupOf(two.tree, B)?.tabs, [NOTES, CANVAS, B], "in its place");
		assert.equal(groupOf(two.tree, B)?.pending, B);
	});

	it("leaves a pane open already as it was but active, and an unknown group alone", () => {
		const one = openPending(TWO, A, G2).tree;
		const again = openPending(one, NOTES, G2);
		assert.equal(again.replaced, null);
		assert.equal(groupOf(again.tree, NOTES)?.active, NOTES);
		assert.equal(groupOf(again.tree, NOTES)?.pending, A, "the pending one stays");
		assert.equal(openPending(TWO, A, G3).tree, TWO);
	});

	it("is kept, and goes with its close", () => {
		const one = openPending(TWO, A, G2).tree;
		assert.equal(groupOf(keepPane(one, A), A)?.pending, null);
		assert.equal(keepPane(one, NOTES), one, "nothing to keep: the same tree");
		assert.equal(
			groupOf(applyPaneEdit(one, { kind: "keep", pane: A }), A)?.pending,
			null,
			"the person's keep, an edit",
		);
		assert.equal(applyPaneEdit(one, { kind: "keep", pane: NOTES }), one);
		assert.equal(groupOf(closePane(one, A), NOTES)?.pending, null);
		assert.equal(groupOf(keepPanes(one, (each) => each !== A)!, NOTES)?.pending, null);
	});

	it("stays pending moved or split off into a group without one", () => {
		const one = openPending(TWO, A, G2).tree;
		assert.equal(groupOf(movePane(one, A, G1, TRANSCRIPT), A)?.pending, A, "moved");
		assert.equal(groupOf(splitPane(one, A, G2, "bottom"), A)?.pending, A, "split off");
		const both = openPending(one, B, G1).tree;
		assert.equal(groupOf(movePane(both, A, G1, null), A)?.pending, B, "a group with its own keeps it");
	});

	it("is marked once a host placed it, the group's pending one before closed", () => {
		const placed = openPane(openPending(TWO, A, G2).tree, B, TRANSCRIPT);
		const marked = markPending(placed, B);
		assert.equal(marked.replaced, A);
		assert.equal(groupOf(marked.tree, B)?.pending, B);
		assert.equal(groupOf(marked.tree, A), undefined, "the one before closed");
	});

	it("reads back from JSON, a tree stored before pending tabs with none", () => {
		const one = openPending(TWO, A, G2).tree;
		assert.deepEqual(parsePaneTree(JSON.parse(JSON.stringify(one))), one);
		assert.equal(
			groupOf(parsePaneTree({ kind: "group", paneGroup: "g1", tabs: ["a"], active: "a" })!, A)?.pending,
			null,
		);
		assert.equal(
			groupOf(parsePaneTree({ kind: "group", paneGroup: "g1", tabs: ["a"], active: "a", pending: "z" })!, A)
				?.pending,
			null,
			"a pending tab the group lacks",
		);
	});
});
