// The page's sheets in the history (target §21 "Back, reload, links"): a modal sheet or dialog is a history entry with
// the same address and a marker in the history's state, so the browser's and the phone's Back close the topmost sheet
// first. `useSheet` is the only code that pushes, leaves or reads such entries, through the page's history owner
// (`page-history.ts`): each hook's ids are its own (two components may both use "new-session" and only the one asked
// opens), `close()` goes back over its sheet, a navigation closes every sheet first (their entries left, then its
// push), and landing on a sheet entry whose sheet isn't open (Forward, a reload, a restored tab) goes back to the
// deepest live entry, so a reload never shows a stale dialog. A browser's back transition (Chrome on Android) shows an
// entry as it was last painted: an open pushes first and shows its sheet once that has been painted; a close hides
// first and goes back once that has been painted. Browser only; the coordinator takes the window it works on, so its
// tests give it a recorded one.

import { useEffect, useId, useSyncExternalStore } from "react";
import { type HistoryWindow, historyOf, type PageHistory } from "./page-history.ts";

/** One component's sheets: its ids are its own. */
export type Sheet = {
	/** Opens sheet `id`: a history entry with the same address, the sheet shown once that has been painted. */
	open(id: string): void;
	/** Closes this hook's topmost sheet, and any sheet above it: hidden at once, then Back over their entries. */
	close(): void;
	/** Whether this hook's sheet `id` is open: what the component renders from. */
	isOpen(id: string): boolean;
	/** Whether this hook's sheet `id` was asked to open and isn't shown yet (its entry pushed or about to be). */
	isOpening(id: string): boolean;
};

/** One component's sheets on the page's coordinator; they close when the component unmounts. */
export function useSheet(): Sheet {
	const owner = useId();
	const sheets = sheetsOf(window);
	useSyncExternalStore(sheets.subscribe, sheets.version);
	// A component gone while its sheets are open or opening takes all their entries with it: no entry outlives its sheet.
	useEffect(() => () => sheets.release(owner), [sheets, owner]);
	return {
		open: (id) => sheets.open(`${owner}:${id}`),
		close: () => sheets.close(owner),
		isOpen: (id) => sheets.isOpen(`${owner}:${id}`),
		isOpening: (id) => sheets.isOpening(`${owner}:${id}`),
	};
}

/** The marker a sheet entry carries in `history.state`, beside what the base entry's state had. */
export const SHEET_STATE = "p4sheet";

/** A sheet entry's marker: whose sheet it is, how deep in the stack, and the key of the entry below every sheet. */
type Marker = { readonly key: string; readonly depth: number; readonly base: string };

/** An open sheet: its key and its entry's (the Navigation API's key of that history entry). */
type Open = { readonly key: string; readonly entry: string };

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
	/** The sheet asked to open and not shown yet, and how to cancel its push (true when it hadn't run). */
	#opening: string | undefined;
	#cancel: (() => boolean) | undefined;
	#version = 0;
	readonly #listeners = new Set<() => void>();

	constructor(window: HistoryWindow) {
		this.#window = window;
		this.#history = historyOf(window);
		window.navigation.addEventListener("currententrychange", () => this.#landed());
		this.#history.onNavigate(() => this.#close(0));
		// A page loaded on a sheet entry (a reload, a restored tab) has no sheet open: back to its base entry.
		if (markerOf(window.history.state) !== undefined) this.#landed();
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
	 * behind has been painted without it. An open key stays as it is; while one is opening, nothing.
	 */
	open(key: string): void {
		if (this.#opening !== undefined || this.isOpen(key)) return;
		const { navigation } = this.#window;
		// Set first: an idle owner pushes at once, and the landing on its entry must know it as this one's.
		this.#setOpening(key);
		this.#cancel = this.#history.pushSheet(
			(state) => {
				if (this.#stack.length === 0) this.#base = navigation.currentEntry!.key;
				const marker: Marker = { key, depth: this.#stack.length + 1, base: this.#base };
				return { ...baseState(state), [SHEET_STATE]: marker };
			},
			{
				painted: () => {
					if (this.#opening !== key) return;
					this.#setOpening(undefined);
					this.#set([...this.#stack, { key, entry: navigation.currentEntry!.key }]);
				},
				dropped: () => {
					if (this.#opening === key) this.#setOpening(undefined);
				},
			},
		);
	}

	/**
	 * Closes `owner`'s topmost sheet (one still opening, else its topmost open one) and every sheet above it: hidden at
	 * once, then Back over their entries once that has been painted; none open: nothing.
	 */
	close(owner: string): void {
		if (this.#opening?.startsWith(`${owner}:`)) {
			this.#close(this.#stack.length);
			return;
		}
		const at = this.#stack.findLastIndex(({ key }) => key.startsWith(`${owner}:`));
		if (at !== -1) this.#close(at);
	}

	/**
	 * Closes all of `owner`'s sheets, from its lowest open one up (with one still opening): its component went. Back
	 * over all their entries once that has been painted; none: nothing.
	 */
	release(owner: string): void {
		const at = this.#stack.findIndex(({ key }) => key.startsWith(`${owner}:`));
		if (at !== -1) this.#close(at);
		else if (this.#opening?.startsWith(`${owner}:`)) this.#close(this.#stack.length);
	}

	/** Whether the sheet `key` is open. */
	isOpen(key: string): boolean {
		return this.#stack.some((open) => open.key === key);
	}

	/** Whether the sheet `key` was asked to open and isn't shown yet. */
	isOpening(key: string): boolean {
		return this.#opening === key;
	}

	/**
	 * Hides the sheets from stack index `to` up, and the one opening (its push cancelled, or its entry left), then goes
	 * back to the entry below them once that has been painted.
	 */
	#close(to: number): void {
		const opening = this.#opening;
		if (opening !== undefined) this.#setOpening(undefined);
		// `#cancel` is set whenever a sheet is opening: `pushSheet` answers it before anything can close it.
		const pushed = opening !== undefined && !this.#cancel!();
		if (to === this.#stack.length && !pushed) return;
		const below = to === 0 ? this.#base : this.#stack[to - 1]!.entry;
		this.#set(this.#stack.slice(0, to));
		this.#history.traverse(below);
	}

	/**
	 * The page is on another entry (Back, Forward, a reload's restored entry, a move of the owner's): a live sheet entry
	 * or an entry without a marker closes the sheets above it; a dead one (deeper than the open sheets, or another
	 * sheet's at its depth) goes back to the deepest live entry below it. The entry an opening sheet pushed waits for its
	 * paint.
	 */
	#landed(): void {
		const marker = markerOf(this.#window.history.state);
		if (marker === undefined) {
			this.#set([]);
			return;
		}
		if (marker.key === this.#opening) return;
		const entry = this.#window.navigation.currentEntry!.key;
		const shown = this.#stack[marker.depth - 1];
		if (shown?.key === marker.key && shown.entry === entry) {
			this.#set(this.#stack.slice(0, marker.depth));
			return;
		}
		const below = Math.min(this.#stack.length, marker.depth - 1);
		this.#set(this.#stack.slice(0, below));
		this.#history.traverse(below === 0 ? marker.base : this.#stack[below - 1]!.entry);
	}

	/** Sets the sheet opening and tells the subscribers (nothing it shows changed yet). */
	#setOpening(key: string | undefined): void {
		this.#opening = key;
		this.#tell();
	}

	/** Sets the open sheets, tells the subscribers and the history owner (what the page shows changed). */
	#set(stack: readonly Open[]): void {
		if (stack.length === this.#stack.length && stack.every((open, i) => open === this.#stack[i])) return;
		this.#stack = stack;
		this.#history.changed();
		this.#tell();
	}

	/** A change of the open or opening sheets: the subscribers render again. */
	#tell(): void {
		this.#version += 1;
		for (const changed of this.#listeners) changed();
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
