// The page's sheets in the history (target §21 "Back, reload, links"): a modal sheet or dialog is a history entry with
// the same address and a marker in the history's state, so the browser's and the phone's Back close the topmost sheet
// first. `useSheet` is the only code that pushes, pops or reads such entries: each hook's ids are its own (two
// components may both use "new-session" and only the one asked opens), `close()` goes back over its sheet, `finish`
// pops every sheet entry before it navigates, and landing on a sheet entry whose sheet isn't open (Forward, a reload,
// a restored tab) goes back to the deepest live entry, so a reload never shows a stale dialog. A browser's back
// transition (Chrome on Android) shows an entry as it was last painted, so the history moves only from a painted state
// without the sheet: an open pushes first and shows its sheet a frame later, a close hides first and goes back a frame
// later. Browser only; the
// coordinator takes the history and the window it works on, so its tests give it a recorded one.

import { useEffect, useId, useSyncExternalStore } from "react";
import { afterPaint, type PaintFrames } from "./after-paint.ts";

/** One component's sheets: its ids are its own. */
export type Sheet = {
	/** Opens sheet `id`: a history entry with the same address, the sheet shown a frame later. An open one stays. */
	open(id: string): void;
	/** Closes this hook's topmost sheet, and any sheet above it: hidden at once, then Back over their entries. */
	close(): void;
	/** Hides every sheet, pops their entries, then, back on the base entry, runs `then` (a navigation). */
	finish(then: () => void): void;
	/** Whether this hook's sheet `id` is open: what the component renders from. */
	isOpen(id: string): boolean;
};

/** One component's sheets on the page's coordinator; they close when the component unmounts. */
export function useSheet(): Sheet {
	const owner = useId();
	const sheets = sheetsOf(window);
	useSyncExternalStore(sheets.subscribe, sheets.version);
	// A component gone while its sheet is open takes the sheet's entry with it: no entry outlives its sheet.
	useEffect(() => () => sheets.close(owner), [sheets, owner]);
	return {
		open: (id) => sheets.open(`${owner}:${id}`),
		close: () => sheets.close(owner),
		finish: (then) => sheets.finish(then),
		isOpen: (id) => sheets.isOpen(`${owner}:${id}`),
	};
}

/** What the coordinator uses of the page's history. */
export type SheetHistory = Pick<History, "state" | "pushState" | "go">;

/** What the coordinator uses of the page's window: its history, the popstate events and its frames. */
export type SheetWindow = PaintFrames & {
	readonly history: SheetHistory;
	addEventListener(type: "popstate", listener: () => void): void;
};

/** The marker a sheet entry carries in `history.state`, beside what the base entry's state had. */
export const SHEET_STATE = "p4sheet";

/** What waits on the history: an open's entry before its sheet shows, or a go and what runs on its popstate. */
type Pending = { readonly after: (() => void) | undefined };

/** A sheet entry's marker: whose sheet it is and how deep in the stack. */
type Marker = { readonly key: string; readonly depth: number };

/**
 * The page's open sheets, bottom first, and their history entries: the entry of the sheet at stack index `i` has
 * depth `i + 1`; the base entry has none (depth 0). The history moves only from what the page has painted (an open's
 * sheet shows the frame after its push; a close hides the sheets before its go), so a browser's back or forward
 * transition, which shows an entry as it was last painted, never shows a sheet over the page below it. One step at a
 * time: what asks for another while one is pending is queued (an open) or ignored (a close, a finish), and the queue
 * runs once it is over.
 */
export class SheetCoordinator {
	readonly #window: SheetWindow;
	#stack: readonly string[] = [];
	#pending: Pending | undefined;
	#queued: string[] = [];
	#version = 0;
	readonly #listeners = new Set<() => void>();

	constructor(window: SheetWindow) {
		this.#window = window;
		window.addEventListener("popstate", () => this.#landed());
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
		return this.#stack;
	}

	/**
	 * Opens the sheet `key` on top: one entry with the same address, pushed first; the sheet shows once the page left
	 * behind has been painted without it (a back transition shows that entry as it was last painted). An open key
	 * stays as it is.
	 */
	open(key: string): void {
		if (this.#pending !== undefined) {
			this.#queued.push(key);
			return;
		}
		if (this.#stack.includes(key)) return;
		const history = this.#window.history;
		const marker: Marker = { key, depth: this.#stack.length + 1 };
		history.pushState({ ...baseState(history.state), [SHEET_STATE]: marker }, "");
		const opening: Pending = { after: undefined };
		this.#pending = opening;
		afterPaint(this.#window, () => {
			// A landing meanwhile (a quick Back) took the entry away: nothing shows.
			if (this.#pending !== opening) return;
			this.#set([...this.#stack, key]);
			this.#settle(undefined);
		});
	}

	/**
	 * Closes `owner`'s topmost sheet and every sheet above it: hidden at once, then Back over their entries once that
	 * has been painted; none open: nothing.
	 */
	close(owner: string): void {
		if (this.#pending !== undefined) return;
		const at = this.#stack.findLastIndex((key) => key.startsWith(`${owner}:`));
		if (at === -1) return;
		this.#go(at, undefined);
	}

	/**
	 * Hides every sheet at once, pops their entries once that has been painted, then runs `then` (a navigation) on the
	 * base entry; with no sheet open, at once.
	 */
	finish(then: () => void): void {
		if (this.#pending !== undefined) return;
		if (this.#stack.length === 0) {
			then();
			return;
		}
		this.#go(0, then);
	}

	/** Whether the sheet `key` is open. */
	isOpen(key: string): boolean {
		return this.#stack.includes(key);
	}

	/**
	 * Hides the sheets above stack index `to` at once, then, once that has been painted (the entry left is what a
	 * forward transition shows), goes back over their entries; `then` runs on its popstate.
	 */
	#go(to: number, then: (() => void) | undefined): void {
		const delta = to - this.#stack.length;
		const going: Pending = { after: then };
		this.#pending = going;
		this.#set(this.#stack.slice(0, to));
		afterPaint(this.#window, () => {
			if (this.#pending === going) this.#window.history.go(delta);
		});
	}

	/**
	 * The history landed on an entry (Back, Forward, a reload's restored entry, our own `go`): a live sheet entry or
	 * the base entry closes the sheets above it; a dead one (deeper than the open sheets, or another sheet's at its
	 * depth) goes back to the deepest live entry below it.
	 */
	#landed(): void {
		const marker = markerOf(this.#window.history.state);
		const depth = marker?.depth ?? 0;
		const live = marker === undefined || (depth <= this.#stack.length && this.#stack[depth - 1] === marker.key);
		if (!live) {
			const below = Math.min(this.#stack.length, depth - 1);
			this.#set(this.#stack.slice(0, below));
			this.#pending = { after: this.#pending?.after };
			this.#window.history.go(below - depth);
			return;
		}
		const after = this.#pending?.after;
		this.#set(this.#stack.slice(0, depth));
		this.#settle(after);
	}

	/** The pending go is over: `after` runs (`finish`'s navigation), then the opens asked for meanwhile. */
	#settle(after: (() => void) | undefined): void {
		this.#pending = undefined;
		after?.();
		for (const key of this.#queued.splice(0)) this.open(key);
	}

	/** Sets the open sheets and tells the subscribers. */
	#set(stack: readonly string[]): void {
		if (stack.length === this.#stack.length && stack.every((key, i) => key === this.#stack[i])) return;
		this.#stack = stack;
		this.#version += 1;
		for (const changed of this.#listeners) changed();
	}
}

/** Each window's coordinator, gone with its window. */
const coordinators = new WeakMap<SheetWindow, SheetCoordinator>();

/** `window`'s coordinator, made at its first use. */
export function sheetsOf(window: SheetWindow): SheetCoordinator {
	let sheets = coordinators.get(window);
	if (sheets === undefined) {
		sheets = new SheetCoordinator(window);
		coordinators.set(window, sheets);
	}
	return sheets;
}

/** The marker in an entry's state, if it is a sheet entry (the history's state is any page code's: a trust boundary). */
function markerOf(state: unknown): Marker | undefined {
	if (typeof state !== "object" || state === null || !(SHEET_STATE in state)) return undefined;
	const marker = (state as Record<typeof SHEET_STATE, unknown>)[SHEET_STATE];
	if (typeof marker !== "object" || marker === null) return undefined;
	const { key, depth } = marker as Record<string, unknown>;
	return typeof key === "string" && typeof depth === "number" ? { key, depth } : undefined;
}

/** An entry's own state without a sheet marker: what a sheet entry above it keeps beside its marker. */
function baseState(state: unknown): object {
	if (typeof state !== "object" || state === null) return {};
	const { [SHEET_STATE]: _marker, ...rest } = state as Record<string, unknown>;
	return rest;
}
