// The canvas plugin on the server: the board kind, over the store (`store.ts`), who has each board open (`here.ts`),
// what moves on it (`motion.ts`) and the send (`sends.ts`). The things layer makes, links, admits and deletes boards. A
// new board starts empty; its items and snapshots go when the thing goes (`deleted`). Version 1 of the kind is accepted
// from no holder.

import {
	type Ctx,
	callerKeyOf,
	defineFacet,
	type P4Principal,
	type Reference,
	type Self,
	type Watchable,
	type WorkspaceId,
} from "@earendil-works/p4/v1";
import { Gives, ServerRuntime, thingServer, WorkspaceKindOf } from "@earendil-works/p4/v1/server";
import { type BoardId, BoardKind, ITEMS_MAX, type Item, type Rect, SNAPSHOTS_MAX, type Viewer } from "./contract.ts";
import { meets } from "./geometry.ts";
import { BoardsHere, NO_VIEWERS, serveHere } from "./here.ts";
import { BoardMotion, serveMotion } from "./motion.ts";
import { sent } from "./sends.ts";
import { CanvasStore, serveStore } from "./store.ts";

export default defineFacet((host) => {
	serveStore(host);
	serveHere(host);
	serveMotion(host);
	thingServer(host, BoardKind, {
		implement: ({ thing, workspace, caller, self }) => {
			const store = self.get(CanvasStore, {});
			const hub = self.get(BoardsHere, {});
			const live = self.get(BoardMotion, { workspace, board: thing });
			// What the caller gets where they see the board (where it lives, its name) and that place's kind: for `send`.
			const given = self.get(Gives, { workspace, callerKey: callerKeyOf(caller) }).answers;
			const place = self.get(WorkspaceKindOf, { workspace }).kind;
			const runtime = self.registry(ServerRuntime);
			const board = { board: thing };
			// What one caller may send of motion: a client sends about 30 a second; past `MOTION_PER_SECOND` the rest of
			// that second is dropped, so one caller can't flood every holder of the board.
			const motion = motionBudget();
			return {
				items: () => self.list("items", [[store.items.ofBoard, board]]).value,
				here: () => hereOf(self, hub, thing, workspace),
				snapshots: () => self.list("snapshots", [[store.snapshots.ofBoard, board]]).value,
				motion: () => live.motion,
				// Who moves is the caller, never what the call says.
				point: async ({ x, y }, ctx) => (motion() ? live.send({ kind: "cursor", who: caller, x, y }, ctx) : null),
				sketch: async (sketch, ctx) => (motion() ? live.send({ ...sketch, who: caller }, ctx) : null),
				add: ({ items }, ctx) => store.add({ ...board, items, author: caller }, ctx),
				transform: ({ placements }, ctx) => store.transform({ ...board, placements }, ctx),
				change: ({ changes }, ctx) => store.change({ ...board, changes }, ctx),
				restyle: ({ items, style }, ctx) => store.restyle({ ...board, items, style }, ctx),
				retext: ({ item, text }, ctx) => store.retext({ ...board, item, text }, ctx),
				reorder: ({ items, to }, ctx) => store.reorder({ ...board, items, to }, ctx),
				erase: ({ items }, ctx) => store.erase({ ...board, items }, ctx),
				clear: (ctx) => store.clear(board, ctx),
				// Read now, not followed: what an agent's tool reads. The bounds make one page the whole of each.
				readItems: ({ region, after, first }, ctx) => itemsRead(store, thing, { region, after, first }, ctx),
				listSnapshots: async (_args, ctx) => (await store.snapshots.ofBoard.page(board, SNAPSHOTS_MAX, ctx)).items,
				readSnapshot: ({ snapshot }, ctx) => store.readSnapshot({ ...board, snapshot }, ctx),
				takeSnapshot: ({ name }, ctx) => store.takeSnapshot({ ...board, name, by: caller }, ctx),
				removeSnapshot: ({ snapshot }, ctx) => store.removeSnapshot({ ...board, snapshot }, ctx),
				send: (args, ctx) =>
					sent({ host: runtime.value.host, workspace, board: thing, store, given, place }, args, ctx),
			};
		},
		/** Its items and snapshots go with it. The things layer may run this again; `drop` is safe to repeat. */
		deleted: async (thing, ctx) => {
			await (await ctx.get(CanvasStore, {})).drop({ board: thing }, ctx);
		},
	});
});

/**
 * Board `board`'s items for a read now: those above stacking position `after` (index `by_z`), in `region` when given,
 * the first `first` of them, and how many more follow; filtered here, so a page sends only itself over the link.
 */
async function itemsRead(
	store: Reference<typeof CanvasStore>,
	board: BoardId,
	{ region, after, first }: { region?: Rect; after?: number; first?: number },
	ctx: Ctx<P4Principal>,
): Promise<{ items: Item[]; more: number }> {
	// `ITEMS_MAX` bounds a board: one page is all of it.
	const rows = (
		after === undefined
			? await store.items.ofBoard.page({ board }, ITEMS_MAX, ctx)
			: await store.items.above.page({ board, after }, ITEMS_MAX, ctx)
	).items;
	const inside = region === undefined ? rows : rows.filter((item) => meets(item, region));
	const items = first === undefined ? inside : inside.slice(0, first);
	return { items, more: inside.length - items.length };
}

/** How many motion events one caller's object sends a second at most (a client sends about 30). */
const MOTION_PER_SECOND = 60;

/** A budget of `MOTION_PER_SECOND` events a second: whether one more may go now. */
function motionBudget(): () => boolean {
	let second = 0;
	let sent = 0;
	return () => {
		const now = Math.floor(Date.now() / 1000);
		if (now !== second) [second, sent] = [now, 0];
		return ++sent <= MOTION_PER_SECOND;
	};
}

/**
 * Who has board `board` open in `workspace`, as the hub lists them: the hub keeps a workspace's rows the same array
 * while unchanged, so a view moving on another board tells this one's holders nothing.
 */
function hereOf(
	self: Self<P4Principal>,
	hub: Reference<typeof BoardsHere>,
	board: BoardId,
	workspace: WorkspaceId,
): Watchable<Viewer[]> {
	return self.derive([hub.byBoard], ([by]) => {
		// Own keys only: ids are no keys of the object's prototype.
		const workspaces = Object.hasOwn(by, board) ? by[board]! : undefined;
		return workspaces !== undefined && Object.hasOwn(workspaces, workspace) ? workspaces[workspace]! : NO_VIEWERS;
	});
}
