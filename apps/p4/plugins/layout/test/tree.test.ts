// The pane layout's tree (`tree.ts`) as plain functions: opening beside an anchor (a new right split when no other
// group exists), moving within and between groups, splitting at each edge (merging into a split of the same
// direction), closing with the neighbour activated and empty groups collapsed, resizing clamped to the smallest share
// (or what a side has, where a split of many children leaves the pair less: no share reaches 0, a tiny share beside a
// large one included, the tree still reads back), keeping only known panes, and reading a tree from untrusted JSON.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
	closePane,
	closePanes,
	groupOf,
	groupsOf,
	keepPanes,
	MIN_SHARE,
	movePane,
	openPane,
	type PaneGroupId,
	type PaneId,
	type PaneNode,
	panesOf,
	paneTree,
	parsePaneTree,
	resizeSplit,
	splitPane,
	splitRange,
} from "../tree.ts";

/** A test's pane ids and group ids, made here as a host and the tree make theirs. */
const pane = (name: string) => name as PaneId;
const group = (name: string) => name as PaneGroupId;
const [TRANSCRIPT, NOTES, CANVAS, FILES, P1] = ["transcript", "notes", "canvas", "files", "p1"].map(pane);
const [A, B, C, D, E, F, G, H] = ["a", "b", "c", "d", "e", "f", "g", "h"].map(pane);
const [G1, G2, G3] = ["g1", "g2", "g3"].map(group);

/** A row of two groups: `g1` with the transcript, `g2` with notes and canvas (canvas active). */
const TWO: PaneNode = {
	kind: "split",
	direction: "row",
	children: [
		{ kind: "group", paneGroup: G1, tabs: [TRANSCRIPT], active: TRANSCRIPT },
		{ kind: "group", paneGroup: G2, tabs: [NOTES, CANVAS], active: CANVAS },
	],
	sizes: [0.5, 0.5],
};

describe("opening", () => {
	it("splits a new group off to the right of the anchor's when there is no other group", () => {
		const tree = openPane(paneTree([TRANSCRIPT]), NOTES, TRANSCRIPT);
		assert.deepEqual(tree, {
			kind: "split",
			direction: "row",
			children: [
				{ kind: "group", paneGroup: G1, tabs: [TRANSCRIPT], active: TRANSCRIPT },
				{ kind: "group", paneGroup: G2, tabs: [NOTES], active: NOTES },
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
		});
		assert.equal(groupOf(openPane(TWO, NOTES, TRANSCRIPT), NOTES)?.active, NOTES);
		assert.deepEqual(panesOf(openPane(TWO, NOTES, TRANSCRIPT)), panesOf(TWO));
	});
});

describe("moving", () => {
	it("reorders within a group, counting the index in the tabs before the move", () => {
		const tree = movePane(TWO, CANVAS, G2, 0);
		assert.deepEqual(groupOf(tree, CANVAS)?.tabs, [CANVAS, NOTES]);
		assert.deepEqual(groupOf(movePane(tree, CANVAS, G2, 2), CANVAS)?.tabs, [NOTES, CANVAS]);
	});

	it("moves into another group at the index, active there; a group left empty collapses", () => {
		const tree = movePane(TWO, NOTES, G1, 1);
		assert.deepEqual(groupOf(tree, NOTES), {
			kind: "group",
			paneGroup: G1,
			tabs: [TRANSCRIPT, NOTES],
			active: NOTES,
		});
		assert.equal(groupOf(tree, CANVAS)?.active, CANVAS);
		const collapsed = movePane(tree, CANVAS, G1, 0);
		assert.deepEqual(collapsed, {
			kind: "group",
			paneGroup: G1,
			tabs: [CANVAS, TRANSCRIPT, NOTES],
			active: CANVAS,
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
		assert.deepEqual(tree, {
			kind: "split",
			direction: "column",
			children: [
				{ kind: "group", paneGroup: G2, tabs: [NOTES, CANVAS], active: CANVAS },
				{ kind: "group", paneGroup: G3, tabs: [TRANSCRIPT], active: TRANSCRIPT },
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
		assert.deepEqual(tree, { kind: "group", paneGroup: G1, tabs: [TRANSCRIPT], active: TRANSCRIPT });
	});

	it("keeps one empty group when the last pane closes", () => {
		assert.deepEqual(closePane(paneTree([A]), A), { kind: "group", paneGroup: G1, tabs: [], active: null });
	});
});

describe("resizing", () => {
	it("moves the divider by the share, the two beside it changing", () => {
		const tree = resizeSplit(TWO, [], 0, 0.2);
		assert.equal(tree.kind === "split" ? tree.sizes.map((size) => size.toFixed(2)).join() : "", "0.70,0.30");
	});

	it("clamps each side to the smallest share", () => {
		for (const delta of [5, -5]) {
			const tree = resizeSplit(TWO, [], 0, delta);
			if (tree.kind !== "split") assert.fail("still a split");
			assert.ok(Math.min(...tree.sizes) >= MIN_SHARE - 1e-9);
			assert.ok(Math.abs(tree.sizes[0]! + tree.sizes[1]! - 1) < 1e-9);
		}
	});

	// Astra's round-2 probe: a share far smaller than its neighbour's, which subtracting rounded to 0.
	it("keeps a tiny share beside a large one in a split of 56, so the resized tree reads back", () => {
		const panes = Array.from({ length: 56 }, (_, i) => pane(`p${i}`));
		let tree: PaneNode = splitPane(paneTree(panes), P1, G1, "right");
		for (const pane of panes.slice(2)) tree = splitPane(tree, pane, G2, "right");
		if (tree.kind !== "split") assert.fail("a split");
		assert.ok(tree.sizes[1]! < 1e-15, "one side tiny");
		assert.ok(parsePaneTree(tree));
		for (const delta of [0.01, -0.01, 5, -5]) {
			const resized = resizeSplit(tree, [], 0, delta);
			if (resized.kind !== "split") assert.fail("still a split");
			assert.ok(resized.sizes[1]! >= tree.sizes[1]!, `${delta}: ${resized.sizes.slice(0, 2)}`);
			assert.ok(parsePaneTree(JSON.parse(JSON.stringify(resized))), `${delta}: reads back`);
		}
	});

	// Astra's round-2 control: every divider of eight, both ways, small and large moves.
	it("moves every divider of a split of eight within the floor, keeping the pair's sum and reading back", () => {
		let tree: PaneNode = paneTree([A, B, C, D, E, F, G, H]);
		for (const pane of [B, C, D, E, F, G, H]) tree = splitPane(tree, pane, G1, "right");
		if (tree.kind !== "split") assert.fail("a split");
		for (let index = 0; index + 1 < tree.sizes.length; index++) {
			for (const delta of [-100, -1, -0.01, 0, 0.01, 1, 100]) {
				const resized = resizeSplit(tree, [], index, delta);
				if (resized.kind !== "split") assert.fail("still a split");
				assert.ok(parsePaneTree(JSON.parse(JSON.stringify(resized))));
				const floor = Math.min(MIN_SHARE, tree.sizes[index]!, tree.sizes[index + 1]!);
				const [before, after] = [resized.sizes[index]!, resized.sizes[index + 1]!];
				assert.ok(before >= floor - 1e-14 && after >= floor - 1e-14, `${index} ${delta}`);
				const sum = tree.sizes[index]! + tree.sizes[index + 1]!;
				assert.ok(Math.abs(before + after - sum) < 1e-14, `${index} ${delta}`);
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
			const resized = resizeSplit(tree, [], 0, delta);
			if (resized.kind !== "split") assert.fail("still a split");
			const least = Math.min(tree.sizes[0]!, tree.sizes[1]!);
			assert.ok(Math.min(resized.sizes[0]!, resized.sizes[1]!) >= least - 1e-12, `${delta}: ${resized.sizes}`);
			assert.deepEqual(parsePaneTree(JSON.parse(JSON.stringify(resized))), resized);
		}
	});

	it("resizes a nested split by its path", () => {
		const nested = splitPane(TWO, NOTES, G2, "bottom");
		const tree = resizeSplit(nested, [1], 0, -0.1);
		const inner = tree.kind === "split" ? tree.children[1] : undefined;
		assert.equal(inner?.kind === "split" ? inner.sizes.map((size) => size.toFixed(2)).join() : "", "0.40,0.60");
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
			{ kind: "group", paneGroup: G1, tabs: [A, B, C], active: B },
			{ kind: "group", paneGroup: G2, tabs: [D], active: D },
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
		const wide: PaneNode = { kind: "group", paneGroup: G1, tabs: [A, B, C, D], active: B };
		assert.deepEqual(closePanes(wide, [B, C], undefined).tree, { ...wide, tabs: [A, D], active: D });
		assert.deepEqual(closePanes(wide, [B, C, D], undefined).tree, { ...wide, tabs: [A], active: A });
		assert.deepEqual(closePanes(tree, [D], undefined).tree, tree.children[0]);
		const many = Array.from({ length: 2000 }, (_, at) => `p${at}` as PaneId);
		const band: PaneNode = { kind: "group", paneGroup: G1, tabs: many, active: many[0]! };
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
