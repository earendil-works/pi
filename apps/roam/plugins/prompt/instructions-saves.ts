// An instructions thing's saves on the page: one queue per thing, kept in a page slot, so it outlives the editor.
// Opening the editor again with a save out joins the same queue, so an earlier opening's last text never lands after
// the new edits. One save at a time, the text asked last, until the store holds it; a refusal stops the queue (the next
// ask tries again).

import { plugin, type Result, type SlotHandle, slotOf, useHost, usePageSlot } from "@earendil-works/pi-roam/v1/web";
import { useMemo } from "react";
import type { InstructionsId } from "./contract.ts";

/**
 * A thing's saves: the text asked for last (`want`), what the store holds as far as the page knows (`stored`), whether
 * a save is out, how many have landed on this page (`landed`), and the last refusal's words.
 */
export type Saves = {
	readonly want: string;
	readonly stored: string;
	readonly out: boolean;
	readonly landed: number;
	readonly error: string | undefined;
};

/** Each instructions thing's saves on this page, by thing. */
const InstructionsSaves = plugin("pi.prompt").pageSlot<Saves | undefined>("instructions-saves", { initial: undefined });

/** Thing `thing`'s saves now (none before its first ask on this page), and their handle (`askSave` takes it). */
export function useSaves(thing: InstructionsId): readonly [Saves | undefined, SlotHandle<Saves | undefined>] {
	const [saves] = usePageSlot(InstructionsSaves, thing);
	const handle = slotOf(useHost(), InstructionsSaves, thing);
	return useMemo(() => [saves, handle] as const, [saves, handle]);
}

/**
 * Asks for the text to be `text`; `live` is the text as the page reads it, what the store holds while no save is out.
 * `send` makes one save, answering its result.
 */
export function askSave(
	saves: SlotHandle<Saves | undefined>,
	text: string,
	live: string,
	send: (text: string) => Promise<Result<null>>,
): void {
	saves.set((now) => ({
		want: text,
		stored: now?.out === true ? now.stored : live,
		out: now?.out ?? false,
		landed: now?.landed ?? 0,
		error: undefined,
	}));
	void drain(saves, send);
}

/** Sends the text asked last until the store holds it, unless a drain runs already: that one sends it. */
async function drain(saves: SlotHandle<Saves | undefined>, send: (text: string) => Promise<Result<null>>) {
	const first = saves.read();
	if (first === undefined || first.out) return;
	saves.set({ ...first, out: true });
	for (;;) {
		// Set by `askSave` before any drain: never undefined here.
		const now = saves.read()!;
		if (now.want === now.stored) {
			saves.set({ ...now, out: false });
			return;
		}
		const want = now.want;
		const sent = await send(want);
		if (sent.kind === "failed") {
			saves.set((after) => ({ ...after!, out: false, error: sent.error }));
			return;
		}
		saves.set((after) => ({ ...after!, stored: want, landed: after!.landed + 1 }));
	}
}
