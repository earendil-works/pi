// The canvas store on the server (`CanvasStore`): every board's items, keyed by the board's thing id, their named
// queries, and every write. Each write changes only what it names, on the rows as stored, in one transaction, and
// answers what it applied: two people working on one board at once never undo each other. A board's row keeps its next
// stacking number and its counts (what `ITEMS_MAX`, `POINTS_MAX` and `TEXT_TOTAL_MAX` bound). An erased item is kept
// to restore. Items live as long as the board (the kind's `deleted` drops them). It checks no caller: the things layer
// admits them.

import {
	and,
	arr,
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
	type PiRoamPrincipal,
	queries,
	query,
	str,
	type Tx,
} from "@earendil-works/pi-roam/v1";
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
	POINTS_MAX,
	type ItemStyle as Style,
	TEXT_TOTAL_MAX,
} from "./contract.ts";
import { messages } from "./messages.ts";
import { canvasPlugin } from "./plugin.ts";

/** Every board's items, keyed by the board's thing id; its named query and every write. */
export const CanvasStore = canvasPlugin.local("store", {
	// 2: `restore`; 3: `textOf`; 4: snapshots, `transform`, `restyle`, `retext`, `reorder` and `present` gone.
	version: 4,
	params: {},
	members: {
		/** Board `board`'s items, by `z` (the lowest first); those above stacking position `after` (`above`). */
		items: queries(Item, { ofBoard: obj({ board: BoardId }), above: obj({ board: BoardId, after: int() }) }),
		/**
		 * Adds `items` to board `board`, in order, above every item there, by `author`; answers the ids taken. An id the
		 * board already has is taken as it is (a retried add); refused past `ITEMS_MAX` or `POINTS_MAX`, adding nothing.
		 */
		add: method(obj({ board: BoardId, items: arr(NewItem), author: Caller }), arr(ItemId)),
		/**
		 * Applies `changes`, each only what it names, in one transaction; answers the ids changed (one not there skipped).
		 * Refused whole, changing nothing, for words given to an item that is no text, or past `TEXT_TOTAL_MAX`.
		 */
		change: method(obj({ board: BoardId, changes: arr(ItemChange) }), arr(ItemId)),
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
		/** Removes every item of board `board`, and nothing to restore; its stacking order goes on from where it was. */
		clear: method(obj({ board: BoardId })),
		/** Removes board `board`'s items and row: the board is gone. Safe to repeat. */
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
const BoardsV3 = evolveTable(BoardsV2, (t) => t.add("erased", int({ default: 0 })));

/**
 * Version 4: no snapshots (the board kind's version 4 has none), so no counts of them. A version 3 board's counts of
 * them go; its snapshots' rows (`pi.canvas.snapshots`, never taken from a page or a tool) stay unread.
 */
const Boards = evolveTable(BoardsV3, (t) => t.drop("snapshots").drop("snapshotBytes"));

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
const NEW_BOARD = { nextZ: 0, items: 0, points: 0, chars: 0, erased: 0 };

/** Serves `CanvasStore` on `host`. */
export function serveStore(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(CanvasStore, (_params, self) => {
		const items = self.table(Items);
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

/** The refusal of new words for an item that is no text. */
function notText(board: BoardId, item: ItemId) {
	return invalid("args", `canvas: ${item} on ${board} is no text`, { message: messages.message("notText") });
}
