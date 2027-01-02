// Few rows in the page and no edge to run into. The list stands on its end (`column-reverse`), so nothing that happens
// above the reader moves them; rows that aren't drawn leave their room free, as high as they were or as rows are on average.
// While anything moves the whole stays as high as it is: what an estimate was wrong by goes into the free room at the
// top, what grows or shrinks below the reader into the one at the bottom, which may be less than nothing (the rows then hang past the
// end, and WebKit scrolls on into them). So no position is written but at rest.
//
// The next rows stand ready outside the page, drawn with their colours: there they cost no style, no layout, no layer.

import { colorNow } from "../../plugins/transcript/code-ahead.ts";
import type { ListPlug } from "../plug.ts";
import { LOOK, type Mount, mountedList, withoutReact } from "../without-react.tsx";
import styles from "./stand.module.css";

/** How far past the view rows are in the page, in views, and who moves it. */
export type Reach = {
	/** At rest, on both sides. */
	readonly rest: number;
	/** In motion, the way the reader goes: at least as far as they get in `lead` ms, at most `ahead`; and behind them. */
	readonly lead: number;
	readonly ahead: number;
	readonly behind: number;
	/** The page takes the wheel and moves the list itself, so that no frame shows what isn't painted yet; a finger scrolls as ever. */
	readonly held: boolean;
	/**
	 * Each row in the page is a layer of its own. WebKit paints a layer up to a certain height whole as it comes in, also far
	 * outside the view, and only a strip ahead of everything else: so what a throw gets to is painted before.
	 */
	readonly layers: boolean;
};

/** Up to this height WebKit paints a layer whole (2,048 layout px on a Mac, 1,280 on an iPhone), with room for what hangs over. */
const WHOLE = matchMedia("(any-pointer: coarse)").matches ? 1200 : 1900;

/** Rows kept ready outside the page on each side of the drawn ones, and the most drawn there in a frame, in milliseconds. */
const READY = 50;
const READY_MS = 5;
/** The chat's older pages are asked for with this many rows left above, and until they are here the room for them is this high. */
const STOCK = 200;
const UNKNOWN = 200_000;
/** Nothing scrolled for this long, no finger down: at rest. */
const QUIET_MS = 160;
/** A row may still fold itself for this long after it came in. */
const FOLDS_MS = 500;
/** As far from the end still counts as at it. */
const AT_END = 4;
const WEBKIT = CSS.supports("font", "-apple-system-body");

/** `frame` is as high as the list says, whatever the row in it (`element`) does: the two change together, with the free room. */
type Row = { readonly key: string; readonly frame: HTMLElement; readonly element: HTMLElement; readonly undo: () => void };

/** The list with that reach. */
export const stand = (reach: Reach): Mount => (host, chat) => {
	const scroller = host.appendChild(document.createElement("div"));
	scroller.dataset.transcriptScroller = "";
	scroller.dataset.codeKept = "";
	scroller.tabIndex = 0;
	scroller.style.cssText =
		"flex: 1; min-height: 0; overflow-y: auto; overflow-anchor: none; position: relative; display: flex; flex-direction: column-reverse; outline: none";
	const around = scroller.appendChild(document.createElement("div"));
	around.className = LOOK.host;
	around.style.flex = "none";
	const above = around.appendChild(document.createElement("div"));
	const box = around.appendChild(document.createElement("div"));
	box.className = LOOK.column;
	/** Where rows are measured: as wide as in their place, no part of any height. */
	const aside = around.appendChild(document.createElement("div"));
	aside.className = LOOK.column;
	aside.style.cssText = "position: absolute; inset-inline: 0; top: 0; height: 0; overflow: clip; visibility: hidden; contain: layout paint";

	const button = host.appendChild(document.createElement("span"));
	button.dataset.transcriptToEnd = "";
	button.className = styles.toEnd!;
	const press = button.appendChild(document.createElement("button"));
	press.type = "button";
	press.textContent = "To the end";
	press.addEventListener("click", () => toEnd());

	let keys = chat.keys();
	let at = new Map(keys.map((key, n) => [key, n]));
	/** Every row's height as last seen, and what one is taken for until then. */
	const heights = new Map<string, number>();
	let mean = 160;
	/** Rows drawn, in the page (`from` up to `to`) or ready outside it. */
	const held = new Map<string, Row>();
	/** When a row came in from above, last. */
	const fresh = new Map<string, number>();
	let from = keys.length;
	let to = keys.length;
	/** The free room above the drawn rows and below them (below 0: they hang past the end). */
	let top = 0;
	let below = 0;
	let follows = true;
	let view = scroller.clientHeight;
	/** The reader's way, up above 0, in px a millisecond. */
	let speed = 0;
	let seen = { position: 0, at: 0 };
	let pressed = false;
	let quiet = 0 as ReturnType<typeof setTimeout> | 0;
	let moving = false;
	let frame = 0;
	let preparing = 0;
	let gone = false;

	/** How far the view's lower edge is above the end of the whole. */
	const position = () => -scroller.scrollTop;
	const heightOf = (n: number) => heights.get(keys[n]!) ?? (n === 0 ? 0 : mean);
	const sum = (a: number, b: number) => {
		let all = 0;
		for (let n = a; n < b; n++) all += heightOf(n);
		return all;
	};
	const room = () => {
		above.style.height = `${Math.max(0, top)}px`;
		box.style.marginBlockEnd = `${below}px`;
	};

	/** A row's layer, or, where it is too tall for one, its code's: every 32 lines are an element (`code-ahead.ts`). */
	function layer({ frame, element }: Row, height: number): void {
		if (!reach.layers) return;
		const whole = height <= WHOLE;
		frame.style.willChange = whole ? "transform" : "";
		for (const piece of element.querySelectorAll<HTMLElement>("[data-code-piece]")) {
			// A block: an inline element gets no layer. Its lines' last break ends it, so it is as high as before.
			piece.style.display = whole ? "" : "block";
			piece.style.willChange = whole ? "" : "transform";
		}
	}

	function row(n: number): Row {
		const key = keys[n]!;
		let one = held.get(key);
		if (one === undefined) {
			const frame = document.createElement("div");
			frame.className = styles.frame!;
			const element = frame.appendChild(document.createElement("div"));
			one = { key, frame, element, undo: chat.render(key, element) };
			held.set(key, one);
		}
		return one;
	}

	function drop(key: string): void {
		const one = held.get(key);
		if (one === undefined) return;
		sizes.unobserve(one.element);
		one.frame.remove();
		one.undo();
		held.delete(key);
	}

	/** The rows a selection or the focus is in stay. */
	function needed(element: Element): boolean {
		if (element.contains(document.activeElement)) return true;
		const selection = document.getSelection();
		return selection !== null && !selection.isCollapsed && selection.containsNode(element, true);
	}

	/** Takes the drawn rows to `a` up to `b`, the ones that stay where they are on the screen. */
	function draw(a: number, b: number): void {
		if (a === from && b === to) return;
		const apart = a >= to || b <= from;
		if (apart) {
			// Passed over faster than rows came: where the new ones are goes by the heights of all between.
			below = b <= from ? below + sum(b, to) : below - sum(to, b);
			const whole = top + sum(from, to);
			for (let n = from; n < to; n++) put(n);
			top = b <= from ? whole - sum(b, to) : whole + sum(to, b);
			from = b;
			to = b;
		}
		for (; from < a; from++) {
			top += heightOf(from);
			put(from);
		}
		for (; to > b; to--) {
			below += heightOf(to - 1);
			put(to - 1);
		}
		const added: number[] = [];
		const head = from;
		const tail = to;
		chat.batch(() => {
			for (let n = a; n < head; n++) added.push(n);
			for (let n = tail; n < b; n++) added.push(n);
			for (const n of added) row(n);
		});
		// Heights first, off to the side: a layout with the rows in and their room not yet taken back would be one of another
		// height, and WebKit then puts the scroll back to where this thread last saw it.
		const unknown = added.filter((n) => !heights.has(keys[n]!));
		if (unknown.length > 0) {
			aside.append(...unknown.map((n) => held.get(keys[n]!)!.frame));
			for (const n of unknown) heights.set(keys[n]!, held.get(keys[n]!)!.element.getBoundingClientRect().height);
		}
		const first = box.firstChild;
		for (const n of added) {
			const key = keys[n]!;
			const { element, frame } = held.get(key)!;
			const height = heights.get(key)!;
			colorNow(element);
			frame.style.height = `${height}px`;
			layer(held.get(key)!, height);
			if (n < head) {
				box.insertBefore(frame, first);
				fresh.set(key, performance.now());
				top -= height;
			} else {
				box.append(frame);
				fresh.delete(key);
				below -= height;
			}
			sizes.observe(element);
		}
		from = a;
		to = b;
		room();
	}

	/** Row `n` out of the page; it stands ready outside it. */
	function put(n: number): void {
		const one = held.get(keys[n]!);
		if (one === undefined) return;
		sizes.unobserve(one.element);
		one.frame.remove();
	}

	/** Draws what the reader sees and is about to see. */
	function update(): void {
		frame = 0;
		if (gone || keys.length === 0) return;
		view = scroller.clientHeight;
		if (view === 0) return;
		const here = position();
		const fast = Math.min(reach.ahead * view, Math.abs(speed) * reach.lead);
		const up = (moving ? (speed > 0 ? Math.max(reach.rest, fast / view) : reach.behind) : reach.rest) * view;
		const down = (moving ? (speed < 0 ? Math.max(reach.rest, fast / view) : reach.behind) : reach.rest) * view;
		// From the drawn rows outward: `high` and `low` are the edges of what has to be covered, from the end of the whole.
		const high = here + view + up;
		const low = here - down;
		let b = to;
		let edge = below;
		while (b < keys.length && edge > low) edge -= heightOf(b++);
		while (b > 1 && edge + heightOf(b - 1) < low) edge += heightOf(--b);
		let a = b;
		let covered = edge;
		while (a > 0 && (covered < high || a === b)) covered += heightOf(--a);
		if (follows) b = keys.length;
		// Let go of with room to spare, so that no row comes and goes at each turn.
		if (a > from && a < to && sum(from, a) < view) a = from;
		if (b < to && b > from && sum(b, to) < view) b = to;
		if (a > from || b < to)
			for (let n = from; n < to; n++)
				if ((n < a || n >= b) && needed(held.get(keys[n]!)!.element)) {
					a = Math.min(a, n);
					b = Math.max(b, n + 1);
				}
		draw(a, b);
		ends();
		button.toggleAttribute("data-shown", !follows && (to < keys.length || here - below > view / 2));
		if (from < STOCK && chat.more()) chat.loadEarlier();
		prepare();
	}

	/** At the chat's two ends the free room is none: the first row is the first, the last one the last. */
	function ends(): void {
		// In motion only once the reader comes up into it: until then the whole stays as high as it is.
		if (from === 0 && !chat.more() && top !== 0 && (!moving || position() + view > below + sum(from, to))) {
			top = 0;
			room();
		}
		if (to !== keys.length) return;
		const here = position();
		// Room left below the last row goes as the reader comes down into it.
		if (below > 0 && here < below) {
			below = Math.max(0, here);
			room();
		}
		if (here <= below + AT_END && (speed < 0 || !moving)) follows = true;
	}

	/** Rows ready outside the page, the way the reader goes first; the far ones go. */
	function prepare(): void {
		if (preparing !== 0) return;
		preparing = requestAnimationFrame(() => {
			preparing = 0;
			if (gone) return;
			const began = performance.now();
			let more = false;
			const ups = speed >= 0;
			next: for (let n = 1; n <= READY; n++)
				for (const each of ups ? [from - n, to - 1 + n] : [to - 1 + n, from - n]) {
					if (each < 0 || each >= keys.length || held.has(keys[each]!)) continue;
					if (performance.now() - began > READY_MS) {
						more = true;
						break next;
					}
					row(each);
				}
			if (!moving && held.size > to - from + 3 * READY)
				chat.batch(() => {
					for (const key of [...held.keys()]) {
						const n = at.get(key);
						if (n === undefined || n < from - 1.5 * READY || n > to + 1.5 * READY) drop(key);
					}
				});
			if (more) prepare();
		});
	}

	/** The first row with a part of it in the view: what is below its upper edge changes downward, the rest upward. */
	function reading(): number {
		const line = position() + view;
		let edge = below;
		for (let n = to - 1; n >= from; n--) {
			edge += heightOf(n);
			if (edge >= line) return n;
		}
		return from;
	}

	const sizes = new ResizeObserver((entries) => {
		const stands = reading();
		let changed = false;
		for (const { target } of entries) {
			const key = (target as HTMLElement).dataset.rowKey!;
			const n = at.get(key);
			if (n === undefined || n < from || n >= to) continue;
			const height = target.getBoundingClientRect().height;
			const grown = height - heightOf(n);
			if (grown === 0) continue;
			heights.set(key, height);
			held.get(key)!.frame.style.height = `${height}px`;
			layer(held.get(key)!, height);
			changed = true;
			// One that just came in from above and folds itself in view does so at its upper edge, as they come up to it.
			const comes = speed > 0 && performance.now() - (fresh.get(key) ?? -Infinity) < FOLDS_MS;
			if (!follows && n >= stands && !comes) below -= grown;
			else top -= grown;
		}
		if (!changed) return;
		room();
		schedule();
	});

	/** The rows changed: older ones came in above, new ones at the end, or a key went. */
	function take(): void {
		const before = keys;
		const first = before[from];
		const last = before[to - 1];
		const atTail = to === before.length;
		keys = chat.keys();
		at = new Map(keys.map((key, n) => [key, n]));
		chat.batch(() => {
			for (const key of [...held.keys()]) if (!at.has(key)) gather(key);
		});
		const a = first === undefined ? undefined : at.get(first);
		const b = last === undefined ? undefined : at.get(last);
		const whole =
			a !== undefined && b !== undefined && b - a === to - from - 1 && before.slice(from, to).every((key, n) => keys[a + n] === key);
		if (whole) {
			// What came in above takes of the room kept for it, as far as that goes.
			from = a!;
			to = b! + 1;
			if (!moving) settle();
		} else {
			const line = anchor(before);
			for (const { element, frame } of held.values()) {
				sizes.unobserve(element);
				frame.remove();
			}
			const n = line === undefined ? keys.length : at.get(line.key)!;
			from = n;
			to = n;
			if (line !== undefined) below = line.lower;
			top = spare() + sum(0, n);
			if (line !== undefined) draw(n, n + 1);
		}
		if (atTail && follows && to !== keys.length) draw(from, keys.length);
		update();
	}

	/** A row no longer there: its room too. */
	function gather(key: string): void {
		drop(key);
	}

	/** The row of `before` in view that is still there, and how far its lower edge is above the end of the whole. */
	function anchor(before: readonly string[]): { readonly key: string; readonly lower: number } | undefined {
		if (follows) return undefined;
		let edge = below;
		let best: { readonly key: string; readonly lower: number } | undefined;
		for (let n = to - 1; n >= from; n--) {
			const key = before[n]!;
			if (at.has(key)) best = { key, lower: edge };
			edge += heights.get(key) ?? mean;
			if (best !== undefined && edge >= position() + view) break;
		}
		return best;
	}

	const spare = () => (chat.more() ? UNKNOWN : 0);

	/** At rest: the room above as high as is known by now, and the reader brought back into what every browser scrolls. */
	function settle(): void {
		let all = 0;
		let count = 0;
		for (const [key, height] of heights) if (key !== keys[0]) (all += height), count++;
		if (count > 10) mean = all / count;
		top = spare() + sum(0, from);
		const should = sum(to, keys.length);
		// WebKit scrolls past the end into what hangs there; it is put right only where nobody is reading on.
		// By whole px: Chromium rounds what is written. At the end it is exact, the position is 0 there.
		const off = follows ? should - below : Math.round(should - below);
		if (off !== 0 && (!WEBKIT || follows)) {
			const here = position();
			below += off;
			room();
			scroller.scrollTop = follows ? 0 : -(here + off);
			seen = { position: position(), at: performance.now() };
		} else room();
	}

	/** No scroll for a while: at rest if two more frames bring none either (a slow frame holds its scroll events back). */
	function calm(frames: number): void {
		const was = seen.at;
		requestAnimationFrame(() => {
			if (gone || seen.at !== was || position() !== seen.position) return;
			if (frames > 1) calm(frames - 1);
			else rest();
		});
	}

	function rest(): void {
		quiet = 0;
		if (pressed) return;
		moving = false;
		speed = 0;
		settle();
		update();
	}

	function stir(): void {
		clearTimeout(quiet);
		quiet = setTimeout(() => calm(2), QUIET_MS);
	}

	function schedule(): void {
		if (frame === 0) frame = requestAnimationFrame(update);
	}

	function toEnd(): void {
		follows = true;
		moving = false;
		speed = 0;
		const n = keys.length;
		// Rows a selection or the focus is in stay, and all from there to the end with them.
		let first = Math.max(0, n - 12);
		for (let each = from; each < Math.min(first, to); each++) if (needed(held.get(keys[each]!)!.element)) first = each;
		draw(first, n);
		settle();
		// Also where every height was known, and nothing had to be put right.
		if (position() !== 0) scroller.scrollTop = 0;
		seen = { position: position(), at: performance.now() };
		update();
	}

	const onScroll = () => {
		const now = performance.now();
		const here = position();
		const went = here - seen.position;
		if (went === 0) return;
		// Jumped to the bottom (the End key, the scroll bar), past rows not seen yet: where that is was an estimate, the end isn't.
		if (here <= AT_END && went < -2 * view && below - sum(to, keys.length) !== here) return toEnd();
		moving = true;
		const pace = went / Math.max(8, now - seen.at);
		// A gap since the last one: this is the first of a new move.
		speed = now - seen.at > QUIET_MS ? pace / 4 : Math.sign(pace) === Math.sign(speed) ? 0.5 * speed + 0.5 * pace : pace;
		seen = { position: here, at: now };
		if (went > 0 && here > below + AT_END) follows = false;
		stir();
		// The frame being made: the rows are in it.
		update();
	};
	const touch = () => {
		pressed = true;
	};
	const lift = (event: TouchEvent) => {
		pressed = event.touches.length > 0;
		stir();
	};
	let asked = 0;
	let turning = 0;
	/** The wheel's way since the last frame, in one step before this one is painted. */
	const turn = () => {
		turning = 0;
		const by = asked;
		asked = 0;
		if (gone || by === 0) return;
		scroller.scrollTop += by;
		onScroll();
	};
	const onWheel = (event: WheelEvent) => {
		// Zooming, a row that took it, and what scrolls sideways or in a box of its own stay the browser's.
		if (event.defaultPrevented || event.ctrlKey || Math.abs(event.deltaX) > Math.abs(event.deltaY)) return;
		for (let each = event.target as Element | null; each !== null && each !== scroller; each = each.parentElement)
			if (each.scrollHeight > each.clientHeight + 1 && /auto|scroll/.test(getComputedStyle(each).overflowY)) return;
		event.preventDefault();
		asked += event.deltaMode === 1 ? event.deltaY * 20 : event.deltaMode === 2 ? event.deltaY * view : event.deltaY;
		if (turning === 0) turning = requestAnimationFrame(turn);
	};
	if (reach.held) scroller.addEventListener("wheel", onWheel, { passive: false });
	scroller.addEventListener("scroll", onScroll, { passive: true });
	scroller.addEventListener("touchstart", touch, { passive: true });
	scroller.addEventListener("touchend", lift, { passive: true });
	scroller.addEventListener("touchcancel", lift, { passive: true });
	const frameSize = new ResizeObserver(() => schedule());
	frameSize.observe(scroller);
	const stop = chat.on((change) => {
		if (change.kind === "rows") take();
	});

	top = spare() + sum(0, keys.length);
	room();
	update();
	settle();
	return {
		toEnd,
		place: () => {
			const n = reading();
			return follows ? undefined : { key: keys[n], lower: below + sum(n + 1, to) - position() };
		},
		restore: (place) => {
			const { key, lower } = (place ?? {}) as { key?: string; lower?: number };
			const n = key === undefined ? undefined : at.get(key);
			if (n === undefined || lower === undefined) return;
			follows = false;
			draw(n, n + 1);
			scroller.scrollTop = -(below - lower);
			update();
		},
		following: () => follows,
		destroy: () => {
			gone = true;
			stop();
			sizes.disconnect();
			frameSize.disconnect();
			cancelAnimationFrame(frame);
			cancelAnimationFrame(preparing);
			cancelAnimationFrame(turning);
			clearTimeout(quiet);
			chat.batch(() => {
				for (const { undo } of held.values()) undo();
			});
			host.replaceChildren();
		},
	};
};

export default {
	about: "Stands on its end, few rows, free room for the rest, the next ones ready outside the page; writes no position in motion",
	List: withoutReact(stand({ rest: 4, lead: 400, ahead: 10, behind: 1, held: false, layers: false })),
	following: () => mountedList()?.following?.() ?? false,
} satisfies ListPlug;
