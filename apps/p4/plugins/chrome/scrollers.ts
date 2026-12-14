// The scrollers inside the main area at each history entry (`entry-scroll.ts`): a view's own panes (an app's screen
// below its header, a transcript, a sidebar's list) keep their positions per entry as the main area does. A screen Back
// returns to is drawn anew (another route drew another tree in its place), so its scrollers are new elements starting
// at their start, or a list following its end at the end; the browser's restoration keeps none of them. Each scroller
// the page scrolled (any scroll event in the main area's subtree, heard in the capture phase: the person's, a view's, a
// restore's) is known by its place in the tree below the main area: per element from the main area down, its tag, its
// class and how many earlier siblings have both (a CSS module's class names its part; a state attribute, which changes,
// takes no part). When the page leaves an entry, each known scroller still in the main area is kept with its position,
// whether it was at its end (its content's end is kept as the end: a list that grew meanwhile is put at its new end,
// where it follows it), and the rows it showed that carry a `data-scroll-anchor` key (a list's rows), each with its
// offset from the scroller's top. Arriving at an entry with scrollers kept, each is put back (`restore.ts`) once an
// element at its place is drawn, however late its screen draws it, until the person acts on the main area or the page
// moves on: by the first of its rows drawn, put at its offset again (however the rows above it measure now: estimated,
// or loaded anew), at the pixel position until one is (or where the list says the first lies: while none is drawn the
// scroller carries `data-scroll-wanted`, its key, and a list loading its rows in pages loads until it is in and answers
// `data-scroll-wanted-at`); it carries `data-restoring` meanwhile (`"end"` while it goes to its end), so a list placing
// itself (the transcript, following its end) tells that scroll from its own. A scroller kept at a place no element
// takes again (a state class changed, the screen draws otherwise) stays at its start, as before; one inside another
// scrolled one (a code block scrolled sideways in a transcript) is not kept.

import { EntryRecord, type EntryStorage } from "./entry-positions.ts";
import { chromePlugin } from "./plugin.ts";
import { type Aim, PERSON, restore, type Waiting } from "./restore.ts";

/** An element's place below the main area: per element from the main area down, its tag, class and index among both. */
export type Place = readonly (readonly [tag: string, className: string, index: number])[];

/**
 * A row a scroller is put back by: its `data-scroll-anchor` key, and its top's distance below the scroller's top edge
 * (less than 0: it starts above it).
 */
export type ScrollAnchor = readonly [key: string, offset: number];

/**
 * A scroller kept: its place, its position, whether it was at its content's end, and the rows with a
 * `data-scroll-anchor` it showed, in order.
 */
export type KeptScroller = readonly [
	place: Place,
	top: number,
	left: number,
	end: boolean,
	anchors: readonly ScrollAnchor[],
];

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
	/** Looking for the pending scrollers' elements as the main area's elements come. */
	#search: MutationObserver | undefined;
	readonly #acted = () => this.#endSearch();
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
			kept.push([placeOf(element, this.#main), top, left, end, end ? [] : anchorsShown(element)]);
		}
		return kept;
	}

	/**
	 * Puts `kept` back: each scroller once an element takes its place, however late its screen draws it (its data
	 * loading), until the person acts on the main area or the page moves on (`stop`).
	 */
	restore(kept: readonly KeptScroller[]): void {
		this.stop();
		this.#pending = [...kept];
		this.#find();
		if (this.#pending.length === 0) return;
		this.#search = new MutationObserver(() => {
			this.#find();
			if (this.#pending.length === 0) this.#endSearch();
		});
		this.#search.observe(this.#main, { childList: true, subtree: true });
		for (const type of PERSON) this.#main.addEventListener(type, this.#acted, { capture: true, passive: true });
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
			const aim = aimOf(element, kept);
			// Marked from before its scroll until that scroll's event (dispatched before the next frame's callbacks), also
			// where the restore reaches the position at once and marks nothing: a list following its end on its own tells
			// the restore's scroll from its own by the mark, and a restore to its end (`"end"`), which it follows anyway,
			// from one to a place it must stay at (page.md, "Back keeps your own scrollers too").
			element.dataset.restoring = kept[3] ? "end" : "";
			const restored = restore(element, aim, () => {
				this.#waiting.delete(element);
				delete element.dataset.scrollWanted;
			});
			if (restored.kind === "waiting") {
				this.#waiting.set(element, { restore: restored, kept });
				// None of its rows drawn: a list that draws only some of its rows (a virtual list) brings the first in and
				// says where it lies (page.md, "A list keeps its reader's row").
				const first = kept[4][0];
				if (first !== undefined && !aim().final) element.dataset.scrollWanted = first[0];
			} else
				requestAnimationFrame(() => {
					if (!this.#waiting.has(element)) delete element.dataset.restoring;
				});
			return false;
		});
	}

	/** Stops looking for the pending scrollers' elements: they stay at their start. */
	#endSearch(): void {
		if (this.#search === undefined) return;
		this.#search.disconnect();
		for (const type of PERSON) this.#main.removeEventListener(type, this.#acted, { capture: true });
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

/**
 * The rows with a `data-scroll-anchor` that `scroller` shows (any part of them inside its viewport), in order, each with
 * its top's distance below the viewport's top edge.
 */
function anchorsShown(scroller: HTMLElement): readonly ScrollAnchor[] {
	const view = viewTop(scroller);
	const bottom = view + scroller.clientHeight;
	const anchors: ScrollAnchor[] = [];
	for (const row of scroller.querySelectorAll<HTMLElement>("[data-scroll-anchor]")) {
		const { top, bottom: end } = row.getBoundingClientRect();
		if (end > view && top < bottom) anchors.push([row.dataset.scrollAnchor!, top - view]);
	}
	return anchors;
}

/**
 * Where a kept scroller goes, worked out at each try of its restore: by the first of its rows drawn, put where it was
 * (however the rows above it measure now); until one is drawn, where the list says the first lies
 * (`data-scroll-wanted-at`, the list drawing the rows there), else at the pixel position on the way; without rows, the
 * position itself, or its content's end.
 */
function aimOf(scroller: HTMLElement, kept: KeptScroller): () => Aim {
	const [, top, left, end, anchors] = kept;
	const pixels: Aim = { position: [end ? Number.POSITIVE_INFINITY : top, left], final: anchors.length === 0 };
	return () => {
		for (const [key, offset] of anchors) {
			const row = scroller.querySelector(`[data-scroll-anchor="${CSS.escape(key)}"]`);
			if (row === null) continue;
			const shift = row.getBoundingClientRect().top - viewTop(scroller) - offset;
			return { position: [scroller.scrollTop + shift, left], final: true };
		}
		// The list's answer: a number of its own writing, for the row the chrome asked for (`find`).
		const at = Number(scroller.dataset.scrollWantedAt);
		if (scroller.dataset.scrollWantedAt === undefined || !Number.isFinite(at)) return pixels;
		return { position: [at - anchors[0]![1], left], final: false };
	};
}

/** Where `scroller`'s viewport starts on the page: its content's top edge inside its border. */
function viewTop(scroller: HTMLElement): number {
	return scroller.getBoundingClientRect().top + scroller.clientTop;
}

/** An entry's stored scrollers: a list of places, positions, end marks and rows (none for anything broken). */
function readKept(value: unknown): readonly KeptScroller[] | undefined {
	if (!Array.isArray(value)) return undefined;
	const kept: KeptScroller[] = [];
	for (const item of value) {
		if (!Array.isArray(item) || item.length !== 5) return undefined;
		const [place, top, left, end, rows] = item as unknown[];
		if (
			!Array.isArray(place) ||
			!Number.isFinite(top) ||
			!Number.isFinite(left) ||
			typeof end !== "boolean" ||
			!Array.isArray(rows)
		)
			return undefined;
		const anchors: ScrollAnchor[] = [];
		for (const row of rows as unknown[]) {
			if (!Array.isArray(row) || row.length !== 2 || typeof row[0] !== "string" || !Number.isFinite(row[1]))
				return undefined;
			anchors.push([row[0], row[1] as number]);
		}
		const read: [string, string, number][] = [];
		for (const step of place as unknown[]) {
			if (!Array.isArray(step) || step.length !== 3) return undefined;
			const [tag, className, index] = step as unknown[];
			if (typeof tag !== "string" || typeof className !== "string" || !Number.isInteger(index)) return undefined;
			read.push([tag, className, index as number]);
		}
		kept.push([read, top as number, left as number, end, anchors]);
	}
	return kept;
}
