// The canvas plugin on the server: the board kind, over the store (`store.ts`), who has each board open (`here.ts`),
// what moves on it (`motion.ts`) and the send (`sends.ts`). The things layer makes, links, admits and deletes boards. A
// new board starts empty; its items and snapshots go when the thing goes (`deleted`), its text items' words with
// them; a text item's words are a shared text by the item's id (`board-texts.ts`). Version 1 of the kind is accepted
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
import { BoardTexts, retexted, retired, serveBoardTexts } from "./board-texts.ts";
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
	serveBoardTexts(host);
	thingServer(host, BoardKind, {
		texts: [BoardTexts],
		implement: ({ thing, workspace, caller, self }) => {
			const store = self.get(CanvasStore, {});
			const hub = self.get(BoardsHere, {});
			const live = self.get(BoardMotion, { workspace, board: thing });
			// What the caller gets where they see the board (where it lives, its name) and that place's kind: for `send`.
			const given = self.get(Gives, { workspace, callerKey: callerKeyOf(caller) }).answers;
			const place = self.get(WorkspaceKindOf, { workspace }).kind;
			const runtime = self.registry(ServerRuntime);
			const board = { board: thing };
			return {
				items: () => self.list("items", [[store.items.ofBoard, board]]).value,
				here: () => hereOf(self, hub, thing, workspace),
				snapshots: () => self.list("snapshots", [[store.snapshots.ofBoard, board]]).value,
				motion: () => live.motion,
				// Who moves is the caller, never what the call says.
				// Bounded per caller on the board's relay (`motion.ts`).
				point: ({ x, y }, ctx) => live.send({ kind: "cursor", who: caller, x, y }, ctx),
				sketch: (sketch, ctx) => live.send({ ...sketch, who: caller }, ctx),
				add: ({ items }, ctx) => store.add({ ...board, items, author: caller }, ctx),
				transform: ({ placements }, ctx) => store.transform({ ...board, placements }, ctx),
				// A text item's words go through its shared text, merged with whoever types in it; the rest as given.
				change: async ({ changes }, ctx) => {
					const words = changes.filter((one) => one.text !== undefined);
					const retextedIds: (typeof changes)[number]["item"][] = [];
					for (const one of words) {
						if (await retexted(store, thing, one.item, one.text!, caller, ctx)) retextedIds.push(one.item);
					}
					const rest = changes.map((one) =>
						retextedIds.includes(one.item) ? (({ text: _text, ...other }) => other)(one) : one,
					);
					const applied = await store.change({ ...board, changes: rest }, ctx);
					return [...new Set([...applied, ...retextedIds])];
				},
				restyle: ({ items, style }, ctx) => store.restyle({ ...board, items, style }, ctx),
				retext: async ({ item, text }, ctx) =>
					(await retexted(store, thing, item, text, caller, ctx)) || store.retext({ ...board, item, text }, ctx),
				reorder: ({ items, to }, ctx) => store.reorder({ ...board, items, to }, ctx),
				erase: async ({ items }, ctx) => {
					const erased = await store.erase({ ...board, items }, ctx);
					await retired(thing, erased, ctx);
					return erased;
				},
				restore: ({ items }, ctx) => store.restore({ ...board, items }, ctx),
				clear: async (ctx) => {
					const texts = await textItems(store, thing, ctx);
					await store.clear(board, ctx);
					await retired(thing, texts, ctx);
					return null;
				},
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
			const store = await ctx.get(CanvasStore, {});
			const texts = await textItems(store, thing, ctx);
			await store.drop({ board: thing }, ctx);
			// Its text items' words go with it (the base retires a thing's own text alone).
			await retired(thing, texts, ctx);
		},
	});
});

/** The ids of board `board`'s text items now: whose words to retire with them. */
async function textItems(store: Reference<typeof CanvasStore>, board: BoardId, ctx: Ctx<P4Principal>) {
	const { items } = await store.items.ofBoard.page({ board }, ITEMS_MAX, ctx);
	return items.filter(({ body }) => body.kind === "text").map(({ id }) => id);
}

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
