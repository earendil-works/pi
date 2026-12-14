// The scrollers inside the main area at each history entry (`entry-scroll.ts`): a view's own panes (an app's screen
// below its header, a transcript, a sidebar's list) keep their positions per entry as the main area does. A screen Back
// returns to is drawn anew (another route drew another tree in its place), so its scrollers are new elements starting
// at their start, or a list following its end at the end; the browser's restoration keeps none of them. Each scroller
// the page scrolled (any scroll event in the main area's subtree, heard in the capture phase: the person's, a view's, a
// restore's) is known by its place in the tree below the main area: per element from the main area down, its tag, its
// class and how many earlier siblings have both (a CSS module's class names its part; a state attribute, which changes,
// takes no part). When the page leaves an entry, each known scroller still in the main area is kept with its position,
// and whether it was at its end (its content's end is kept as the end: a list that grew meanwhile is put at its new
// end, where it follows it). Arriving at an entry with scrollers kept, each is put back (`restore.ts`) once an element
// at its place is drawn: at once, or as the screen's elements come, until none came for `QUIET_MS` or the page moves
// on; it carries `data-restoring` meanwhile (`"end"` while it goes to its end), so a list placing itself (the
// transcript, following its end) tells that scroll from its own. A scroller kept at a place no element takes again (a
// state class changed, the screen draws otherwise) stays at its start, as before; one inside another scrolled one (a
// code block scrolled sideways in a transcript) is not kept.

import { EntryRecord, type EntryStorage, type Position } from "./entry-positions.ts";
import { chromePlugin } from "./plugin.ts";
import { QUIET_MS, restore, type Waiting } from "./restore.ts";

/** An element's place below the main area: per element from the main area down, its tag, class and index among both. */
export type Place = readonly (readonly [tag: string, className: string, index: number])[];

/** A scroller kept: its place, its position, and whether it was at its content's end. */
export type KeptScroller = readonly [place: Place, top: number, left: number, end: boolean];

/** The session storage record of the scrollers' positions: an entry's id to its scrollers kept, the latest last. */
const RECORD = chromePlugin.id("scrollers");

/** The scrollers' positions per history entry, in the tab's session storage (`entry-positions.ts`). */
export function scrollerRecord(storage: EntryStorage | undefined): EntryRecord<readonly KeptScroller[]> {
	return new EntryRecord(storage, RECORD, readKept);
}

/** Within this many pixels of its content's end, a scroller is at its end (a transcript's own measure). */
const AT_END = 4;

/** The scrollers inside `main`: the ones the page scrolled, and the restore of an entry's. */
export class Scrollers {
	readonly #main: HTMLElement;
	/**
	 * Every element in the main area the page scrolled, until `take` finds it gone: as many as the page scrolled
	 * between two steps.
	 */
	readonly #scrolled = new Set<HTMLElement>();
	/** The restores of the entry arrived at still waiting, with what each puts back. */
	readonly #waiting = new Map<HTMLElement, { readonly restore: Waiting; readonly kept: KeptScroller }>();
	/** The scrollers of the entry arrived at that no element takes yet. */
	#pending: KeptScroller[] = [];
	#search: { readonly changes: MutationObserver; quiet: ReturnType<typeof setTimeout> } | undefined;
	readonly #heard = (event: Event) => {
		const target = event.target;
		if (target !== this.#main && target instanceof HTMLElement) this.#scrolled.add(target);
	};

	constructor(main: HTMLElement) {
		this.#main = main;
		main.addEventListener("scroll", this.#heard, { capture: true, passive: true });
	}

	/**
	 * The scrollers to keep for the entry left: each scrolled one still in the main area, at its position; one whose
	 * restore still waits, or no element took yet, at the position it waits for. Not one inside another scrolled one (a
	 * code block scrolled sideways in a transcript): what is drawn around it may differ when its place is drawn again
	 * (a list's rows), so its place could name another element.
	 */
	take(): readonly KeptScroller[] {
		const kept: KeptScroller[] = [...this.#pending];
		for (const element of this.#scrolled) if (!this.#main.contains(element)) this.#scrolled.delete(element);
		for (const element of this.#scrolled) {
			if (this.#inScrolled(element)) continue;
			const waiting = this.#waiting.get(element);
			if (waiting !== undefined && !waiting.restore.yielded()) {
				kept.push(waiting.kept);
				continue;
			}
			const [top, left] = [element.scrollTop, element.scrollLeft];
			const end = top > 0 && element.scrollHeight - element.clientHeight - top <= AT_END;
			kept.push([placeOf(element, this.#main), top, left, end]);
		}
		return kept;
	}

	/** Puts `kept` back: each scroller once an element takes its place, until none came for `QUIET_MS`. */
	restore(kept: readonly KeptScroller[]): void {
		this.stop();
		this.#pending = [...kept];
		this.#find();
		if (this.#pending.length === 0) return;
		const changes = new MutationObserver(() => {
			this.#find();
			if (this.#pending.length === 0) this.#endSearch();
			else if (this.#search !== undefined) {
				clearTimeout(this.#search.quiet);
				this.#search.quiet = setTimeout(() => this.#endSearch(), QUIET_MS);
			}
		});
		changes.observe(this.#main, { childList: true, subtree: true });
		this.#search = { changes, quiet: setTimeout(() => this.#endSearch(), QUIET_MS) };
	}

	/** Ends the restores and the search of the entry arrived at (the page moved on). */
	stop(): void {
		this.#endSearch();
		for (const { restore } of [...this.#waiting.values()]) restore.stop();
		this.#waiting.clear();
	}

	/** Stops listening, and every restore (the frame unmounts). */
	close(): void {
		this.stop();
		this.#main.removeEventListener("scroll", this.#heard, { capture: true });
	}

	/** Whether `element` is inside another scrolled element. */
	#inScrolled(element: HTMLElement): boolean {
		for (const other of this.#scrolled) if (other !== element && other.contains(element)) return true;
		return false;
	}

	/** Restores each pending scroller an element now takes the place of. */
	#find(): void {
		this.#pending = this.#pending.filter((kept) => {
			const element = elementAt(this.#main, kept[0]);
			if (element === undefined) return true;
			this.#scrolled.add(element);
			const position: Position = [kept[3] ? Number.POSITIVE_INFINITY : kept[1], kept[2]];
			// Marked from before its scroll until that scroll's event (dispatched before the next frame's callbacks), also
			// where the restore reaches the position at once and marks nothing: a list following its end on its own tells
			// the restore's scroll from its own by the mark, and a restore to its end (`"end"`), which it follows anyway,
			// from one to a place it must stay at (page.md, "Back keeps your own scrollers too").
			element.dataset.restoring = kept[3] ? "end" : "";
			const restored = restore(element, position, () => this.#waiting.delete(element));
			if (restored.kind === "waiting") this.#waiting.set(element, { restore: restored, kept });
			else
				requestAnimationFrame(() => {
					if (!this.#waiting.has(element)) delete element.dataset.restoring;
				});
			return false;
		});
	}

	/** Stops looking for the pending scrollers' elements: they stay at their start. */
	#endSearch(): void {
		if (this.#search === undefined) return;
		this.#search.changes.disconnect();
		clearTimeout(this.#search.quiet);
		this.#search = undefined;
		this.#pending = [];
	}
}

/** `element`'s place below `main` (`element` inside it). */
function placeOf(element: HTMLElement, main: HTMLElement): Place {
	const place: [string, string, number][] = [];
	for (let node: Element = element; node !== main; node = node.parentElement!) {
		const [tag, className] = [node.tagName, node.getAttribute("class") ?? ""];
		let index = 0;
		for (let sibling = node.previousElementSibling; sibling !== null; sibling = sibling.previousElementSibling)
			if (sibling.tagName === tag && (sibling.getAttribute("class") ?? "") === className) index++;
		place.push([tag, className, index]);
	}
	return place.reverse();
}

/** The element at `place` below `main`, where one is drawn there (an HTML element). */
function elementAt(main: HTMLElement, place: Place): HTMLElement | undefined {
	let node: Element = main;
	for (const [tag, className, index] of place) {
		let found: Element | undefined;
		let count = 0;
		for (const child of node.children)
			if (child.tagName === tag && (child.getAttribute("class") ?? "") === className && count++ === index) {
				found = child;
				break;
			}
		if (found === undefined) return undefined;
		node = found;
	}
	return node instanceof HTMLElement && node !== main ? node : undefined;
}

/** An entry's stored scrollers: a list of places, positions and end marks (none for anything broken). */
function readKept(value: unknown): readonly KeptScroller[] | undefined {
	if (!Array.isArray(value)) return undefined;
	const kept: KeptScroller[] = [];
	for (const item of value) {
		if (!Array.isArray(item) || item.length !== 4) return undefined;
		const [place, top, left, end] = item as unknown[];
		if (!Array.isArray(place) || !Number.isFinite(top) || !Number.isFinite(left) || typeof end !== "boolean")
			return undefined;
		const read: [string, string, number][] = [];
		for (const step of place as unknown[]) {
			if (!Array.isArray(step) || step.length !== 3) return undefined;
			const [tag, className, index] = step as unknown[];
			if (typeof tag !== "string" || typeof className !== "string" || !Number.isInteger(index)) return undefined;
			read.push([tag, className, index as number]);
		}
		kept.push([read, top as number, left as number, end]);
	}
	return kept;
}
