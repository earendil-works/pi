// The moves of a session's area (`area-moves.ts`) in a page, over a route of the test's own: a view the address
// focuses that the stored area lacks is written into it, and a view shown as the area mounts (`seen`, its passive
// effect) composes with that write (page audit round 2, coding D6: the frame's write of the address's area ran after
// the view's `seen` and put the view's unseen mark back); a move inside a view of a side entry with a tab per piece
// focuses that piece's tab, the first one staying open; the pending tab opens in a step, the next pending one takes its
// place in place while it is shown, and the person's keep (a change of the tree) keeps it, the next pending one then a
// tab of its own; an entry picked from a group's "+" menu is placed from that group (from one without the transcript a tab of it), a
// step, and with no group named (a phone's strip) where its placement says; on a phone closing the shown view shows the
// view shown before it, not Chat, in place.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { DESKTOP, PHONE } from "@earendil-works/pi-roam/v1/testing";
import { componentPage } from "@earendil-works/pi-roam/v1/testing/component";
import { type SidePartToken, useHostedRoute } from "@earendil-works/pi-roam/v1/web";
import { groupOf, groupsOf, type PaneId } from "@earendil-works/pi-roam/v1/web/layout";
import type { SessionPart, SessionSide } from "@earendil-works/pi-roam/v1/web/transcript";
import { waitFor } from "@testing-library/dom";
import { useEffect, useState } from "react";
import { codingRoute } from "../app-route.ts";
import { type AreaGrid, FRESH_AREA, openView, paneOfView, TRANSCRIPT } from "../area-grid.ts";
import { type AreaActions, useAreaMoves } from "../area-moves.ts";
import { messages } from "../messages.ts";
import type { SidePart } from "../session-parts.ts";

/** A side entry named `part`, placed `placement` the first time, with `tabs` (left out: one). */
function entry(part: string, placement: SidePart["placement"], tabs: SidePart["tabs"] = "one"): SidePart {
	const made: SessionPart = {
		slot: "side",
		part,
		title: messages.message("chat"),
		icon: () => null,
		component: () => null,
		pieceOf: (value) => (typeof value === "string" ? [value] : []),
		placement,
		opens: "menu",
		tabs,
		keepMounted: false,
		tabTitle: () => undefined,
	};
	return made as SidePart;
}

const X = { kind: "part", part: "acme.x", tabs: "one", piece: [] } as const;
const Y = { kind: "part", part: "acme.y", tabs: "one", piece: [] } as const;
const Z = { kind: "part", part: "acme.z", tabs: "each", piece: ["a"] } as const;
const ENTRIES = [entry(X.part, "beside"), entry(Y.part, "below"), entry(Z.part, "grouped", "each")];

/** The pane pending in `grid`'s tree, if any (one at most in these cases). */
function pendingOf(grid: AreaGrid): PaneId | null {
	return groupsOf(grid.tree).find((group) => group.pending !== null)?.pending ?? null;
}

/** Z's token, opening it at a piece of one segment. */
const Z_TOKEN = { part: Z.part } as SidePartToken<string>;

/** The stored area as the test sees it after each write. */
let stored: AreaGrid = FRESH_AREA;

/** A view shown as the area mounts: no longer unseen (as the area's views say on their first show). */
function Shown({ act, pane }: { readonly act: AreaActions; readonly pane: ReturnType<typeof paneOfView> }) {
	useEffect(() => act.seen(pane), [act, pane]);
	return null;
}

/** The area at the address `~side/acme.y`, its stored area starting at `start`, X shown. */
function Area({ start }: { readonly start: AreaGrid }) {
	const [piece, setPiece] = useState<readonly string[]>(["~side", Y.part]);
	const route = useHostedRoute(codingRoute, piece, setPiece);
	const [grid, setGrid] = useState(start);
	const set = (next: AreaGrid) => {
		stored = next;
		setGrid(next);
	};
	const moves = useAreaMoves(route, ENTRIES, [grid, set]);
	return <Shown act={moves.act} pane={paneOfView(X)} />;
}

describe("the area's moves", () => {
	it("keeps a view seen as the area mounts at an address focusing a view the stored area lacks", async () => {
		// X opened without the focus (unseen), Y not open: the address names Y.
		const start = openView(FRESH_AREA, X, { focus: false, focusedGroup: undefined });
		assert.deepEqual(start.unseen, [paneOfView(X)]);
		stored = start;
		const page = await componentPage({ builtIns: [], viewport: DESKTOP });
		page.render(<Area start={start} />);
		await waitFor(() => assert.ok(stored.views[paneOfView(Y)] !== undefined, "Y written into the stored area"));
		// The mount's effects and the renders they cause are done two frames later.
		await page.loaded();
		assert.deepEqual(stored.unseen, [], "X seen, its mark not written back");
		assert.ok(stored.views[paneOfView(Y)] !== undefined, "Y kept");
	});

	it("focuses another piece's tab for a move inside a side entry with a tab per piece, the first staying open", async () => {
		stored = FRESH_AREA;
		const page = await componentPage({ builtIns: [], viewport: DESKTOP });
		let act: AreaActions | undefined;
		let address: readonly string[] = [];
		function AreaAt() {
			const [piece, setPiece] = useState<readonly string[]>(["~side", Z.part, ...Z.piece]);
			address = piece;
			const route = useHostedRoute(codingRoute, piece, setPiece);
			const [grid, setGrid] = useState(FRESH_AREA);
			const moves = useAreaMoves(route, ENTRIES, [
				grid,
				(next) => {
					stored = next;
					setGrid(next);
				},
			]);
			act = moves.act;
			return null;
		}
		page.render(<AreaAt />);
		await waitFor(() => assert.ok(stored.views[paneOfView(Z)] !== undefined, "Z at a opened"));
		act!.piece(paneOfView(Z), ["b"], "push");
		const b = { ...Z, piece: ["b"] };
		await waitFor(() => assert.ok(stored.views[paneOfView(b)] !== undefined, "Z at b opened"));
		assert.ok(stored.views[paneOfView(Z)] !== undefined, "Z at a still open");
		assert.deepEqual(address, ["~side", Z.part, "b"], "the address at Z's b");
	});

	it("opens the pending tab in a step, the next pending one in its place in place, and keeps it", async () => {
		stored = FRESH_AREA;
		const page = await componentPage({ builtIns: [], viewport: DESKTOP });
		let act: AreaActions | undefined;
		let side: SessionSide | undefined;
		let focused = "";
		const moved: { readonly piece: readonly string[]; readonly how: "push" | "replace" }[] = [];
		function AreaAt() {
			const [piece, setPiece] = useState<readonly string[]>([]);
			const route = useHostedRoute(codingRoute, piece, (next, how) => {
				moved.push({ piece: next, how });
				setPiece(next);
			});
			const [grid, setGrid] = useState(FRESH_AREA);
			const moves = useAreaMoves(route, ENTRIES, [
				grid,
				(next) => {
					stored = next;
					setGrid(next);
				},
			]);
			act = moves.act;
			side = moves.side;
			focused = moves.focused;
			return null;
		}
		page.render(<AreaAt />);
		const a = { ...Z, piece: ["a"] };
		const b = { ...Z, piece: ["b"] };
		const c = { ...Z, piece: ["c"] };
		await waitFor(() => assert.ok(side !== undefined, "the area drawn"));
		side!.open(Z_TOKEN, "a", { pending: true });

		await waitFor(() => assert.equal(pendingOf(stored), paneOfView(a)));
		await waitFor(() => assert.deepEqual(moved, [{ piece: ["~side", Z.part, "a"], how: "push" }], "a step"));
		await waitFor(() => assert.equal(focused, paneOfView(a), "a shown"));
		side!.open(Z_TOKEN, "b", { pending: true });
		await waitFor(() => assert.equal(pendingOf(stored), paneOfView(b)));
		await waitFor(() =>
			assert.deepEqual(moved.at(-1), { piece: ["~side", Z.part, "b"], how: "replace" }, "in place"),
		);
		assert.equal(stored.views[paneOfView(a)], undefined, "a replaced");
		act!.arrange({ kind: "keep", pane: paneOfView(b) });
		await waitFor(() => assert.equal(pendingOf(stored), null, "b kept"));
		side!.open(Z_TOKEN, "c", { pending: true });
		await waitFor(() => assert.equal(pendingOf(stored), paneOfView(c)));
		assert.ok(stored.views[paneOfView(b)] !== undefined, "b stays, kept");
		await waitFor(() => assert.deepEqual(moved.at(-1), { piece: ["~side", Z.part, "c"], how: "push" }, "a step"));
	});

	it("adds an entry picked from a group's + menu placed from that group in a step, else where its placement says", async () => {
		stored = FRESH_AREA;
		const page = await componentPage({ builtIns: [], viewport: DESKTOP });
		let act: AreaActions | undefined;
		let focused = "";
		const moved: { readonly piece: readonly string[]; readonly how: "push" | "replace" }[] = [];
		function AreaAt() {
			const [piece, setPiece] = useState<readonly string[]>([]);
			const route = useHostedRoute(codingRoute, piece, (next, how) => {
				moved.push({ piece: next, how });
				setPiece(next);
			});
			const [grid, setGrid] = useState(FRESH_AREA);
			const moves = useAreaMoves(route, ENTRIES, [
				grid,
				(next) => {
					stored = next;
					setGrid(next);
				},
			]);
			act = moves.act;
			focused = moves.focused;
			return null;
		}
		page.render(<AreaAt />);
		await waitFor(() => assert.ok(act !== undefined, "the area drawn"));
		const chat = groupOf(FRESH_AREA.tree, TRANSCRIPT)!.paneGroup;
		// No group named: X goes where its placement says, split off beside the transcript.
		act!.add({ kind: "part", part: X.part });
		await waitFor(() => assert.equal(focused, paneOfView(X), "X shown"));
		assert.deepEqual(moved, [{ piece: ["~side", X.part], how: "push" }], "a step");
		assert.equal(groupsOf(stored.tree).length, 2, "split off beside");
		assert.notEqual(groupOf(stored.tree, paneOfView(X))?.paneGroup, chat);
		// Y is placed below; picked from X's group, which has no transcript, it is a tab of X's.
		act!.add({ kind: "part", part: Y.part }, groupOf(stored.tree, paneOfView(X))!.paneGroup);
		await waitFor(() => assert.equal(focused, paneOfView(Y), "Y shown"));
		assert.deepEqual(moved.at(-1), { piece: ["~side", Y.part], how: "push" }, "a step");
		assert.deepEqual(
			groupsOf(stored.tree).map((group) => group.tabs),
			[[TRANSCRIPT], [paneOfView(X), paneOfView(Y)]],
			"a tab of the picked group",
		);
	});

	it("starts another tab at each pick from + of an entry with a tab per piece, at the piece its shape gives", async () => {
		stored = FRESH_AREA;
		let made = 0;
		const each: SidePart = { ...entry("acme.new", "grouped", "each"), pieceOf: () => [`new-${++made}`] };
		const page = await componentPage({ builtIns: [], viewport: DESKTOP });
		let act: AreaActions | undefined;
		function AreaAt() {
			const [piece, setPiece] = useState<readonly string[]>([]);
			const route = useHostedRoute(codingRoute, piece, setPiece);
			const [grid, setGrid] = useState(FRESH_AREA);
			const moves = useAreaMoves(
				route,
				[...ENTRIES, each],
				[
					grid,
					(next) => {
						stored = next;
						setGrid(next);
					},
				],
			);
			act = moves.act;
			return null;
		}
		page.render(<AreaAt />);
		await waitFor(() => assert.ok(act !== undefined));
		const tab = (name: string) => paneOfView({ kind: "part", part: each.part, tabs: "each", piece: [name] });
		for (const name of ["new-1", "new-2"]) {
			act!.add({ kind: "part", part: each.part });
			await waitFor(() => assert.ok(stored.views[tab(name)] !== undefined, `${name} opened`));
		}
		assert.ok(stored.views[tab("new-1")] !== undefined, "the first still open");
	});

	it("shows the view shown before on a phone when the shown view closes, in place", async () => {
		stored = FRESH_AREA;
		const page = await componentPage({ builtIns: [], viewport: PHONE });
		let act: AreaActions | undefined;
		let side: SessionSide | undefined;
		let focused = "";
		const moved: { readonly piece: readonly string[]; readonly how: "push" | "replace" }[] = [];
		function AreaAt() {
			const [piece, setPiece] = useState<readonly string[]>([]);
			const route = useHostedRoute(codingRoute, piece, (next, how) => {
				moved.push({ piece: next, how });
				setPiece(next);
			});
			const [grid, setGrid] = useState(FRESH_AREA);
			const moves = useAreaMoves(route, ENTRIES, [
				grid,
				(next) => {
					stored = next;
					setGrid(next);
				},
			]);
			act = moves.act;
			side = moves.side;
			focused = moves.focused;
			return null;
		}
		page.render(<AreaAt />);
		await waitFor(() => assert.ok(act !== undefined, "the area drawn"));
		// From Chat to X (a step), then a preview of Z from X (a replace between two views).
		act!.add({ kind: "part", part: X.part });
		await waitFor(() => assert.equal(focused, paneOfView(X), "X shown"));
		side!.open(Z_TOKEN, "a", { pending: true });
		const a = { ...Z, piece: ["a"] };
		await waitFor(() => assert.equal(focused, paneOfView(a), "the preview shown"));
		act!.close([paneOfView(a)]);
		await waitFor(() => assert.equal(focused, paneOfView(X), "X again, not Chat"));
		assert.deepEqual(moved.at(-1), { piece: ["~side", X.part], how: "replace" }, "in place");
		assert.equal(stored.views[paneOfView(a)], undefined, "the preview closed");
	});
});
