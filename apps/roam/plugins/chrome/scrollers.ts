// The scrollers inside the main area at each history entry (`entry-scroll.ts`): a view's own panes keep their positions
// per entry as the main area does. A screen Back returns to is drawn anew, so its scrollers are new elements, and the
// browser's restoration keeps none of them.
//
// A scroller is known by its place below the main area: per element, its tag, its class and how many earlier siblings
// have both (a CSS module's class names its part; a state attribute, which changes, takes no part). One kept at a place
// no element takes again stays at its start; one inside another scrolled one is not kept.
//
// A scroller at its end is kept as at its end (`atEnd`): a list that grew meanwhile is put at its new end. Otherwise it
// is put back by its first drawn row carrying a `data-scroll-anchor` key, at that row's offset, however the rows above it
// measure now. While no such row is drawn, or too little above it, it carries `data-scroll-wanted` (the key of the first
// it showed), and a list loading in pages loads until that is in and answers `data-scroll-wanted-at`. It carries
// `data-restoring` meanwhile, so a list placing itself (the transcript, following its end) tells that scroll from its own.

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

/**
 * A scroller put back at once: what it was put back by, where that put it, whether its scroll event came, and how many
 * frames looked at it. The element held weakly: a background tab draws no frame, and it may not stay for one.
 */
type Placed = {
	readonly slot: WeakRef<HTMLElement>;
	readonly kept: KeptScroller;
	readonly top: number;
	told: boolean;
	readonly frames: number;
};

/** The most frames a scroller put back keeps its mark for: one whose content never rests is its list's to hold. */
const SETTLE_FRAMES = 10;

/** The scrollers inside `main`: the ones the page scrolled, and the restore of an entry's. */
export class Scrollers {
	readonly #main: HTMLElement;
	/**
	 * Every element in the main area the page scrolled, until `take` finds it gone (also when a new element is heard:
	 * as many as the page scrolled between two steps), each held weakly: an element the main area lost (a view drawn
	 * anew in its place, as an apply of its plugin draws it) goes with its subtree before any step.
	 */
	readonly #scrolled = new Set<WeakRef<HTMLElement>>();
	/** The slot in `#scrolled` of each element there, so one scrolled again takes no second. */
	readonly #slots = new WeakMap<HTMLElement, WeakRef<HTMLElement>>();
	/**
	 * The restores of the entry arrived at still waiting, with what each puts back. One whose element leaves the main
	 * area ends (`#changed`): it would keep the element and what it holds.
	 */
	readonly #waiting = new Map<HTMLElement, { readonly restore: Waiting; readonly kept: KeptScroller }>();
	/** The scrollers of the entry arrived at that no element takes yet. */
	#pending: KeptScroller[] = [];
	/** Whether the pending scrollers' elements are looked for as the main area's elements come. */
	#searching = false;
	/** The main area's changes, observed while a restore waits or a pending scroller has no element yet (`#watch`). */
	readonly #changes = new MutationObserver((records) => this.#changed(records));
	#watching = false;
	/** The scrollers put back at once whose mark still stands (`#settle`), and the one frame that looks at them next. */
	#settling: { readonly frame: number; readonly placed: Placed[] } | undefined;
	readonly #acted = () => this.#endSearch();
	readonly #heard = (event: Event) => {
		const target = event.target;
		if (target === this.#main || !(target instanceof HTMLElement)) return;
		this.#note(target);
		for (const placed of this.#settling?.placed ?? []) if (placed.slot.deref() === target) placed.told = true;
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
		const scrolled = this.#inMain();
		for (const element of scrolled) {
			if (scrolled.some((other) => other !== element && other.contains(element))) continue;
			const waiting = this.#waiting.get(element);
			if (waiting !== undefined && !waiting.restore.yielded()) {
				kept.push(waiting.kept);
				continue;
			}
			const [top, left] = [element.scrollTop, element.scrollLeft];
			const end = atEnd(element);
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
		if (this.#pending.length > 0) {
			this.#searching = true;
			for (const type of PERSON) this.#main.addEventListener(type, this.#acted, { capture: true, passive: true });
		}
		this.#watch();
	}

	/** Ends the restores and the search of the entry arrived at (the page moved on); the marks still due come off now. */
	stop(): void {
		this.#endSearch();
		for (const { restore } of [...this.#waiting.values()]) restore.stop();
		this.#waiting.clear();
		this.#watch();
		if (this.#settling === undefined) return;
		cancelAnimationFrame(this.#settling.frame);
		for (const { slot } of this.#settling.placed) delete slot.deref()?.dataset.restoring;
		this.#settling = undefined;
	}

	/** Stops listening, and every restore (the frame unmounts). */
	close(): void {
		this.stop();
		this.#main.removeEventListener("scroll", this.#heard, { capture: true });
	}

	/** Keeps `element` as scrolled, once; a new one first drops the slots of elements gone or out of the main area. */
	#note(element: HTMLElement): void {
		if (this.#slots.has(element)) return;
		this.#inMain();
		const slot = new WeakRef(element);
		this.#slots.set(element, slot);
		this.#scrolled.add(slot);
	}

	/** The scrolled elements still in the main area, in the order they were first scrolled; the others' slots dropped. */
	#inMain(): HTMLElement[] {
		const found: HTMLElement[] = [];
		for (const slot of this.#scrolled) {
			const element = slot.deref();
			if (element !== undefined && this.#main.contains(element)) {
				found.push(element);
				continue;
			}
			this.#scrolled.delete(slot);
			if (element !== undefined) this.#slots.delete(element);
		}
		return found;
	}

	/**
	 * The main area changed: a waiting restore whose element left it ends (a view drawn anew in its place, or gone),
	 * also where no search runs; the search looks for the pending scrollers' elements.
	 */
	#changed(records: readonly MutationRecord[]): void {
		if (this.#waiting.size > 0 && records.some((record) => record.removedNodes.length > 0))
			for (const [element, { restore }] of this.#waiting) if (!this.#main.contains(element)) restore.stop();
		if (this.#searching) {
			this.#find();
			if (this.#pending.length === 0) this.#endSearch();
		}
		this.#watch();
	}

	/** Observes the main area's changes while a restore waits or the search runs, and only then. */
	#watch(): void {
		const needed = this.#searching || this.#waiting.size > 0;
		if (needed === this.#watching) return;
		this.#watching = needed;
		if (needed) this.#changes.observe(this.#main, { childList: true, subtree: true });
		else this.#changes.disconnect();
	}

	/** Restores each pending scroller an element now takes the place of. */
	#find(): void {
		this.#pending = this.#pending.filter((kept) => {
			const element = elementAt(this.#main, kept[0]);
			if (element === undefined) return true;
			this.#note(element);
			// Left at its end, a list that follows its end itself (`data-follows-end`: the transcript) is told so for a
			// frame (`"end"`) and puts itself there: it owns its position (a message it reveals for this visit wins over
			// the end). Followed by the restore as its content grows, a running turn (never quiet) kept it restoring, and
			// the restore checked the layout at every change.
			if (kept[3] && element.dataset.followsEnd !== undefined) {
				element.dataset.restoring = "end";
				this.#settle(element, kept, true);
				return false;
			}
			const aim = aimOf(element, kept);
			// Marked from before its scroll until that scroll's event (dispatched before the next frame's callbacks), also
			// where the restore reaches the position at once and marks nothing: a list following its end on its own tells
			// the restore's scroll from its own by the mark, and a restore to its end (`"end"`), which it follows anyway,
			// from one to a place it must stay at (page.md, "Back keeps your own scrollers too").
			element.dataset.restoring = kept[3] ? "end" : "";
			const from = element.scrollTop;
			const restored = restore(element, aim, () => {
				this.#waiting.delete(element);
				delete element.dataset.scrollWanted;
				this.#watch();
				// Reached by a write just now: as one that reached it at once.
				if (!this.#main.contains(element) || !isReached(element, aim())) return;
				element.dataset.restoring = kept[3] ? "end" : "";
				this.#settle(element, kept, false);
			});
			if (restored.kind === "waiting") {
				this.#waiting.set(element, { restore: restored, kept });
				// The first row it showed is missing: a list that draws only some of its rows (a virtual list) brings it in and
				// says where it lies (page.md, "A list keeps its reader's row"). Also where a later one is drawn, but too little
				// above it to put it where it was.
				const first = kept[4][0];
				const { position, final } = aim();
				const isShort = !final || position[0] < element.scrollTop;
				if (first !== undefined && isShort && rowOf(element, first[0]) === null)
					element.dataset.scrollWanted = first[0];
			} else this.#settle(element, kept, element.scrollTop === from);
			return false;
		});
	}

	/**
	 * Takes `element`'s restore mark off once the scroll that put it back was `told` (its event: the next frame's first
	 * step) and it still stands there: until then a list keeps no row of its own, and what the page draws meanwhile (a
	 * path's chip below, the composer's line) moves the reader in one that stands on its end. Put back again then.
	 */
	#settle(element: HTMLElement, kept: KeptScroller, told: boolean): void {
		this.#settleNext([{ slot: new WeakRef(element), kept, top: element.scrollTop, told, frames: 0 }]);
	}

	/** Has `placed` looked at in the next frame, with the others due. */
	#settleNext(placed: readonly Placed[]): void {
		this.#settling ??= { frame: requestAnimationFrame(() => this.#settled()), placed: [] };
		this.#settling.placed.push(...placed);
	}

	/** A frame's look at the scrollers put back: the mark off those that stand, and those somebody scrolled since. */
	#settled(): void {
		// Set from the frame's request until here (its frame runs, or `close` cancels it).
		const { placed } = this.#settling!;
		this.#settling = undefined;
		const still: Placed[] = [];
		for (const each of placed) {
			const element = each.slot.deref();
			// One that waits by now keeps its mark for that restore.
			if (element === undefined || this.#waiting.has(element)) continue;
			const isScrolled = Math.abs(element.scrollTop - each.top) >= 1;
			if (isScrolled || each.frames === SETTLE_FRAMES) delete element.dataset.restoring;
			else if (!each.told) still.push({ ...each, frames: each.frames + 1 });
			else if (putBack(element, each.kept))
				still.push({ ...each, top: element.scrollTop, told: false, frames: each.frames + 1 });
			else delete element.dataset.restoring;
		}
		if (still.length > 0) this.#settleNext(still);
	}

	/** Stops looking for the pending scrollers' elements: they stay at their start. */
	#endSearch(): void {
		if (!this.#searching) return;
		this.#searching = false;
		for (const type of PERSON) this.#main.removeEventListener(type, this.#acted, { capture: true });
		this.#pending = [];
		this.#watch();
	}
}

/**
 * Whether `scroller` is at its content's end. Laid out from its end (`flex-direction: column-reverse`: the transcript
 * where the browser has no scroll anchoring), it counts from there: 0 at the end, negative above. Elsewhere 0 is the
 * start, never the end.
 */
function atEnd(scroller: HTMLElement): boolean {
	const top = scroller.scrollTop;
	// A list that follows its own end may stand on an old end while an answer
	// grows. Ask for the new end before taking a reader past zero for a follower.
	if (scroller.dataset.followsEnd !== undefined && scroller.dataset.scrollEnd !== undefined) {
		const end = Number(scroller.dataset.scrollEnd);
		if (Number.isFinite(end)) return end - top <= AT_END;
	}
	const style = getComputedStyle(scroller);
	if (style.display.endsWith("flex") && style.flexDirection === "column-reverse") return -top <= AT_END;
	return top > 0 && scroller.scrollHeight - scroller.clientHeight - top <= AT_END;
}

/** Whether `aim` is where `element` stands. */
function isReached(element: HTMLElement, { position, final }: Aim): boolean {
	return final && Math.abs(position[0] - element.scrollTop) < 1 && Math.abs(position[1] - element.scrollLeft) < 1;
}

/** Puts `element` back once more where its rows moved since; whether it did. */
function putBack(element: HTMLElement, kept: KeptScroller): boolean {
	if (kept[3] || element.clientHeight === 0) return false;
	const aim = aimOf(element, kept)();
	if (!aim.final || isReached(element, aim)) return false;
	const from = element.scrollTop;
	element.scrollTo({ top: aim.position[0], left: aim.position[1], behavior: "instant" });
	return element.scrollTop !== from;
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
	// To the end where the content may have grown: one laid out from its end (`atEnd`) is there at its position, 0.
	const pixels: Aim = {
		position: [end && top > 0 ? Number.POSITIVE_INFINITY : top, left],
		final: anchors.length === 0,
	};
	return () => {
		for (const [key, offset] of anchors) {
			const row = rowOf(scroller, key);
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

/** The row of `scroller` with the `data-scroll-anchor` `key`, where it is drawn. */
function rowOf(scroller: HTMLElement, key: string): Element | null {
	return scroller.querySelector(`[data-scroll-anchor="${CSS.escape(key)}"]`);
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
