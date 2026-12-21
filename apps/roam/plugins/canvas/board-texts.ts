// The words of a board's text items, live (`BoardText`, `BoardTextView`): each text item's words are a shared text of
// the board, keyed by the item's id (the base's text per key: target §4 "A text per thing"), so people and agents type
// in one text at once, merged, each with their cursor. A page's editor holds the item's `BoardTextView` while it is
// open; its first open gives the text its first state from the item's row (an item drawn by an agent, or kept from
// before). After each edit the row's copy of the words is written (`change`), so the board's picture, the agents'
// reads and every page not editing the text show it. An agent's change of an item's words goes through the text too,
// merged with whoever types. The text goes with its item: an erase, a clear and the board's deletion retire it (an
// undone erase gives the text its first state from the row again).

import {
	type Admission,
	type Admit,
	allow,
	type Caller,
	type Ctx,
	constant,
	deny,
	type FacetHost,
	forbidden,
	type PiRoamPrincipal,
	type Reference,
} from "@earendil-works/pi-roam/v1";
import { callerKey, callerOfPrincipal, Gives } from "@earendil-works/pi-roam/v1/server";
import { type BoardId, BoardKind, BoardText, BoardTextView, type ItemId } from "./contract.ts";
import { canvasPlugin } from "./plugin.ts";
import { CanvasStore } from "./store.ts";

/** The board's texts' server side: one shared text per text item, by the item's id. */
export const BoardTexts = canvasPlugin.textServer(BoardKind, BoardText, { maxLength: 2_000 });

/** Serves `BoardTextView` on `host`: a text item's words for an editor (see the file's head). */
export function serveBoardTexts(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(
		BoardTextView,
		({ workspace, board, item }, principal, _admitted, self) => {
			const caller = callerOfPrincipal(principal);
			const store = self.get(CanvasStore, {});
			const given = self.get(Gives, { workspace, callerKey: callerKey(principal) }).answers;
			const text = BoardTexts.at(self, board, caller, item);
			const { members } = text;
			// Draw edits; Read alone looks (a reader's editor is read only, and its edits refused here too).
			const draws = () => {
				const answer = Object.hasOwn(given.value, board) ? given.value[board] : undefined;
				return answer?.kind === BoardKind.name && answer.ticks.includes("draw");
			};
			return {
				// A served object's state and events are themselves; a kind's are thunks (`thingServer`).
				text: members.text(),
				textCursors: members.textCursors(),
				textSelect: members.textSelect,
				textOpen: async (args, ctx) => {
					// Its first state, the row's words, before anyone's first open of it; nothing once it has one.
					const words = await store.textOf({ board, item }, ctx);
					if (words !== null) await BoardTexts.start(board, words, ctx, item);
					return members.textOpen(args, ctx);
				},
				textEdit: async (args, ctx) => {
					if (!draws()) throw forbidden("canvas: you may not write on this board");
					const edited = await members.textEdit(args, ctx);
					await copied(store, board, item, (await text.read(ctx)).text, ctx);
					return edited;
				},
			};
		},
		{ admit: reader },
	);
}

/**
 * Writes a text's words into its item's row (`change`), so what reads the row shows them: a text emptied keeps its
 * last words there (a text item has one character at least; erasing it is the person's own act).
 */
async function copied(
	store: Reference<typeof CanvasStore>,
	board: BoardId,
	item: ItemId,
	words: string,
	ctx: Ctx<PiRoamPrincipal>,
): Promise<void> {
	if (words === "") return;
	await store.change({ board, changes: [{ item, text: words }] }, ctx);
}

/**
 * An agent's or a person's change of text item `item`'s words, made on the item's text (merged with whoever types)
 * and copied into its row: answers whether it was a text item to change.
 */
export async function retexted(
	store: Reference<typeof CanvasStore>,
	board: BoardId,
	item: ItemId,
	words: string,
	caller: Caller,
	ctx: Ctx<PiRoamPrincipal>,
): Promise<boolean> {
	const before = await store.textOf({ board, item }, ctx);
	if (before === null) return false;
	await BoardTexts.start(board, before, ctx, item);
	const now = await BoardTexts.writing(
		board,
		item,
		caller,
		ctx,
		async (text) => (await text.setText(words, ctx)).text,
	);
	await copied(store, board, item, now, ctx);
	return true;
}

/** Retires the texts of `items` on board `board` (an erase, a clear): safe for items that had none. */
export async function retired(board: BoardId, items: readonly ItemId[], ctx: Ctx<PiRoamPrincipal>): Promise<void> {
	for (const item of items) await BoardTexts.retire(board, item, ctx);
}

const OPEN: Admission<Record<string, never>> = allow({});

const NO_LOOK: Admission<never> = deny("canvas: no access to this board");

/** `BoardTextView`'s admission: a person or a session's agents who may look at the board where they see it. */
const reader: Admit<typeof BoardTextView, PiRoamPrincipal> = ({ workspace, board }, principal, self) => {
	if (principal.kind === "server") return constant(NO_LOOK);
	const { answers } = self.get(Gives, { workspace, callerKey: callerKey(principal) });
	return self.derive([answers], ([given]) => {
		const answer = Object.hasOwn(given, board) ? given[board] : undefined;
		return answer?.kind === BoardKind.name && answer.ticks.includes("read") ? OPEN : NO_LOOK;
	});
};
