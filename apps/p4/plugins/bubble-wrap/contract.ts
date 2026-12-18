// The bubble wrap kind (`pi.bubble-wrap.sheet`, `@earendil-works/p4/v1/bubble-wrap`): a sheet of bubbles people and
// agents pop together. See shows the sheet; Play pops a bubble and starts a new sheet, and includes See. A participant
// of a place may make one there. Data only: every facet imports it.

import {
	arr,
	type IdOf,
	int,
	method,
	obj,
	PartyKey,
	participant,
	type Static,
	str,
	viewer,
} from "@earendil-works/p4/v1";
import { messages } from "./messages.ts";
import { bubbleWrapPlugin } from "./plugin.ts";

// The plugin's message catalog, for translations (`translations-de`).
export { messages } from "./messages.ts";

/** How many bubbles a sheet has. */
export const BUBBLES = 56;

/** A bubble's place on the sheet, from 0. */
export const Bubble = int({ min: 0, max: BUBBLES - 1 });

/**
 * A sheet: which round it is (a new sheet is the next), its popped bubbles with who popped each (a party key, the
 * same as the Share list's rows), and how many each popper popped over every round.
 */
export const Sheet = obj({
	round: int({ min: 0 }),
	pops: arr(obj({ bubble: Bubble, by: PartyKey }), { max: BUBBLES }),
	counts: arr(obj({ by: PartyKey, count: int({ min: 1 }) })),
});

/** A sheet (see `Sheet`). */
export type Sheet = Static<typeof Sheet>;

/** A sheet's one view (`pi.bubble-wrap.sheet`). */
export const SheetView = bubbleWrapPlugin.view("sheet");

/** A sheet of bubble wrap: its bubbles and poppers, a pop, a new sheet. */
export const SheetKind = bubbleWrapPlugin.thing("sheet", {
	// 2: a square sheet, 56 bubbles (50 before).
	version: 2,
	make: { atLeast: participant },
	state: { sheet: Sheet },
	methods: {
		/** Pops `bubble`; a bubble popped already stays its first popper's. */
		pop: method(obj({ bubble: Bubble })),
		/** Starts a new sheet, every bubble whole; the counts stay. */
		fresh: method(),
	},
	ticks: {
		read: { label: messages.message("tickRead"), gives: ["sheet"], atLeast: viewer },
		play: { label: messages.message("tickPop"), gives: ["read", "pop", "fresh"], atLeast: participant },
	},
});

/** A sheet's id. */
export type SheetId = IdOf<typeof SheetKind>;
export const SheetId = str<SheetId>();
