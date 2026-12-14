// The page's sheets in the history (target §21 "Back, reload, links"): the open sheets, a modal stack, are one history
// entry with the same address as the page under them and a marker in the history's state, so the browser's and the
// phone's Back close the whole stack. `useSheet` is the only code that pushes, leaves or reads that entry, through the
// page's history owner (`page-history.ts`): each hook's ids are its own (two components may both use "new-session" and
// only the one asked opens); the first sheet pushes the stack's entry and shows once that push was made; a sheet opened
// above it, or an inner sheet's `close()`, changes only what is open; the last sheet's close hides it and goes back to
// the entry below; a navigation with sheets open replaces the stack's entry with its page, the sheets closing as that
// write lands; and a stack's entry with no stack open is passed in the person's direction: reached by Forward or a
// forward jump (also one that loads a new document), on to the entry after it when the page can see one (the last
// entry, or one followed by another site's page: below it); by Back, a reload or a restored tab, back to the entry
// below it, so a reload never shows a stale dialog. A traversal is taken from the Navigation API's entry change, or from
// `popstate` alone where the browser withholds that change (WebKit, in a cross-origin frame), once either way. Its
// callbacks (an opener's `ended`, its subscribers) follow the
// owner's rule: called once the operation that produced them ended (`page-history.ts`). Browser only; the coordinator
// takes the window it works on, so its tests give it a recorded one.

import { useCallback, useEffect, useId, useInsertionEffect, useMemo, useRef, useSyncExternalStore } from "react";
import {
	type EntryChange,
	type HistoryWindow,
	historyOf,
	type NavigationStep,
	type PageHistory,
} from "./page-history.ts";

/** One component's sheets: its ids are its own. */
export type Sheet = {
	/**
	 * Opens sheet `id` on top of the open ones. The first pushes the stack's history entry (the same address) and shows
	 * once it was made (while a stack's close is on its way, once that landed); one above shows at once and pushes
	 * nothing. `ended` runs once when this open's sheet ends: closed (`close()`, Back, a navigation, the component
	 * gone), cancelled before it showed, its open ignored (another first sheet was waiting to open, or the component had
	 * gone: an async continuation's late open shows nothing) or never made (the person's Back while it waited, the
	 * browser refusing it). An id already open or opening changes nothing.
	 */
	open(id: string, options?: { readonly ended?: () => void }): void;
	/** Closes this hook's topmost sheet and any sheet above it; the last one open leaves the stack's entry. */
	close(): void;
	/** Whether this hook's sheet `id` is open: what the component renders from. */
	isOpen(id: string): boolean;
};

/**
 * One component's sheets on the page's coordinator; they close when the component unmounts (still mounted but
 * disconnected, as by StrictMode's replayed mount, at the end of that turn unless it connects again). `open` and
 * `close` are one function each for the component's life; the object is new only when this component's open sheets change (another
 * component's don't change it), so a memo keyed on it reads `isOpen` again exactly then. `isOpen` asks the coordinator
 * at the call: an `ended` callback or an async handler reads the sheets as they are then, not as at the render.
 */
export function useSheet(): Sheet {
	const owner = useId();
	const sheets = sheetsOf(window);
	// This component's open sheets, bottom first: the same array until one of them opens or closes.
	const shown = useRef<readonly string[]>(NONE_OPEN);
	const keys = useSyncExternalStore(sheets.subscribe, () => {
		const now = sheets.openOf(owner);
		if (now.length !== shown.current.length || now.some((key, at) => key !== shown.current[at])) shown.current = now;
		return shown.current;
	});
	// Whether the component is mounted: an `open` an async continuation calls after it went opens nothing no one would
	// draw. True from the first render (a child may open its parent's sheet in its own mount effect, which runs first);
	// cleared as its DOM leaves (an insertion effect's cleanup: before any layout cleanup or continuation of the unmount's
	// commit can run), never by StrictMode's replayed mount, which leaves insertion effects alone.
	const live = useRef(true);
	useInsertionEffect(() => {
		live.current = true;
		return () => {
			live.current = false;
		};
	}, []);
	// A component gone while its sheets are open or opening takes them with it: at once when its DOM left (`live` cleared,
	// so the components leaving in one commit release in the order they go), else (still mounted: StrictMode's replayed
	// mount, a hidden `Activity`) at the end of the turn unless it connects again first.
	useEffect(() => {
		sheets.keep(owner);
		return () => {
			if (live.current) sheets.leave(owner);
			else sheets.release(owner);
		};
	}, [sheets, owner]);
	const open = useCallback(
		(id: string, options?: { readonly ended?: () => void }) => {
			if (live.current) sheets.open(`${owner}:${id}`, options?.ended);
			else sheets.ignore(options?.ended);
		},
		[sheets, owner],
	);
	const close = useCallback(() => sheets.close(owner), [sheets, owner]);
	const isOpen = useCallback((id: string) => sheets.isOpen(`${owner}:${id}`), [sheets, owner]);
	// `keys` only marks a change of this component's sheets: a new object then, though every member stays.
	// biome-ignore lint/correctness/useExhaustiveDependencies: `keys` is the change the object stands for.
	return useMemo(() => ({ open, close, isOpen }), [open, close, isOpen, keys]);
}

/** No sheet open. */
const NONE_OPEN: readonly string[] = [];

/** The marker a stack's entry carries in `history.state`, beside what the entry under it had. */
export const SHEET_STATE = "p4sheet";

/** A stack's entry marker: the key of the entry under it. */
type Marker = { readonly base: string };

/** An open sheet: its key and what runs when it ends. */
type Open = { readonly key: string; readonly ended: (() => void) | undefined };

/**
 * The first sheet of a stack, asked to open and not shown yet: its push waits behind a stack's close on its way (or
 * was just refused, its result on its way); `cancel` takes the push out while it waits.
 */
type Opening = { readonly key: string; readonly ended: (() => void) | undefined; cancel: (() => void) | undefined };

/**
 * The page's open sheets, bottom first, all in one history entry while any is open: `#entry`, the Navigation API's key
 * of that entry, over `#base`, the entry under it. One first sheet opens at a time: an open asked while another's push
 * waits is ignored (a second tap).
 */
export class SheetCoordinator {
	readonly #window: HistoryWindow;
	readonly #history: PageHistory;
	#stack: readonly Open[] = [];
	#entry = "";
	#base = "";
	#opening: Opening | undefined;
	readonly #listeners = new Set<() => void>();
	/**
	 * The entry the sheets last took a landing on, and its place: a traversal told twice (`currententrychange`, then
	 * `popstate`) is taken once, and one told by `popstate` alone (WebKit's cross-origin frame) comes from there.
	 */
	#seen: { readonly key: string; readonly index: number };
	/** The owners disconnected this turn while still mounted, in the order they left: released at its end unless kept. */
	readonly #leaving = new Set<string>();

	constructor(window: HistoryWindow) {
		this.#window = window;
		this.#history = historyOf(window);
		// The page starts on an entry (`startPageHistory` keys it).
		const { key, index } = window.navigation.currentEntry!;
		this.#seen = { key, index };
		window.navigation.addEventListener("currententrychange", (event) =>
			this.#history.operation(() => this.#landed(event)),
		);
		// `popstate` follows every traversal, after its entry change (taken already: a second landing would pass a
		// stack's entry from where the first left it); it alone tells one where the frame's browser withholds that change.
		window.addEventListener("popstate", () =>
			this.#history.operation(() => {
				if (this.#isSeen()) return;
				this.#landed({ navigationType: "traverse", from: { index: this.#seen.index } });
			}),
		);
		this.#history.onNavigate((here) => this.#leave(here));
		// A page loaded on a stack's entry has no sheet open: passed as a landing is, from the entry the document was
		// loaded from (a forward jump from another document goes on; a reload, from the entry itself, goes back).
		const marker = markerOf(window.history.state);
		if (marker !== undefined)
			this.#history.operation(() => this.#pass(marker, window.navigation.activation?.from ?? null));
	}

	/** Subscribes `changed` to every change of the open sheets (React's external store). */
	readonly subscribe = (changed: () => void): (() => void) => {
		this.#listeners.add(changed);
		return () => this.#listeners.delete(changed);
	};

	/** The open sheets' keys, bottom first. */
	get stack(): readonly string[] {
		return this.#stack.map(({ key }) => key);
	}

	/**
	 * Opens the sheet `key` on top (see `Sheet.open`): above an open stack at once, in memory; as the first, by pushing
	 * the stack's entry, shown once the owner tells it was made.
	 */
	open(key: string, ended?: () => void): void {
		this.#history.operation(() => {
			if (this.#opening?.key === key || this.isOpen(key)) return;
			if (this.#stack.length > 0) {
				this.#set([...this.#stack, { key, ended }]);
				return;
			}
			if (this.#opening !== undefined) {
				if (ended !== undefined) this.#history.later(ended);
				return;
			}
			this.#first(key, ended);
		});
	}

	/** An open of a component that went: nothing opens, its opener (`ended`) told at once that the sheet ended. */
	ignore(ended: (() => void) | undefined): void {
		this.#history.operation(() => {
			if (ended !== undefined) this.#history.later(ended);
		});
	}

	/** Pushes a new stack's entry for its first sheet, `key`, which shows once that push was made. */
	#first(key: string, ended: (() => void) | undefined): void {
		const { navigation } = this.#window;
		const opening: Opening = { key, ended, cancel: undefined };
		this.#opening = opening;
		const cancel = this.#history.pushStack(
			(state) => {
				// Read when the push is made, which may be later, behind a close's traversal: the entry it is made from.
				this.#base = navigation.currentEntry!.key;
				const marker: Marker = { base: this.#base };
				return { ...baseState(state), [SHEET_STATE]: marker };
			},
			{
				made: () =>
					this.#history.operation(() => {
						if (this.#opening !== opening) return;
						this.#opening = undefined;
						this.#entry = navigation.currentEntry!.key;
						this.#set([{ key, ended }]);
					}),
				notMade: () => this.#history.operation(() => this.#endOpening(opening)),
			},
		);
		// Made or refused at once, its result is on its way and the cancel has nothing left to take out.
		opening.cancel = cancel;
	}

	/** Closes `owner`'s topmost sheet (one still opening, else its topmost open one) and every sheet above it. */
	close(owner: string): void {
		this.#history.operation(() => {
			if (this.#opening?.key.startsWith(`${owner}:`)) {
				this.#endOpening(this.#opening);
				return;
			}
			const at = this.#stack.findLastIndex(({ key }) => key.startsWith(`${owner}:`));
			if (at !== -1) this.#close(at);
		});
	}

	/**
	 * `owner`'s component disconnected while still mounted: its sheets are released (`release`) at the end of the turn,
	 * unless `keep` comes first; nothing another component does in the turn releases them sooner.
	 */
	leave(owner: string): void {
		if (this.#leaving.size === 0) queueMicrotask(() => this.#history.operation(() => this.#settle()));
		this.#leaving.add(owner);
	}

	/** `owner`'s component is connected (again): a release its leaving queued this turn is taken back. */
	keep(owner: string): void {
		this.#leaving.delete(owner);
	}

	/** Releases the owners that left this turn and did not come back, in the order they left. */
	#settle(): void {
		for (const owner of this.#leaving) {
			this.#leaving.delete(owner);
			this.release(owner);
		}
	}

	/** Closes all of `owner`'s sheets, from its lowest open one up, and one still opening: its component went. */
	release(owner: string): void {
		this.#history.operation(() => {
			if (this.#opening?.key.startsWith(`${owner}:`)) this.#endOpening(this.#opening);
			const at = this.#stack.findIndex(({ key }) => key.startsWith(`${owner}:`));
			if (at !== -1) this.#close(at);
		});
	}

	/** Whether the sheet `key` is open. */
	isOpen(key: string): boolean {
		return this.#stack.some((open) => open.key === key);
	}

	/** The keys of `owner`'s open sheets, bottom first: one empty array for an owner with none, else a new array. */
	openOf(owner: string): readonly string[] {
		const prefix = `${owner}:`;
		if (!this.#stack.some(({ key }) => key.startsWith(prefix))) return NONE_OPEN;
		return this.#stack.flatMap(({ key }) => (key.startsWith(prefix) ? [key] : []));
	}

	/** Closes the sheets from stack index `to` up; with none left, the page goes back to the entry under the stack. */
	#close(to: number): void {
		this.#set(this.#stack.slice(0, to));
		if (to === 0) this.#history.traverse(this.#base);
	}

	/** Ends `opening`, if it is still the one: its push taken out while it waits, its opener told. */
	#endOpening(opening: Opening): void {
		if (this.#opening !== opening) return;
		this.#opening = undefined;
		opening.cancel?.();
		if (opening.ended !== undefined) this.#history.later(opening.ended);
	}

	/**
	 * A navigation leaves the sheets: one still opening ends; with a stack open, the navigation replaces the stack's
	 * entry, and the stack closes when that write lands (an entry without the marker); refused, it stays with its entry.
	 * One going where the page is (`here`: the stack's entry has the address of the entry under it) makes no entry: an
	 * open stack closes, back to the entry under it.
	 */
	#leave(here: boolean): NavigationStep {
		if (this.#opening !== undefined) this.#endOpening(this.#opening);
		if (this.#stack.length === 0) return here ? "renew" : "push";
		if (!here) return "replace";
		this.#close(0);
		return "stay";
	}

	/**
	 * The page is on another entry, or its entry changed in place. The open stack's own entry, still marked, keeps the
	 * stack (an address replaced in place, a state updated); anything else closes it (Back or Forward off it, a
	 * navigation's replace of it). A stack's entry with no stack open on it, landed on by a traversal (the person's Back
	 * or Forward: the owner's own traversals go to a base or past a stack's entry, never onto one), is passed.
	 */
	#landed(event: EntryChange): void {
		const current = this.#window.navigation.currentEntry!;
		this.#seen = { key: current.key, index: current.index };
		const marker = markerOf(this.#window.history.state);
		if (marker !== undefined && this.#stack.length > 0 && current.key === this.#entry) return;
		this.#set([]);
		if (marker !== undefined && event.navigationType === "traverse") this.#pass(marker, event.from);
	}

	/** Whether the page is on the entry the sheets last took a landing on. */
	#isSeen(): boolean {
		return this.#window.navigation.currentEntry?.key === this.#seen.key;
	}

	/**
	 * Leaves a stack's entry with no stack open in the direction the person went: reached forward from `from` (the entry
	 * left; `null` from another site or a fresh load), on to the entry after it, the page the person was going to; else
	 * (reached back or from the entry itself, or no entry after it the page can see: the last one, or another site's
	 * page) to its base.
	 */
	#pass(marker: Marker, from: { readonly index: number } | null): void {
		const { navigation } = this.#window;
		const at = navigation.currentEntry!.index;
		const next = from !== null && at > from.index ? navigation.entries()[at + 1] : undefined;
		this.#history.traverse(next?.key ?? marker.base);
	}

	/**
	 * Sets the open sheets and, once the operation has ended, tells each subscriber and the openers of the sheets it
	 * closed (`ended`), each on its own. Every update keeps a prefix of the stack or appends to it, so one of the same
	 * length is the same stack and the sheets closed are the old stack's rest.
	 */
	#set(stack: readonly Open[]): void {
		if (stack.length === this.#stack.length) return;
		const gone = this.#stack.slice(stack.length);
		this.#stack = stack;
		for (const changed of this.#listeners) this.#history.later(changed);
		for (const { ended } of gone) if (ended !== undefined) this.#history.later(ended);
	}
}

/** Each window's coordinator, gone with its window. */
const coordinators = new WeakMap<HistoryWindow, SheetCoordinator>();

/** `window`'s coordinator, made at its first use (the page's at its start: `startPageHistory`). */
export function sheetsOf(window: HistoryWindow): SheetCoordinator {
	let sheets = coordinators.get(window);
	if (sheets === undefined) {
		sheets = new SheetCoordinator(window);
		coordinators.set(window, sheets);
	}
	return sheets;
}

/** The marker in an entry's state, if a stack's entry (the history's state is any page code's: a trust boundary). */
function markerOf(state: unknown): Marker | undefined {
	if (typeof state !== "object" || state === null || !(SHEET_STATE in state)) return undefined;
	const marker = (state as Record<typeof SHEET_STATE, unknown>)[SHEET_STATE];
	if (typeof marker !== "object" || marker === null) return undefined;
	const { base } = marker as Record<string, unknown>;
	return typeof base === "string" ? { base } : undefined;
}

/** An entry's own state without a stack's marker: what a stack's entry keeps beside its marker. */
function baseState(state: unknown): object {
	if (typeof state !== "object" || state === null) return {};
	const { [SHEET_STATE]: _marker, ...rest } = state as Record<string, unknown>;
	return rest;
}
