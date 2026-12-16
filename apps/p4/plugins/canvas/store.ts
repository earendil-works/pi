// The canvas store on the server (`CanvasStore`): every board's items and snapshots, keyed by the board's thing id,
// their named queries, and every write. Each write changes only what it names, on the rows as stored, in one
// transaction, and answers what it applied: two people working on one board at once never undo each other. A board's
// row keeps its next stacking number and its counts (what `ITEMS_MAX`, `POINTS_MAX` and `SNAPSHOTS_MAX` bound). A
// snapshot is a copy of the board's items at the moment it was taken, one row, never changed. Items and snapshots live
// as long as the board (the kind's `deleted` drops them). It checks no caller: the things layer admits them.

import {
	arr,
	bool,
	Caller,
	EpochMs,
	epochNow,
	eq,
	type FacetHost,
	int,
	invalid,
	json,
	method,
	num,
	obj,
	oneOf,
	type P4Principal,
	queries,
	query,
	str,
	type Tx,
	uuidv7,
} from "@earendil-works/p4/v1";
import {
	BoardId,
	ITEMS_MAX,
	Item,
	ItemBody,
	ItemId,
	ItemStyle,
	NewItem,
	type StylePatch as Patch,
	Placement,
	POINTS_MAX,
	SNAPSHOTS_MAX,
	Snapshot,
	SnapshotId,
	SnapshotRead,
	type ItemStyle as Style,
	StylePatch,
	TEXT_MAX,
} from "./contract.ts";
import { messages } from "./messages.ts";
import { canvasPlugin } from "./plugin.ts";

/** Every board's items, keyed by the board's thing id; its named query and every write. */
export const CanvasStore = canvasPlugin.local("store", {
	version: 1,
	params: {},
	members: {
		/** Board `board`'s items, by `z` (the lowest first). */
		items: queries(Item, { ofBoard: obj({ board: BoardId }) }),
		/** Board `board`'s snapshots, the oldest first, without their items. */
		snapshots: queries(Snapshot, { ofBoard: obj({ board: BoardId }) }),
		/**
		 * Adds `items` to board `board`, in order, above every item there, by `author`; answers the ids taken. An id the
		 * board already has is taken as it is (a retried add); refused past `ITEMS_MAX` or `POINTS_MAX`, adding nothing.
		 */
		add: method(obj({ board: BoardId, items: arr(NewItem), author: Caller }), arr(ItemId)),
		/** Gives items their new boxes; answers the ids applied. */
		transform: method(obj({ board: BoardId, placements: arr(Placement) }), arr(ItemId)),
		/** Changes items' look, only the fields `style` gives; answers the ids applied. */
		restyle: method(obj({ board: BoardId, items: arr(ItemId), style: StylePatch }), arr(ItemId)),
		/** Changes text `item`'s words; answers whether it was there. Refused for an item that is no text. */
		retext: method(obj({ board: BoardId, item: ItemId, text: str({ min: 1, max: TEXT_MAX }) }), bool()),
		/** Brings items above every other, or below, in the order given; answers the ids applied. */
		reorder: method(obj({ board: BoardId, items: arr(ItemId), to: oneOf("front", "back") }), arr(ItemId)),
		/** Removes items; answers the ids removed. */
		erase: method(obj({ board: BoardId, items: arr(ItemId) }), arr(ItemId)),
		/** Which of `items` are on board `board`, in the order given. */
		present: method(obj({ board: BoardId, items: arr(ItemId) }), arr(ItemId)),
		/** Keeps board `board`'s items as they are now as snapshot `name`, by `by`; answers its id. Refused past the bound. */
		takeSnapshot: method(obj({ board: BoardId, name: str(), by: Caller }), SnapshotId),
		/** Snapshot `snapshot` of board `board` whole; refused for one it doesn't have. */
		readSnapshot: method(obj({ board: BoardId, snapshot: SnapshotId }), SnapshotRead),
		/** Removes snapshot `snapshot` of board `board` (nothing for one already gone). */
		removeSnapshot: method(obj({ board: BoardId, snapshot: SnapshotId })),
		/** Removes every item of board `board`, keeping its snapshots; its stacking order goes on from where it was. */
		clear: method(obj({ board: BoardId })),
		/** Removes board `board`'s items, snapshots and row: the board is gone. Safe to repeat. */
		drop: method(obj({ board: BoardId })),
	},
});

/** An item's id as a column: columns carry no bounds (the arguments' schemas check them). */
const ItemColumn = str<ItemId>();

/** One row per item. Index `by_z`: a board's items in their stacking order. */
const Items = canvasPlugin.table("items", {
	version: 1,
	columns: {
		board: BoardId,
		item: ItemColumn,
		z: int(),
		author: json(Caller, { version: 1 }),
		x: num(),
		y: num(),
		w: num(),
		h: num(),
		rotation: num(),
		style: json(ItemStyle, { version: 1 }),
		body: json(ItemBody, { version: 1 }),
		// The item's pencil points (0 for any other item): a board's count goes down by it when the item goes.
		points: int(),
	},
	key: ["board", "item"],
	indexes: { by_z: ["board", "z"] },
});

/** A snapshot's id as a column: columns carry no bounds. */
const SnapshotColumn = str<SnapshotId>();

/**
 * One row per snapshot, never changed: its items whole, as `Item`s by `z`, beside what its list shows. The key orders a
 * board's snapshots by when they were taken (their ids are `uuidv7()`s).
 */
const Snapshots = canvasPlugin.table("snapshots", {
	version: 1,
	columns: {
		board: BoardId,
		snapshot: SnapshotColumn,
		name: str(),
		takenAt: EpochMs,
		by: json(Caller, { version: 1 }),
		count: int(),
		items: json(arr(Item), { version: 1 }),
	},
	key: ["board", "snapshot"],
});

/**
 * One row per board that was ever added to: its next stacking number, and how many items, points and snapshots it
 * holds.
 */
const Boards = canvasPlugin.table("boards", {
	version: 1,
	columns: { board: BoardId, nextZ: int(), items: int(), points: int(), snapshots: int() },
	key: ["board"],
});

/** A board's row as it starts, before its first add. */
const NEW_BOARD = { nextZ: 0, items: 0, points: 0, snapshots: 0 };

/** Serves `CanvasStore` on `host`. */
export function serveStore(host: FacetHost<P4Principal>): void {
	host.serve(CanvasStore, (_params, self) => {
		const items = self.table(Items);
		const snapshots = self.table(Snapshots);
		const boards = self.table(Boards);
		/** Board `board`'s row, read in `tx`: its start before its first add. */
		const boardIn = async (tx: Tx, board: BoardId) => (await tx.get(boards, { board })) ?? { board, ...NEW_BOARD };
		/** The rows of `ids` on board `board` that are there, read in `tx` by key, each once, in the order given. */
		const rowsIn = async (tx: Tx, board: BoardId, ids: readonly ItemId[]) => {
			const found = [];
			for (const item of new Set(ids)) {
				const row = await tx.get(items, { board, item });
				if (row !== undefined) found.push(row);
			}
			return found;
		};
		return {
			items: self.queries(
				items,
				{
					map: ({ item, z, author, x, y, w, h, rotation, style, body }) => ({
						id: item,
						z,
						author,
						x,
						y,
						w,
						h,
						rotation,
						style,
						body,
					}),
					reads: ["item", "z", "author", "x", "y", "w", "h", "rotation", "style", "body"],
				},
				// Index `by_z`: the board fixed, then its stacking order.
				{ ofBoard: ({ board }: { board: BoardId }) => byZ(board, "asc") },
			),
			snapshots: self.queries(
				snapshots,
				{
					// The list never reads a snapshot's items: they are read whole, one snapshot at a time.
					map: ({ snapshot, name, takenAt, by, count }) => ({ snapshot, name, takenAt, by, items: count }),
					reads: ["snapshot", "name", "takenAt", "by", "count"],
				},
				// The key: the board fixed, its snapshots the oldest first.
				{ ofBoard: ({ board }: { board: BoardId }) => snapshotsOf(board) },
			),
			add: ({ board, items: added, author }, ctx) =>
				self.tx(async (tx) => {
					const row = await boardIn(tx, board);
					const fresh: (typeof added)[number][] = [];
					const seen = new Set<ItemId>();
					for (const item of added) {
						if (seen.has(item.id)) continue;
						seen.add(item.id);
						if ((await tx.get(items, { board, item: item.id })) === undefined) fresh.push(item);
					}
					const points = fresh.reduce((sum, item) => sum + pointsOf(item.body), 0);
					if (row.items + fresh.length > ITEMS_MAX) throw fullItems(board);
					if (row.points + points > POINTS_MAX) throw fullPoints(board);
					let z = row.nextZ;
					for (const { id, body, ...box } of fresh) {
						tx.put(items, { board, item: id, z: z++, author, ...box, body, points: pointsOf(body) });
					}
					tx.put(boards, {
						board,
						nextZ: z,
						items: row.items + fresh.length,
						points: row.points + points,
						snapshots: row.snapshots,
					});
					return [...seen];
				}, ctx),
			transform: ({ board, placements }, ctx) =>
				self.tx(async (tx) => {
					const applied: ItemId[] = [];
					for (const { item, x, y, w, h, rotation } of placements) {
						if ((await tx.get(items, { board, item })) === undefined) continue;
						tx.update(items, { board, item }, { x, y, w, h, rotation });
						applied.push(item);
					}
					return applied;
				}, ctx),
			restyle: ({ board, items: ids, style }, ctx) =>
				self.tx(async (tx) => {
					const found = await rowsIn(tx, board, ids);
					for (const row of found)
						tx.update(items, { board, item: row.item }, { style: patched(row.style, style) });
					return found.map(({ item }) => item);
				}, ctx),
			retext: ({ board, item, text }, ctx) =>
				self.tx(async (tx) => {
					const row = await tx.get(items, { board, item });
					if (row === undefined) return false;
					if (row.body.kind !== "text") throw notText(board, item);
					tx.update(items, { board, item }, { body: { ...row.body, text } });
					return true;
				}, ctx),
			reorder: ({ board, items: ids, to }, ctx) =>
				self.tx(async (tx) => {
					const found = await rowsIn(tx, board, ids);
					if (found.length === 0) return [];
					if (to === "front") {
						const row = await boardIn(tx, board);
						let z = row.nextZ;
						for (const { item } of found) tx.update(items, { board, item }, { z: z++ });
						tx.update(boards, { board }, { nextZ: z });
					} else {
						// Below the lowest item, in the order given: index `by_z`, one row.
						const [lowest] = (await tx.page(items, byZ(board, "asc"), 1)).items;
						let z = (lowest?.z ?? 0) - found.length;
						for (const { item } of found) tx.update(items, { board, item }, { z: z++ });
					}
					return found.map(({ item }) => item);
				}, ctx),
			erase: ({ board, items: ids }, ctx) =>
				self.tx(async (tx) => {
					const found = await rowsIn(tx, board, ids);
					if (found.length === 0) return [];
					for (const { item } of found) tx.delete(items, { board, item });
					const row = await boardIn(tx, board);
					const points = found.reduce((sum, { points }) => sum + points, 0);
					tx.update(boards, { board }, { items: row.items - found.length, points: row.points - points });
					return found.map(({ item }) => item);
				}, ctx),
			present: ({ board, items: ids }, ctx) =>
				self.tx(async (tx) => (await rowsIn(tx, board, ids)).map(({ item }) => item), ctx),
			takeSnapshot: ({ board, name, by }, ctx) =>
				self.tx(async (tx) => {
					const row = await boardIn(tx, board);
					if (row.snapshots >= SNAPSHOTS_MAX) throw fullSnapshots(board);
					const kept = [];
					// Index `by_z`: the whole board, which `ITEMS_MAX` bounds.
					for await (const { item, z, author, x, y, w, h, rotation, style, body } of tx.rows(
						items,
						byZ(board, "asc"),
					)) {
						kept.push({ id: item, z, author, x, y, w, h, rotation, style, body });
					}
					// Minted here, its one cast: a snapshot's id is the server's.
					const snapshot = uuidv7() as SnapshotId;
					tx.put(snapshots, { board, snapshot, name, takenAt: epochNow(), by, count: kept.length, items: kept });
					tx.put(boards, { ...row, snapshots: row.snapshots + 1 });
					return snapshot;
				}, ctx),
			readSnapshot: ({ board, snapshot }, ctx) =>
				self.tx(async (tx) => {
					const row = await tx.get(snapshots, { board, snapshot });
					if (row === undefined) throw noSnapshot(board, snapshot);
					return { snapshot, name: row.name, takenAt: row.takenAt, by: row.by, items: row.items };
				}, ctx),
			removeSnapshot: ({ board, snapshot }, ctx) =>
				self.tx(async (tx) => {
					if ((await tx.get(snapshots, { board, snapshot })) === undefined) return null;
					tx.delete(snapshots, { board, snapshot });
					const row = await boardIn(tx, board);
					tx.update(boards, { board }, { snapshots: row.snapshots - 1 });
					return null;
				}, ctx),
			clear: ({ board }, ctx) =>
				self.tx(async (tx) => {
					// The key's prefix: one statement.
					tx.deleteWhere(items, (row) => eq(row.board, board));
					tx.update(boards, { board }, { items: 0, points: 0 });
					return null;
				}, ctx),
			drop: ({ board }, ctx) =>
				self.tx(async (tx) => {
					tx.deleteWhere(items, (row) => eq(row.board, board));
					tx.deleteWhere(snapshots, (row) => eq(row.board, board));
					tx.delete(boards, { board });
					return null;
				}, ctx),
		};
	});
}

/** Board `board`'s items by `z`: index `by_z`, the board fixed. */
function byZ(board: BoardId, order: "asc" | "desc") {
	return query(Items)
		.where((row) => eq(row.board, board))
		.orderBy((row) => row.z, order);
}

/** Board `board`'s snapshots, the oldest first: the key, the board fixed. */
function snapshotsOf(board: BoardId) {
	return query(Snapshots)
		.where((row) => eq(row.board, board))
		.orderBy((row) => row.snapshot, "asc");
}

/**
 * How many pencil points `body` holds (0 for any other item). Refused for a stroke whose coordinates don't pair up: the
 * schema bounds their count, not its parity.
 */
function pointsOf(body: ItemBody): number {
	if (body.kind !== "pencil") return 0;
	if (body.points.length % 2 !== 0) {
		throw invalid("args", `canvas: a pencil stroke's points are x, y pairs; ${body.points.length} numbers given`);
	}
	return body.points.length / 2;
}

/** `style` with the fields `patch` gives changed. */
function patched(style: Style, patch: Patch): Style {
	return {
		color: patch.color ?? style.color,
		stroke: patch.stroke ?? style.stroke,
		fill: patch.fill ?? style.fill,
	};
}

/** The refusal of an add past `ITEMS_MAX`. */
function fullItems(board: BoardId) {
	return invalid("args", `canvas: ${board} holds ${ITEMS_MAX} items at most`, {
		message: messages.message("fullItems", ITEMS_MAX),
	});
}

/** The refusal of an add past `POINTS_MAX`. */
function fullPoints(board: BoardId) {
	return invalid("args", `canvas: ${board} holds ${POINTS_MAX} pencil points at most`, {
		message: messages.message("fullPoints"),
	});
}

/** The refusal of a snapshot past `SNAPSHOTS_MAX`. */
function fullSnapshots(board: BoardId) {
	return invalid("args", `canvas: ${board} keeps ${SNAPSHOTS_MAX} snapshots at most`, {
		message: messages.message("fullSnapshots", SNAPSHOTS_MAX),
	});
}

/** The refusal of a snapshot the board doesn't keep. */
function noSnapshot(board: BoardId, snapshot: SnapshotId) {
	return invalid("args", `canvas: ${board} keeps no snapshot ${snapshot}`, {
		message: messages.message("noSnapshot"),
	});
}

/** The refusal of new words for an item that is no text. */
function notText(board: BoardId, item: ItemId) {
	return invalid("args", `canvas: ${item} on ${board} is no text`, { message: messages.message("notText") });
}
