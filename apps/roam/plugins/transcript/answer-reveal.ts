// Writes an answer in letter by letter (Max's Text reveal spec), a long one in its parts (`answer-parts.ts`): Elanor's
// `TextReveal` walks all of its root at each change, which over a long answer was a quarter of what WebKit did while it was
// written. After Elanor's `revealer.ts`, in its words: one point moves
// through the text at the pace of Elanor's tokens; the CSS Custom Highlight API paints what lies past it transparent,
// and the last letters in six steps, so a word has its place from its first letter on and nothing moves. React renders
// the text as it arrives and is never asked for anything.
//
// WebKit looks up the style of every highlight the page has at every text it paints, whether a range is there or not (seven
// took most of the painting in a throw through a long conversation). So they are there only while the reader sees the words
// that come; elsewhere the letters come as they are.
//
// Here the point moves through the parts that are mounted, in order. Only those from the point on are read, again when they
// change: one passed is done with and never looked at again.

import { type RefObject, useLayoutEffect, useSyncExternalStore } from "react";

/** Elanor's highlights, whose looks are in its stylesheet: the hidden rest, then the fade's steps. */
const HIDDEN = "elanor-reveal-hidden";
const FADES = [0, 1, 2, 3, 4, 5].map((step) => `elanor-reveal-fade-${step}`);

/** The longest step a frame takes, in ms: the first after a pause doesn't jump. */
const LONGEST_FRAME = 100;

/** How quickly the pace follows its target, in ms for two thirds of the way: a burst is met at once, then slows gently. */
const RISING = 60;
const FALLING = 200;
const LEAST_LEFT = 50;

/** An element that shows with the letter it starts at (`data-reveal`, Elanor's contract). */
type Mark = {
	readonly element: HTMLElement;
	readonly kind: "whole" | "with-next" | "hold";
	readonly at: number;
	readonly end: number;
};

/** A mounted part: its text nodes, where each starts in it, its marks. */
type Part = {
	readonly start: number;
	readonly root: HTMLElement;
	texts: Text[];
	offsets: number[];
	length: number;
	marks: Mark[];
	/** Changed since it was read. */
	stale: boolean;
};

type Pace = { readonly least: number; readonly catchUp: number; readonly fade: number };

/** The reveal of one answer's text, kept while its conversation shows: a part mounted again goes on where it was. */
export class AnswerReveal {
	/** `now`: what is there as its first parts mount shows at once. */
	readonly #from: "start" | "now";
	readonly #listeners = new Set<() => void>();
	readonly #parts = new Map<number, Part>();
	/** The mounted parts the reveal isn't done with, in order, and where each starts among them all. */
	#ahead: Part[] = [];
	#bases: number[] = [];
	#total = 0;
	/** The reveal's point: a letter of a part. */
	#point = { start: -1, at: 0 };
	#cursor = 0;
	/** The end of the last whole element the point reached. */
	#wholeEnd = 0;
	#begun = false;
	#complete = false;
	#done = false;
	#pace: Pace | undefined;
	#speed = 0;
	/** When the text that arrived last should show. */
	#deadline = 0;
	#last = 0;
	#frame = 0;
	#queued = false;
	/** The point over the last fade, oldest first. */
	#history: { readonly time: number; readonly point: number }[] = [];
	#painted = -1;
	/** As painted last, no letter is still fading in. */
	#still = false;
	/** The page has the highlights. */
	#named = false;
	readonly #tinted = new Set<HTMLElement>();
	/** What the page lends, asked for as the first part mounts: a reveal is made where rows are, also outside a page. */
	#hidden!: Range;
	#fades!: readonly Range[];
	#reduced!: MediaQueryList;
	#changes: MutationObserver | undefined;
	/** Which parts the reader can see; all until it says so. */
	#sight!: IntersectionObserver;
	readonly #unseen = new Set<Element>();

	constructor(from: "start" | "now") {
		this.#from = from;
	}

	readonly subscribe = (listener: () => void): (() => void) => {
		this.#listeners.add(listener);
		return () => this.#listeners.delete(listener);
	};

	/** Whether letters still wait or more may come. */
	readonly revealing = (): boolean => !this.#done;

	/** Reveals the part at `start` in `root` in its turn, until the answer is called (its row leaves the list). */
	mount(start: number, root: HTMLElement): () => void {
		if (this.#done || CSS.highlights === undefined) return () => {};
		const passed = this.#begun && start < this.#point.start;
		if (passed) return () => {};
		this.#changes ??= this.#equip(root);
		const part: Part = { start, root, texts: [], offsets: [], length: 0, marks: [], stale: true };
		this.#parts.set(start, part);
		this.#sight.observe(root);
		this.#changes.observe(root, {
			subtree: true,
			childList: true,
			characterData: true,
			attributes: true,
			attributeFilter: ["data-state", "data-reveal"],
		});
		// What shows at once hides nothing, not even until the microtask below: a table's hidden rows take no room, and the
		// page may measure it before then (Back puts a reader above it at their place).
		if (this.#begun || this.#from === "start") root.dataset.revealing = "";
		// All the parts of this commit at once, still before the frame paints.
		if (!this.#queued) queueMicrotask(() => this.#changed());
		this.#queued = true;
		return () => {
			if (this.#parts.get(start) !== part) return;
			this.#let([part]);
			if (this.#parts.size === 0) this.#rest();
			else this.#stale();
		};
	}

	#equip(root: HTMLElement): MutationObserver {
		this.#hidden = new Range();
		this.#fades = FADES.map(() => new Range());
		this.#reduced = matchMedia("(prefers-reduced-motion: reduce)");
		this.#sight = new IntersectionObserver(
			(entries) => {
				for (const { target, isIntersecting } of entries) {
					if (isIntersecting) this.#unseen.delete(target);
					else this.#unseen.add(target);
				}
				// Caught up with what came unseen: the letters after it are written in again.
				if (this.#pace !== undefined && this.#atOnce) this.#returned();
			},
			{ root: root.closest("[data-transcript-scroller]"), rootMargin: "50% 0px" },
		);
		return new MutationObserver((records) => {
			for (const { target } of records)
				for (const part of this.#ahead) if (part.root.contains(target)) part.stale = true;
			this.#changed();
		});
	}

	/** All of the text is there: once its last letter shows the reveal is over. */
	complete(): void {
		if (this.#complete || this.#done) return;
		this.#complete = true;
		// A browser that paints no highlights shows the text as it comes: nothing to wait for.
		if (CSS.highlights === undefined) this.#finish();
		else if (this.#parts.size > 0) this.#schedule();
	}

	#stale(): void {
		if (!this.#queued) queueMicrotask(() => this.#changed());
		this.#queued = true;
	}

	/** Text came or changed: read it, and paint before the browser does. */
	#changed(): void {
		this.#queued = false;
		if (this.#done || this.#parts.size === 0) return;
		// What is there as the first parts mount shows: only the last of them, where more comes, is ever read.
		if (!this.#begun && this.#from === "now") {
			const last = Math.max(...this.#parts.keys());
			this.#let([...this.#parts.values()].filter(({ start }) => start !== last));
		}
		const before = this.#total;
		this.#read();
		if (this.#pace === undefined) {
			this.#pace = paceOf(getComputedStyle(this.#ahead[0]!.root));
			this.#speed = this.#pace.least;
			document.addEventListener("visibilitychange", this.#returned);
			this.#reduced.addEventListener("change", this.#motionChanged);
		}
		if (this.#total > before) this.#deadline = performance.now() + this.#pace.catchUp;
		if (!this.#begun) {
			this.#begun = true;
			if (this.#from === "now" || this.#reduced.matches) this.#cursor = this.#total;
			this.#showMarks("instant");
			for (const { root } of this.#ahead) root.dataset.revealing = "";
		} else if (this.#atOnce) this.#catchUp();
		else {
			this.#passMarks();
			this.#showMarks("fade");
		}
		this.#painted = -1;
		this.#paint(performance.now());
		this.#schedule();
	}

	/** Reads the parts that changed, and finds the point among them all. */
	#read(): void {
		this.#ahead = [...this.#parts.values()].sort((a, b) => a.start - b.start);
		this.#bases = [];
		this.#total = 0;
		// Its own block may have left the list: then at the start of the next there is.
		let cursor: number | undefined;
		for (const part of this.#ahead) {
			if (part.stale) readPart(part);
			if (part.start === this.#point.start) cursor = this.#total + Math.min(this.#point.at, part.length);
			else if (part.start > this.#point.start) cursor ??= this.#total;
			this.#bases.push(this.#total);
			this.#total += part.length;
		}
		const shift = (cursor ?? this.#total) - this.#cursor;
		this.#cursor += shift;
		this.#wholeEnd += shift;
		if (shift !== 0)
			this.#history = this.#history.map(({ time, point }) => ({ time, point: Math.max(0, point + shift) }));
	}

	readonly #returned = (): void => {
		if (document.visibilityState !== "visible") return;
		this.#catchUp();
		this.#paint(performance.now());
		this.#schedule();
	};

	readonly #motionChanged = (): void => {
		if (!this.#reduced.matches) return;
		this.#catchUp();
		this.#paint(performance.now());
		this.#schedule();
	};

	/** What comes shows as it is: no motion is wanted, or none of the parts that still wait is in sight. */
	get #atOnce(): boolean {
		return this.#reduced.matches || this.#ahead.every(({ root }) => this.#unseen.has(root));
	}

	#catchUp(): void {
		this.#cursor = Math.max(this.#cursor, this.#limit());
		this.#showMarks("instant");
		this.#history = [];
		this.#painted = -1;
	}

	#schedule(): void {
		if (this.#frame !== 0 || this.#done || this.#parts.size === 0 || (this.#reduced.matches && !this.#complete))
			return;
		this.#last = performance.now();
		this.#frame = requestAnimationFrame(this.#tick);
	}

	readonly #tick = (now: number): void => {
		this.#frame = 0;
		const elapsed = Math.min(Math.max(now - this.#last, 0), LONGEST_FRAME);
		this.#last = now;
		if (this.#atOnce) this.#catchUp();
		else {
			this.#advance(elapsed);
			this.#showMarks("fade");
		}
		this.#paint(now);
		this.#pass(now);
		if (this.#complete && this.#cursor >= this.#total && this.#settled(now) && !this.#waits()) this.#finish();
		else if (!this.#settled(now)) this.#frame = requestAnimationFrame(this.#tick);
	};

	#advance(elapsed: number): void {
		const limit = this.#limit();
		const left = this.#deadline - performance.now();
		const behind = limit - this.#cursor;
		const { least } = this.#pace!;
		const target = Math.max(least, (behind * 1000) / Math.max(left, LEAST_LEFT));
		const smoothing = target > this.#speed ? RISING : FALLING;
		this.#speed = Math.max(least, this.#speed + (target - this.#speed) * (1 - Math.exp(-elapsed / smoothing)));
		this.#moveTo(Math.max(this.#cursor, Math.min(limit, this.#cursor + (this.#speed * elapsed) / 1000)));
	}

	#moveTo(cursor: number): void {
		this.#cursor = cursor;
		const index = this.#partAt(cursor);
		const part = this.#ahead[index];
		if (part !== undefined) this.#point = { start: part.start, at: cursor - this.#bases[index]! };
	}

	/** Where the point may go: up to what waits for a drawing, or for the text that is still to come. */
	#limit(): number {
		for (const [index, part] of this.#ahead.entries())
			for (const mark of part.marks) {
				const at = this.#bases[index]! + mark.at;
				if (at >= this.#cursor && this.#holds(mark)) return at;
			}
		return this.#total;
	}

	#holds({ kind, element }: Mark): boolean {
		return kind === "hold" ? !this.#complete : element.dataset.state === "loading";
	}

	#waits(): boolean {
		return this.#limit() < this.#total || this.#ahead.some(({ marks }) => marks.some((mark) => this.#holds(mark)));
	}

	/** What lies before the point shows without fading, also an element React drew again. */
	#passMarks(): void {
		for (const [index, { marks }] of this.#ahead.entries())
			for (const mark of marks) {
				if (this.#bases[index]! + mark.at >= this.#cursor) return;
				mark.element.dataset.revealShown ??= "instant";
			}
	}

	#showMarks(how: "fade" | "instant"): void {
		for (const [index, part] of this.#ahead.entries()) {
			const base = this.#bases[index]!;
			if (base > this.#cursor) return;
			for (const mark of part.marks) {
				if (base + mark.at > this.#cursor || this.#holds(mark)) return;
				if (mark.element.dataset.revealShown !== undefined) continue;
				mark.element.dataset.revealShown = how;
				if (how === "instant" || mark.kind !== "whole") continue;
				if (mark.element.dataset.state !== undefined) this.#moveTo(Math.max(this.#cursor, base + mark.end));
				else this.#wholeEnd = Math.max(this.#wholeEnd, base + mark.end);
			}
		}
	}

	/** What shows: up to the point, or past it to the end of a whole element it is in. */
	get #visible(): number {
		return Math.max(this.#cursor, Math.min(this.#wholeEnd, this.#total));
	}

	#settled(now: number): boolean {
		const moved = this.#history.at(-1)?.time ?? Number.NEGATIVE_INFINITY;
		return this.#cursor >= this.#limit() && now - moved >= this.#pace!.fade;
	}

	/** Done with the parts the point left behind, once their last letters have faded in. */
	#pass(now: number): void {
		const fading = this.#pointAt(now - this.#pace!.fade);
		let count = 0;
		while (count < this.#ahead.length - 1 && this.#bases[count + 1]! <= Math.min(fading, this.#cursor)) count++;
		if (count === 0) return;
		const before = this.#bases[count]!;
		this.#let(this.#ahead.slice(0, count));
		this.#ahead = this.#ahead.slice(count);
		this.#bases = this.#bases.slice(count).map((base) => base - before);
		this.#total -= before;
		this.#wholeEnd -= before;
		this.#history = this.#history.map(({ time, point }) => ({ time, point: Math.max(0, point - before) }));
		this.#painted = -1;
		this.#moveTo(this.#cursor - before);
	}

	#paint(now: number): void {
		const visible = this.#visible;
		if (!this.#atOnce && this.#history.at(-1)?.point !== visible) this.#history.push({ time: now, point: visible });
		const { fade } = this.#pace!;
		while (this.#history.length > 1 && this.#history[1]!.time <= now - fade) this.#history.shift();
		const moved = this.#history.at(-1)?.time ?? Number.NEGATIVE_INFINITY;
		this.#name(!this.#atOnce);
		if (this.#painted === visible && this.#still) return;
		this.#painted = visible;
		this.#still = now - moved >= fade;
		this.#set(this.#hidden, visible, this.#total);
		const step = fade / FADES.length;
		const fading: (readonly [number, number])[] = [];
		for (const [index, range] of this.#fades.entries()) {
			const from = this.#pointAt(now - (index + 1) * step);
			const to = this.#pointAt(now - index * step);
			this.#set(range, from, to);
			if (to > from) fading.push([from, to]);
		}
		if (tints()) this.#tint(fading);
	}

	/** Has the page know the highlights, or not. */
	#name(named: boolean): void {
		if (this.#named === named) return;
		this.#named = named;
		const change = named ? addTo : removeFrom;
		change(HIDDEN, this.#hidden);
		for (const [step, range] of this.#fades.entries()) change(FADES[step]!, range);
	}

	/** The point at `time`, from those painted over the last fade. */
	#pointAt(time: number): number {
		let point = this.#history[0]?.point ?? this.#visible;
		for (const each of this.#history) {
			if (each.time > time) break;
			point = each.point;
		}
		return point;
	}

	#set(range: Range, from: number, to: number): void {
		const end = this.#ahead.at(-1)?.root;
		if (end === undefined || from >= this.#total || to <= from) {
			range.collapse(true);
			if (end !== undefined) {
				range.setStart(end, end.childNodes.length);
				range.collapse(true);
			}
			return;
		}
		const [first, at] = this.#nodeAt(from);
		range.setStart(first, at);
		if (to >= this.#total) range.setEnd(end, end.childNodes.length);
		else range.setEnd(...this.#nodeAt(to));
	}

	#partAt(point: number): number {
		let index = this.#bases.length - 1;
		while (index > 0 && this.#bases[index]! > point) index--;
		return Math.max(index, 0);
	}

	/** The text node letter `point` is in, and where. */
	#nodeAt(point: number): [Text, number] {
		let index = this.#partAt(point);
		// A part without text (a rule) holds no letter: the next one's first.
		while (this.#ahead[index]!.texts.length === 0) index++;
		const { texts, offsets } = this.#ahead[index]!;
		const at = Math.max(0, point - this.#bases[index]!);
		let low = 0;
		let high = texts.length - 1;
		while (low < high) {
			const middle = (low + high + 1) >> 1;
			if (offsets[middle]! <= at) low = middle;
			else high = middle - 1;
		}
		return [texts[low]!, Math.min(at - offsets[low]!, texts[low]!.length)];
	}

	/** Gives the elements whose letters fade their own color, which the steps mix with transparency (`tints`). */
	#tint(fading: readonly (readonly [number, number])[]): void {
		const untinted: HTMLElement[] = [];
		for (const [from, to] of fading) {
			for (let index = this.#partAt(from); index < this.#ahead.length && this.#bases[index]! < to; index++) {
				const { texts, offsets } = this.#ahead[index]!;
				for (const [at, text] of texts.entries()) {
					const begins = this.#bases[index]! + offsets[at]!;
					if (begins >= to || begins + text.length <= from) continue;
					const element = text.parentElement;
					if (element === null || this.#tinted.has(element)) continue;
					this.#tinted.add(element);
					untinted.push(element);
				}
			}
		}
		const colors = untinted.map((element) => getComputedStyle(element).color);
		for (const [index, element] of untinted.entries())
			element.style.setProperty("--text-reveal-color", colors[index]!);
	}

	/** Lets go of `parts`, all of them shown or their row gone. */
	#let(parts: readonly Part[]): void {
		if (parts.length === 0) return;
		for (const { start, root } of parts) {
			this.#parts.delete(start);
			this.#sight.unobserve(root);
			this.#unseen.delete(root);
			delete root.dataset.revealing;
			for (const element of root.querySelectorAll<HTMLElement>("[data-reveal-shown]"))
				delete element.dataset.revealShown;
			for (const element of this.#tinted) {
				if (!root.contains(element)) continue;
				element.style.removeProperty("--text-reveal-color");
				this.#tinted.delete(element);
			}
		}
		// An observer forgets only all: the others again.
		const changes = this.#changes!;
		changes.disconnect();
		for (const part of this.#parts.values())
			changes.observe(part.root, {
				subtree: true,
				childList: true,
				characterData: true,
				attributes: true,
				attributeFilter: ["data-state", "data-reveal"],
			});
	}

	/** Nothing of it is mounted: it stands still where it is. */
	#rest(): void {
		cancelAnimationFrame(this.#frame);
		this.#frame = 0;
		// None where nothing was ever mounted to write in.
		this.#changes?.disconnect();
		this.#ahead = [];
		this.#history = [];
		if (this.#pace === undefined) return;
		this.#pace = undefined;
		document.removeEventListener("visibilitychange", this.#returned);
		this.#reduced.removeEventListener("change", this.#motionChanged);
		this.#name(false);
	}

	#finish(): void {
		if (this.#done) return;
		this.#done = true;
		this.#let([...this.#parts.values()]);
		this.#rest();
		for (const listener of this.#listeners) listener();
	}
}

/** Chromium takes `currentColor` in a highlight for the highlight's own color: there an element's color is said to it. */
const tints = (): boolean => !CSS.supports("font", "-apple-system-body");

/** Reads `part`'s text nodes and marks, and hides the marks that don't show yet. */
function readPart(part: Part): void {
	part.stale = false;
	part.texts = [];
	part.offsets = [];
	part.marks = [];
	let length = 0;
	const walker = document.createTreeWalker(part.root, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT);
	for (let node = walker.nextNode(); node !== null; node = walker.nextNode()) {
		if (node instanceof Text) {
			if (node.length === 0) continue;
			part.texts.push(node);
			part.offsets.push(length);
			length += node.length;
		} else if (node instanceof HTMLElement) {
			const kind = node.dataset.reveal;
			if (kind !== "whole" && kind !== "with-next" && kind !== "hold") continue;
			const end = kind === "whole" ? length + (node.textContent?.length ?? 0) : length;
			part.marks.push({ element: node, kind, at: length, end });
		}
	}
	part.length = length;
}

/** Adds `range` to the page's highlight `name`. */
function addTo(name: string, range: Range): void {
	const highlight = CSS.highlights.get(name);
	if (highlight === undefined) CSS.highlights.set(name, new Highlight(range));
	else highlight.add(range);
}

/** Takes `range` out of the page's highlight `name`, and the highlight once it holds none. */
function removeFrom(name: string, range: Range): void {
	const highlight = CSS.highlights.get(name);
	if (highlight === undefined) return;
	highlight.delete(range);
	if (highlight.size === 0) CSS.highlights.delete(name);
}

/** The pace, of Elanor's tokens, in ms and letters a second; the spec's where one is missing. */
function paceOf(style: CSSStyleDeclaration): Pace {
	const number = (name: string, spec: number): number => {
		const text = style.getPropertyValue(name).trim();
		const value = Number.parseFloat(text) * (/\ds$/.test(text) ? 1000 : 1);
		return Number.isFinite(value) ? value : spec;
	};
	return {
		least: number("--semantic-number-transcript-reveal-pace", 300) || 300,
		catchUp: number("--semantic-duration-transcript-reveal-catch-up", 600),
		fade: number("--semantic-transition-fade-content-duration", 300),
	};
}

/** Whether `reveal`'s letters still wait; `false` without one. */
export function useRevealing(reveal: AnswerReveal | undefined): boolean {
	return useSyncExternalStore(reveal?.subscribe ?? NOT_FOLLOWED, () => reveal?.revealing() ?? false);
}

const NOT_FOLLOWED = () => () => {};

/** Writes in the part at `start` in `root` as `reveal` says. */
export function useReveal(reveal: AnswerReveal | undefined, start: number, root: RefObject<HTMLElement | null>): void {
	useLayoutEffect(() => reveal?.mount(start, root.current!), [reveal, start, root]);
}
