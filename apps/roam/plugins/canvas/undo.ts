// A person's undo and redo on a board: their own strokes, texts and erases, each kept with what takes it back. A stored
// page slot per person and board (page.md "page slots"), so a reload, an apply and others' changes keep it; per device;
// an erase is undone by restoring its items as they were (`restore`). Bounded at `UNDO_MAX` entries and
// `UNDO_BYTES_MAX` of JSON, the oldest dropped first: undoing an erase keeps the items whole (a long stroke is tens of
// kilobytes), so the byte bound keeps a few large erases from filling the device's storage. An item someone erased
// meanwhile is skipped by every change.

import { arr, lit, nullable, obj, type Static, union } from "@earendil-works/pi-roam/v1";
import { ItemChange, type ItemId, NewItem } from "./contract.ts";
import { canvasWeb } from "./web-plugin.ts";

/**
 * One finished gesture of the person's own, and what takes it back:
 * - `add`: items added (undo erases them; redo adds them again, under their own ids);
 * - `erase`: items erased (undo adds them again; redo erases them);
 * - `change`: items changed (a text rewritten), each as it was (`before`) and as it became (`after`).
 */
const UndoEntry = union([
	obj({ kind: lit("add"), items: arr(NewItem) }),
	obj({ kind: lit("erase"), items: arr(NewItem) }),
	obj({ kind: lit("change"), before: arr(ItemChange), after: arr(ItemChange) }),
]);

/** One finished gesture (see `UndoEntry`). */
export type UndoEntry = Static<typeof UndoEntry>;

/** What can be undone (`done`, the newest last) and redone (`undone`, the next redo last). */
const UndoStacks = obj({ done: arr(UndoEntry), undone: arr(UndoEntry) });

/** What can be undone and redone (see `UndoStacks`). */
export type UndoStacks = Static<typeof UndoStacks>;

/** The most entries kept: what drawing tools usually keep; people use the last 5 to 20. */
export const UNDO_MAX = 100;

/** The most JSON the stacks take on a device, per board: 512 KiB. */
export const UNDO_BYTES_MAX = 512 * 1024;

/** Each board's undo and redo, by the board's id (`null`: nothing done yet). */
export const BoardUndo = canvasWeb.pageSlot<UndoStacks | null>("undo", {
	initial: null,
	stored: { version: 1, schema: nullable(UndoStacks) },
});

/** No stacks: nothing to undo or redo. */
export const NO_STACKS: UndoStacks = { done: [], undone: [] };

/**
 * `stacks` with `entry` done: the redo stack cleared, the oldest dropped past the bounds (an entry over the byte bound
 * by itself is not kept).
 */
export function withDone(stacks: UndoStacks, entry: UndoEntry): UndoStacks {
	// One gesture past the bound on its own (an erase of many long strokes) is kept by no one: keeping it would push out
	// every other entry and still overflow.
	if (bytesOf([entry]) > UNDO_BYTES_MAX) return { done: stacks.done, undone: [] };
	const done = [...stacks.done, entry];
	while (done.length > UNDO_MAX || (done.length > 1 && bytesOf(done) > UNDO_BYTES_MAX)) done.shift();
	return { done, undone: [] };
}

/** How many bytes `entries` take as JSON. */
function bytesOf(entries: readonly UndoEntry[]): number {
	return new TextEncoder().encode(JSON.stringify(entries)).length;
}

/**
 * What a board's Draw takes to undo or redo an entry, each answering the items it applied to (one another erased
 * meanwhile is skipped by the board, and missing here).
 */
export type Undoer = {
	add(items: readonly NewItem[]): Promise<readonly ItemId[]>;
	erase(ids: readonly ItemId[]): Promise<readonly ItemId[]>;
	/** Puts erased items back as they were (author, stacking position), each only while it is still gone. */
	restore(ids: readonly ItemId[]): Promise<readonly ItemId[]>;
	change(changes: readonly ItemChange[]): Promise<readonly ItemId[]>;
};

/**
 * `entry` as far as the board applied it (`applied`: the items it answered): an erase or a change of items someone
 * else erased first keeps only the rest; `undefined` when nothing applied, so nothing is kept to undo.
 */
export function asApplied(entry: UndoEntry, applied: readonly ItemId[]): UndoEntry | undefined {
	const kept = new Set(applied);
	switch (entry.kind) {
		case "add":
		case "erase": {
			const items = entry.items.filter(({ id }) => kept.has(id));
			return items.length === 0 ? undefined : { ...entry, items };
		}
		case "change": {
			const before = entry.before.filter(({ item }) => kept.has(item));
			const after = entry.after.filter(({ item }) => kept.has(item));
			return after.length === 0 ? undefined : { kind: "change", before, after };
		}
	}
}

/** Does `entry` for the first time through `board`; answers what it applied to. */
export function done(entry: UndoEntry, board: Undoer): Promise<readonly ItemId[]> {
	switch (entry.kind) {
		case "add":
			return board.add(entry.items);
		case "erase":
			return board.erase(entry.items.map(({ id }) => id));
		case "change":
			return board.change(entry.after);
	}
}

/**
 * Takes `entry` back through `board`; answers what it applied to. An erase is taken back by restoring its items as
 * they were, by whoever drew them and where they were stacked, never added anew as the person's own.
 */
export function undo(entry: UndoEntry, board: Undoer): Promise<readonly ItemId[]> {
	switch (entry.kind) {
		case "add":
			return board.erase(entry.items.map(({ id }) => id));
		case "erase":
			return board.restore(entry.items.map(({ id }) => id));
		case "change":
			return board.change(entry.before);
	}
}

/** Does `entry` again through `board` after its undo; answers what it applied to. An add comes back by restoring. */
export function redo(entry: UndoEntry, board: Undoer): Promise<readonly ItemId[]> {
	switch (entry.kind) {
		case "add":
			return board.restore(entry.items.map(({ id }) => id));
		case "erase":
			return board.erase(entry.items.map(({ id }) => id));
		case "change":
			return board.change(entry.after);
	}
}
