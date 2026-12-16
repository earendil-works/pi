// A person's undo and redo on a board: their own strokes, texts and erases, each kept with what takes it back. A
// stored page slot per person and board (page.md "page slots"), so a reload, an apply and others' changes keep it; per
// device. Bounded at `UNDO_MAX` entries and `UNDO_BYTES_MAX` of JSON, the oldest dropped first: undoing an erase keeps
// the items whole (a long stroke is tens of kilobytes), so the byte bound keeps a few large erases from filling the
// device's storage. An item someone erased meanwhile is skipped by every change.

import { arr, lit, nullable, obj, type Static, union } from "@earendil-works/p4/v1";
import { ItemChange, NewItem } from "./contract.ts";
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

/** `stacks` with `entry` done: the redo stack cleared, the oldest dropped past the bounds. */
export function withDone(stacks: UndoStacks, entry: UndoEntry): UndoStacks {
	const done = [...stacks.done, entry];
	while (done.length > UNDO_MAX || (done.length > 1 && bytesOf(done) > UNDO_BYTES_MAX)) done.shift();
	return { done, undone: [] };
}

/** How many bytes `entries` take as JSON. */
function bytesOf(entries: readonly UndoEntry[]): number {
	return new TextEncoder().encode(JSON.stringify(entries)).length;
}

/** What a board's Draw takes to undo or redo an entry. */
export type Undoer = {
	add(items: readonly NewItem[]): Promise<unknown>;
	erase(ids: readonly NewItem["id"][]): Promise<unknown>;
	change(changes: readonly ItemChange[]): Promise<unknown>;
};

/** Takes `entry` back through `board`. */
export function undo(entry: UndoEntry, board: Undoer): Promise<unknown> {
	switch (entry.kind) {
		case "add":
			return board.erase(entry.items.map(({ id }) => id));
		case "erase":
			return board.add(entry.items);
		case "change":
			return board.change(entry.before);
	}
}

/** Does `entry` again through `board`. */
export function redo(entry: UndoEntry, board: Undoer): Promise<unknown> {
	switch (entry.kind) {
		case "add":
			return board.add(entry.items);
		case "erase":
			return board.erase(entry.items.map(({ id }) => id));
		case "change":
			return board.change(entry.after);
	}
}
