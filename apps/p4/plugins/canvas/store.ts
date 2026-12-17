// The canvas store on the server (`CanvasStore`): every board's items and snapshots, keyed by the board's thing id,
// their named queries, and every write. Each write changes only what it names, on the rows as stored, in one
// transaction, and answers what it applied: two people working on one board at once never undo each other. A board's
// row keeps its next stacking number and its counts (what `ITEMS_MAX`, `POINTS_MAX` and `SNAPSHOTS_MAX` bound). A
// snapshot is a copy of the board's items at the moment it was taken, one row, never changed. Items and snapshots live
// as long as the board (the kind's `deleted` drops them). It checks no caller: the things layer admits them.

import {
	and,
	arr,
	bool,
	Caller,
	EpochMs,
	epochNow,
	eq,
	evolveTable,
	type FacetHost,
	gt,
	int,
	invalid,
	json,
	method,
	nullable,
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
	ERASED_MAX,
	ITEMS_MAX,
	Item,
	ItemBody,
	ItemChange,
	ItemId,
	ItemStyle,
	NewItem,
	type StylePatch as Patch,
	Placement,
	POINTS_MAX,
	SNAPSHOT_BYTES_MAX,
	SNAPSHOTS_MAX,
	Snapshot,
	SnapshotId,
	SnapshotRead,
	type ItemStyle as Style,
	StylePatch,
	TEXT_MAX,
	TEXT_TOTAL_MAX,
} from "./contract.ts";
import { messages } from "./messages.ts";
import { canvasPlugin } from "./plugin.ts";

/** Every board's items, keyed by the board's thing id; its named query and every write. */
export const CanvasStore = canvasPlugin.local("store", {
	// 2: `restore`; 3: `textOf`.
	version: 3,
	params: {},
	members: {
		/** Board `board`'s items, by `z` (the lowest first); those above stacking position `after` (`above`). */
		items: queries(Item, { ofBoard: obj({ board: BoardId }), above: obj({ board: BoardId, after: int() }) }),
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
		/**
		 * Applies `changes`, each only what it names, in one transaction; answers the ids changed (one not there skipped).
		 * Refused whole, changing nothing, for words given to an item that is no text, or past `TEXT_TOTAL_MAX`.
		 */
		change: method(obj({ board: BoardId, changes: arr(ItemChange) }), arr(ItemId)),
		/** Changes text `item`'s words; answers whether it was there. Refused for an item that is no text. */
		retext: method(obj({ board: BoardId, item: ItemId, text: str({ min: 1, max: TEXT_MAX }) }), bool()),
		/** Brings items above every other, or below, in the order given; answers the ids applied. */
		reorder: method(obj({ board: BoardId, items: arr(ItemId), to: oneOf("front", "back") }), arr(ItemId)),
		/**
		 * Removes items; answers the ids removed. Each is kept to restore (its row as it was), the board's
		 * `ERASED_MAX` newest erased at most.
		 */
		erase: method(obj({ board: BoardId, items: arr(ItemId) }), arr(ItemId)),
		/**
		 * Puts erased items back as they were (author, stacking position); answers the ids restored. One on the board
		 * again, or not kept (cleared, past the bound), is skipped. Refused past the board's bounds, restoring nothing.
		 */
		restore: method(obj({ board: BoardId, items: arr(ItemId) }), arr(ItemId)),
		/** Text item `item`'s words on board `board` as its row keeps them; `null` for no text item there. */
		textOf: method(obj({ board: BoardId, item: ItemId }), nullable(str())),
		/** Which of `items` are on board `board`, in the order given. */
		present: method(obj({ board: BoardId, items: arr(ItemId) }), arr(ItemId)),
		/** Keeps board `board`'s items as they are now as snapshot `name`, by `by`; answers its id. Bounded. */
		takeSnapshot: method(obj({ board: BoardId, name: str(), by: Caller }), SnapshotId),
		/** Snapshot `snapshot` of board `board` whole; refused for one it doesn't have. */
		readSnapshot: method(obj({ board: BoardId, snapshot: SnapshotId }), SnapshotRead),
		/** Removes snapshot `snapshot` of board `board` (nothing for one already gone). */
		removeSnapshot: method(obj({ board: BoardId, snapshot: SnapshotId })),
		/**
		 * Removes every item of board `board`, keeping its snapshots, and nothing to restore; its stacking order goes on
		 * from where it was.
		 */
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
 * holds (exported for the test that opens a version 1 store).
 */
export const BoardsV1 = canvasPlugin.table("boards", {
	version: 1,
	columns: { board: BoardId, nextZ: int(), items: int(), points: int(), snapshots: int() },
	key: ["board"],
});

/**
 * Version 2: how many characters the board's texts hold (`TEXT_TOTAL_MAX`) and how many bytes its snapshots take
 * (`SNAPSHOT_BYTES_MAX`). A board from version 1 starts at 0 for both, counted from its next change on: a version 1
 * board is a few hours old at most, its texts and snapshots far below either bound.
 */
const BoardsV2 = evolveTable(BoardsV1, (t) =>
	t.add("chars", int({ default: 0 })).add("snapshotBytes", int({ default: 0 })),
);

/**
 * Version 3: how many erased items the board keeps to restore (`ERASED_MAX`). A board from version 2 starts at 0, as
 * it kept none.
 */
const Boards = evolveTable(BoardsV2, (t) => t.add("erased", int({ default: 0 })));

/**
 * One row per erased item a board keeps to restore: its row as it was, and when it went. Index `by_erased`: a board's
 * erased by when, the oldest first, for the bound.
 */
const Erased = canvasPlugin.table("erased", {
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
		points: int(),
		erasedAt: EpochMs,
	},
	key: ["board", "item"],
	indexes: { by_erased: ["board", "erasedAt", "item"] },
});

/** A board's row as it starts, before its first add. */
const NEW_BOARD = { nextZ: 0, items: 0, points: 0, snapshots: 0, chars: 0, snapshotBytes: 0, erased: 0 };

/** Serves `CanvasStore` on `host`. */
export function serveStore(host: FacetHost<P4Principal>): void {
	host.serve(CanvasStore, (_params, self) => {
		const items = self.table(Items);
		const snapshots = self.table(Snapshots);
		const boards = self.table(Boards);
		const erased = self.table(Erased);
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
				{
					// Index `by_z`: the board fixed, then its stacking order.
					ofBoard: ({ board }: { board: BoardId }) => byZ(board, "asc"),
					// Index `by_z`: the board fixed, its stacking order from past `after`.
					above: ({ board, after }: { board: BoardId; after: number }) =>
						query(Items)
							.where((row) => and(eq(row.board, board), gt(row.z, after)))
							.orderBy((row) => row.z, "asc"),
				},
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
					const chars = fresh.reduce((sum, item) => sum + charsOf(item.body), 0);
					if (row.items + fresh.length > ITEMS_MAX) throw fullItems(board);
					if (row.points + points > POINTS_MAX) throw fullPoints(board);
					if (row.chars + chars > TEXT_TOTAL_MAX) throw fullText(board);
					let z = row.nextZ;
					for (const { id, body, ...box } of fresh) {
						tx.put(items, { board, item: id, z: z++, author, ...box, body, points: pointsOf(body) });
					}
					tx.put(boards, {
						...row,
						nextZ: z,
						items: row.items + fresh.length,
						points: row.points + points,
						chars: row.chars + chars,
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
			change: ({ board, changes }, ctx) =>
				self.tx(async (tx) => {
					const counts = await boardIn(tx, board);
					let chars = counts.chars;
					const changed: ItemId[] = [];
					for (const one of changes) {
						const row = await tx.get(items, { board, item: one.item });
						if (row === undefined) continue;
						if (one.text !== undefined && row.body.kind !== "text") throw notText(board, one.item);
						const body =
							one.text !== undefined && row.body.kind === "text" ? { ...row.body, text: one.text } : row.body;
						chars += charsOf(body) - charsOf(row.body);
						tx.update(
							items,
							{ board, item: one.item },
							{
								x: one.x ?? row.x,
								y: one.y ?? row.y,
								w: one.w ?? row.w,
								h: one.h ?? row.h,
								rotation: one.rotation ?? row.rotation,
								style: patched(row.style, one),
								body,
							},
						);
						changed.push(one.item);
					}
					if (chars > TEXT_TOTAL_MAX) throw fullText(board);
					if (chars !== counts.chars) tx.update(boards, { board }, { chars: Math.max(0, chars) });
					return changed;
				}, ctx),
			retext: ({ board, item, text }, ctx) =>
				self.tx(async (tx) => {
					const row = await tx.get(items, { board, item });
					if (row === undefined) return false;
					if (row.body.kind !== "text") throw notText(board, item);
					const counts = await boardIn(tx, board);
					const chars = Math.max(0, counts.chars - charsOf(row.body) + [...text].length);
					if (chars > TEXT_TOTAL_MAX) throw fullText(board);
					tx.update(items, { board, item }, { body: { ...row.body, text } });
					tx.update(boards, { board }, { chars });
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
					const erasedAt = epochNow();
					let kept = (await boardIn(tx, board)).erased;
					for (const row of found) {
						tx.delete(items, { board, item: row.item });
						// Kept to restore as it was; an older erase of the same id (re-added since) is replaced.
						if ((await tx.get(erased, { board, item: row.item })) === undefined) kept++;
						tx.put(erased, { ...row, erasedAt });
					}
					// Past the bound, the oldest erased go: index `by_erased`, the board fixed.
					if (kept > ERASED_MAX) {
						let over = kept - ERASED_MAX;
						for await (const { item } of tx.rows(erased, erasedOf(board))) {
							if (over-- <= 0) break;
							tx.delete(erased, { board, item });
						}
						kept = ERASED_MAX;
					}
					const row = await boardIn(tx, board);
					const points = found.reduce((sum, { points }) => sum + points, 0);
					const chars = found.reduce((sum, { body }) => sum + charsOf(body), 0);
					tx.update(
						boards,
						{ board },
						{
							items: row.items - found.length,
							points: row.points - points,
							chars: Math.max(0, row.chars - chars),
							erased: kept,
						},
					);
					return found.map(({ item }) => item);
				}, ctx),
			restore: ({ board, items: ids }, ctx) =>
				self.tx(async (tx) => {
					const row = await boardIn(tx, board);
					const back = [];
					for (const item of new Set(ids)) {
						if ((await tx.get(items, { board, item })) !== undefined) continue;
						const was = await tx.get(erased, { board, item });
						if (was !== undefined) back.push(was);
					}
					if (back.length === 0) return [];
					const points = back.reduce((sum, { points }) => sum + points, 0);
					const chars = back.reduce((sum, { body }) => sum + charsOf(body), 0);
					if (row.items + back.length > ITEMS_MAX) throw fullItems(board);
					if (row.points + points > POINTS_MAX) throw fullPoints(board);
					if (row.chars + chars > TEXT_TOTAL_MAX) throw fullText(board);
					for (const { erasedAt: _erasedAt, ...was } of back) {
						tx.put(items, was);
						tx.delete(erased, { board, item: was.item });
					}
					tx.put(boards, {
						...row,
						items: row.items + back.length,
						points: row.points + points,
						chars: row.chars + chars,
						erased: Math.max(0, row.erased - back.length),
					});
					return back.map(({ item }) => item);
				}, ctx),
			textOf: ({ board, item }, ctx) =>
				self.tx(async (tx) => {
					const row = await tx.get(items, { board, item });
					return row?.body.kind === "text" ? row.body.text : null;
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
					const bytes = Buffer.byteLength(JSON.stringify(kept));
					if (row.snapshotBytes + bytes > SNAPSHOT_BYTES_MAX) throw fullSnapshotBytes(board);
					const snapshot = uuidv7() as SnapshotId;
					tx.put(snapshots, { board, snapshot, name, takenAt: epochNow(), by, count: kept.length, items: kept });
					// A board without a row (never added to) gets one: an update would match none.
					tx.put(boards, { ...row, snapshots: row.snapshots + 1, snapshotBytes: row.snapshotBytes + bytes });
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
					const kept = await tx.get(snapshots, { board, snapshot });
					if (kept === undefined) return null;
					tx.delete(snapshots, { board, snapshot });
					const row = await boardIn(tx, board);
					const bytes = Buffer.byteLength(JSON.stringify(kept.items));
					tx.update(
						boards,
						{ board },
						{ snapshots: row.snapshots - 1, snapshotBytes: Math.max(0, row.snapshotBytes - bytes) },
					);
					return null;
				}, ctx),
			clear: ({ board }, ctx) =>
				self.tx(async (tx) => {
					// The key's prefix: one statement.
					tx.deleteWhere(items, (row) => eq(row.board, board));
					// A clear is no one's erase: nothing of it is restored.
					tx.deleteWhere(erased, (row) => eq(row.board, board));
					tx.update(boards, { board }, { items: 0, points: 0, chars: 0, erased: 0 });
					return null;
				}, ctx),
			drop: ({ board }, ctx) =>
				self.tx(async (tx) => {
					tx.deleteWhere(items, (row) => eq(row.board, board));
					tx.deleteWhere(erased, (row) => eq(row.board, board));
					tx.deleteWhere(snapshots, (row) => eq(row.board, board));
					tx.delete(boards, { board });
					return null;
				}, ctx),
		};
	});
}

/** Board `board`'s erased items, the oldest erased first: index `by_erased`, the board fixed. */
function erasedOf(board: BoardId) {
	return query(Erased)
		.where((row) => eq(row.board, board))
		.orderBy((row) => row.erasedAt, "asc");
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

/** How many characters `body` holds (0 for any item but a text), as the schema counts them: code points. */
function charsOf(body: ItemBody): number {
	return body.kind === "text" ? [...body.text].length : 0;
}

/** `style` with the fields `patch` gives changed (a change's own look fields too). */
function patched(style: Style, patch: Patch): Style {
	return {
		color: patch.color ?? style.color,
		stroke: patch.stroke ?? style.stroke,
		fill: patch.fill ?? style.fill,
	};
}

/** The refusal of an add past `ITEMS_MAX`. */
function fullItems(board: BoardId) {
	return invalid("args", `canvas: ${board} holds ${ITEMS_MAX} items at most; erase some to add more`, {
		message: messages.message("fullItems", ITEMS_MAX),
	});
}

/** The refusal of an add past `POINTS_MAX`. */
function fullPoints(board: BoardId) {
	return invalid("args", `canvas: ${board}'s pencil strokes hold ${POINTS_MAX} points at most; erase some strokes`, {
		message: messages.message("fullPoints", POINTS_MAX),
	});
}

/** The refusal of a text past `TEXT_TOTAL_MAX`. */
function fullText(board: BoardId) {
	return invalid("args", `canvas: ${board}'s texts hold ${TEXT_TOTAL_MAX} characters at most; shorten or erase some`, {
		message: messages.message("fullText", TEXT_TOTAL_MAX),
	});
}

/** The refusal of a snapshot past `SNAPSHOT_BYTES_MAX`. */
function fullSnapshotBytes(board: BoardId) {
	return invalid("args", `canvas: ${board}'s snapshots take ${SNAPSHOT_BYTES_MAX} bytes at most; remove one first`, {
		message: messages.message("fullSnapshotBytes", SNAPSHOT_BYTES_MAX / (1024 * 1024)),
	});
}

/** The refusal of a snapshot past `SNAPSHOTS_MAX`. */
function fullSnapshots(board: BoardId) {
	return invalid("args", `canvas: ${board} keeps ${SNAPSHOTS_MAX} snapshots at most; remove one first`, {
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
