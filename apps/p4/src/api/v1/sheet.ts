// The page's sheets in the history (target §21 "Back, reload, links"): a modal sheet or dialog is a history entry with
// the same address and a marker in the history's state, so the browser's and the phone's Back close the topmost sheet
// first. `useSheet` is the only code that pushes, leaves or reads such entries, through the page's history owner
// (`page-history.ts`): each hook's ids are its own (two components may both use "new-session" and only the one asked
// opens), `close()` goes back over its sheet, a navigation closes every sheet first (their entries left, then its
// push), and landing on a sheet entry whose sheet isn't open (Forward, a reload, a restored tab) goes back to the
// deepest live entry, so a reload never shows a stale dialog. A browser's back transition (Chrome on Android) shows an
// entry as it was last painted: an open pushes first and shows its sheet once that has been painted; a close hides
// first and goes back once that has been painted. Its callbacks (an opener's `ended`, its subscribers) follow the
// owner's rule: called once the operation that produced them ended (`page-history.ts`). Browser only; the coordinator
// takes the window it works on, so its tests give it a recorded one.

import { useEffect, useId, useSyncExternalStore } from "react";
import { type HistoryWindow, historyOf, type PageHistory } from "./page-history.ts";

/** One component's sheets: its ids are its own. */
export type Sheet = {
	/**
	 * Opens sheet `id`: a history entry with the same address, the sheet shown once that has been painted. `ended` runs
	 * once when this open's sheet ends: closed (Back, `close()`, a navigation, the component gone), cancelled before it
	 * showed, or the open ignored (another sheet was opening). An id already open or opening changes nothing.
	 */
	open(id: string, options?: { readonly ended?: () => void }): void;
	/** Closes this hook's topmost sheet, and any sheet above it: hidden at once, then Back over their entries. */
	close(): void;
	/** Whether this hook's sheet `id` is open: what the component renders from. */
	isOpen(id: string): boolean;
};

/** One component's sheets on the page's coordinator; they close when the component unmounts. */
export function useSheet(): Sheet {
	const owner = useId();
	const sheets = sheetsOf(window);
	useSyncExternalStore(sheets.subscribe, sheets.version);
	// A component gone while its sheets are open or opening takes all their entries with it: no entry outlives its sheet.
	useEffect(() => () => sheets.release(owner), [sheets, owner]);
	return {
		open: (id, options) => sheets.open(`${owner}:${id}`, options?.ended),
		close: () => sheets.close(owner),
		isOpen: (id) => sheets.isOpen(`${owner}:${id}`),
	};
}

/** The marker a sheet entry carries in `history.state`, beside what the base entry's state had. */
export const SHEET_STATE = "p4sheet";

/** A sheet entry's marker: whose sheet it is, how deep in the stack, and the key of the entry below every sheet. */
type Marker = { readonly key: string; readonly depth: number; readonly base: string };

/** An open sheet: its key, its entry's (the Navigation API's key of that history entry) and what runs when it ends. */
type Open = { readonly key: string; readonly entry: string; readonly ended: (() => void) | undefined };

/**
 * A sheet asked to open and not shown yet: its key, what runs when it ends, and its stage: `queued` (its push waits
 * in the history owner's queue), `pushed` (its entry is the page's, its sheet waiting for the paint). Shown, it is an
 * `Open` of the stack. The stage is set where it changes (the landing on its entry), never inferred.
 */
type Opening = { readonly key: string; readonly ended: (() => void) | undefined; stage: "queued" | "pushed" };

/**
 * The page's open sheets, bottom first, and their history entries: the entry of the sheet at stack index `i` has
 * depth `i + 1`; the base entry has none (depth 0). One sheet opens at a time: an open asked while one is opening is
 * ignored (a second tap). What the stack holds follows the entry the page is on: its own hide, its landing.
 */
export class SheetCoordinator {
	readonly #window: HistoryWindow;
	readonly #history: PageHistory;
	#stack: readonly Open[] = [];
	/** The base entry's key while a sheet is open or opening. */
	#base = "";
	/** The sheet asked to open and not shown yet, and while it is, how to take its push out of the queue. */
	#opening: Opening | undefined;
	#cancel: (() => void) | undefined;
	#version = 0;
	readonly #listeners = new Set<() => void>();

	constructor(window: HistoryWindow) {
		this.#window = window;
		this.#history = historyOf(window);
		window.navigation.addEventListener("currententrychange", () => this.#history.operation(() => this.#landed()));
		this.#history.onNavigate(() => this.#close(0));
		// A page loaded on a sheet entry (a reload, a restored tab) has no sheet open: back to its base entry.
		if (markerOf(window.history.state) !== undefined) this.#history.operation(() => this.#landed());
	}

	/** Subscribes `changed` to every change of the open sheets (React's external store). */
	readonly subscribe = (changed: () => void): (() => void) => {
		this.#listeners.add(changed);
		return () => this.#listeners.delete(changed);
	};

	/** A number that changes with every change of the open sheets. */
	readonly version = (): number => this.#version;

	/** The open sheets' keys, bottom first. */
	get stack(): readonly string[] {
		return this.#stack.map(({ key }) => key);
	}

	/**
	 * Opens the sheet `key` on top: one entry with the same address, pushed first; the sheet shows once the page left
	 * behind has been painted without it; `ended` runs once when it ends (see `Sheet.open`). An open or opening key
	 * stays as it is; while another is opening, nothing: its `ended` runs at once.
	 */
	open(key: string, ended?: () => void): void {
		this.#history.operation(() => this.#open(key, ended));
	}

	/** `open`'s work, inside one of the owner's operations. */
	#open(key: string, ended: (() => void) | undefined): void {
		if (this.#opening?.key === key || this.isOpen(key)) return;
		if (this.#opening !== undefined) {
			if (ended !== undefined) this.#history.later(ended);
			return;
		}
		const { navigation } = this.#window;
		// Set first: an idle owner pushes at once, and the landing on its entry must know it as this one's.
		const opening: Opening = { key, ended, stage: "queued" };
		this.#opening = opening;
		this.#cancel = this.#history.pushSheet(
			(state) => {
				if (this.#stack.length === 0) this.#base = navigation.currentEntry!.key;
				const marker: Marker = { key, depth: this.#stack.length + 1, base: this.#base };
				return { ...baseState(state), [SHEET_STATE]: marker };
			},
			{
				painted: () =>
					this.#history.operation(() => {
						if (this.#opening !== opening) return;
						this.#opened();
						this.#set([...this.#stack, { key, entry: navigation.currentEntry!.key, ended }]);
					}),
				dropped: () =>
					this.#history.operation(() => {
						if (this.#opening !== opening) return;
						this.#opened();
						if (ended !== undefined) this.#history.later(ended);
					}),
			},
		);
	}

	/**
	 * Closes `owner`'s topmost sheet (one still opening, else its topmost open one) and every sheet above it: hidden at
	 * once, then Back over their entries once that has been painted; none open: nothing.
	 */
	close(owner: string): void {
		this.#history.operation(() => {
			if (this.#opening?.key.startsWith(`${owner}:`)) {
				this.#close(this.#stack.length);
				return;
			}
			const at = this.#stack.findLastIndex(({ key }) => key.startsWith(`${owner}:`));
			if (at !== -1) this.#close(at);
		});
	}

	/**
	 * Closes all of `owner`'s sheets, from its lowest open one up (with one still opening): its component went. Back
	 * over all their entries once that has been painted; none: nothing.
	 */
	release(owner: string): void {
		this.#history.operation(() => {
			const at = this.#stack.findIndex(({ key }) => key.startsWith(`${owner}:`));
			if (at !== -1) this.#close(at);
			else if (this.#opening?.key.startsWith(`${owner}:`)) this.#close(this.#stack.length);
		});
	}

	/** Whether the sheet `key` is open. */
	isOpen(key: string): boolean {
		return this.#stack.some((open) => open.key === key);
	}

	/**
	 * Hides the sheets from stack index `to` up, and the one opening (its push cancelled, or its entry left), then goes
	 * back to the entry below them once that has been painted; their openers are told they ended.
	 */
	#close(to: number): void {
		const opening = this.#opening;
		// A queued opening's push leaves the queue (a navigation may have dropped it already). `#cancel` is set while an
		// opening is queued: `pushSheet` answers it before anything can close it (it is set after `#opening` only because
		// an idle owner pushes inside that call, and the landing must know the key).
		if (opening?.stage === "queued") this.#cancel!();
		const pushed = opening?.stage === "pushed";
		if (opening !== undefined) this.#opened();
		if (to < this.#stack.length || pushed) {
			const below = to === 0 ? this.#base : this.#stack[to - 1]!.entry;
			this.#set(this.#stack.slice(0, to));
			this.#history.traverse(below);
		}
		if (opening?.ended !== undefined) this.#history.later(opening.ended);
	}

	/** The opening is over (shown, dropped or cancelled): its cancel goes with it, and all it holds. */
	#opened(): void {
		this.#opening = undefined;
		this.#cancel = undefined;
	}

	/**
	 * The page is on another entry (Back, Forward, a reload's restored entry, a move of the owner's): a live sheet entry
	 * or an entry without a marker closes the sheets above it. A dead one (deeper than the open sheets, or another
	 * sheet's at its depth) after the person's traversal or a reload goes back to the deepest live entry below it; after
	 * the owner's own traversal it is a step on the way, and the owner's next move (queued with it) goes on from there.
	 * The entry an opening sheet pushed waits for its paint.
	 */
	#landed(): void {
		const marker = markerOf(this.#window.history.state);
		if (marker === undefined) {
			this.#set([]);
			return;
		}
		if (marker.key === this.#opening?.key) {
			// The opening's own push: its entry is the page's now, its sheet shows once painted.
			this.#opening.stage = "pushed";
			return;
		}
		const entry = this.#window.navigation.currentEntry!.key;
		const shown = this.#stack[marker.depth - 1];
		if (shown?.key === marker.key && shown.entry === entry) {
			this.#set(this.#stack.slice(0, marker.depth));
			return;
		}
		const below = Math.min(this.#stack.length, marker.depth - 1);
		this.#set(this.#stack.slice(0, below));
		if (this.#history.ownTraversal) return;
		this.#history.traverse(below === 0 ? marker.base : this.#stack[below - 1]!.entry);
	}

	/**
	 * Sets the open sheets, tells the history owner (what the page shows changed) and, once the operation has ended, each
	 * subscriber and the openers of the sheets it closed (`ended`), each on its own. Every update keeps a prefix of the
	 * stack or appends to it, so one of the same length is the same stack and the sheets closed are the old stack's rest.
	 */
	#set(stack: readonly Open[]): void {
		if (stack.length === this.#stack.length) return;
		const gone = this.#stack.slice(stack.length);
		this.#stack = stack;
		this.#version += 1;
		this.#history.changed();
		for (const changed of this.#listeners) this.#history.later(changed);
		for (const { ended } of gone) if (ended !== undefined) this.#history.later(ended);
	}
}

/** Each window's coordinator, gone with its window. */
const coordinators = new WeakMap<HistoryWindow, SheetCoordinator>();

/** `window`'s coordinator, made at its first use. */
export function sheetsOf(window: HistoryWindow): SheetCoordinator {
	let sheets = coordinators.get(window);
	if (sheets === undefined) {
		sheets = new SheetCoordinator(window);
		coordinators.set(window, sheets);
	}
	return sheets;
}

/** The marker in an entry's state, if a sheet entry's (the history's state is any page code's: a trust boundary). */
function markerOf(state: unknown): Marker | undefined {
	if (typeof state !== "object" || state === null || !(SHEET_STATE in state)) return undefined;
	const marker = (state as Record<typeof SHEET_STATE, unknown>)[SHEET_STATE];
	if (typeof marker !== "object" || marker === null) return undefined;
	const { key, depth, base } = marker as Record<string, unknown>;
	return typeof key === "string" && typeof depth === "number" && typeof base === "string"
		? { key, depth, base }
		: undefined;
}

/** An entry's own state without a sheet marker: what a sheet entry above it keeps beside its marker. */
function baseState(state: unknown): object {
	if (typeof state !== "object" || state === null) return {};
	const { [SHEET_STATE]: _marker, ...rest } = state as Record<string, unknown>;
	return rest;
}
