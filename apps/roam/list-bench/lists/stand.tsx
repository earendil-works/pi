// Few rows in the page and no edge to run into. The list stands on its end (`column-reverse`), so nothing that happens
// above the reader moves them; rows that aren't drawn leave their room free, as high as they were or as rows are on average.
// While anything moves the whole stays as high as it is: what an estimate was wrong by goes into the free room at the
// top, what grows or shrinks below the reader into the one at the bottom, which may be less than nothing (the rows then hang past the
// end, and WebKit scrolls on into them). So no position is written but at rest.
//
// The next rows stand ready outside the page, drawn with their colours: there they cost no style, no layout, no layer.

import { colorNow } from "../../plugins/transcript/code-ahead.ts";
import { watchRowEffects } from "../../plugins/transcript/row-effects.ts";
import type { ListPlug } from "../plug.ts";
import { LOOK, type Mount, mountedList, withoutReact } from "../without-react.tsx";
import styles from "./stand.module.css";

/** How far past the view rows are in the page, in views, and who moves it. */
export type Reach = {
	/** At rest, on both sides. */
	readonly rest: number;
	/** In the page around where the reader rests, hung in a group a frame: a throw's rows are laid out before it. */
	readonly stock: number;
	/** In motion, the way the reader goes: at least as far as they get in `lead` ms, at most `ahead`; and behind them. */
	readonly lead: number;
	readonly ahead: number;
	readonly behind: number;
	/** The page takes the wheel and moves the list itself, so that no frame shows what isn't painted yet; a finger scrolls as ever. */
	readonly held: boolean;
	/**
	 * Each group of rows is a layer, so the scroller itself paints nothing. WebKit (Safari 27) then readies layers twice the way
	 * of the last frame ahead, each whole up to a certain height; as soon as the scroller paints anything of its own, it has tiles,
	 * and those come 256 px ahead at any speed and stay in memory for seconds after.
	 */
	readonly layers: boolean;
	/**
	 * How high rows are put together, at most `WHOLE`: where the browser scrolls, much is painted ahead by one touch; where the page does,
	 * a group is drawn in one frame, and a high one makes that frame late.
	 */
	readonly group: number;
};

/** Up to this height WebKit paints a layer whole (2,048 layout px on a Mac, 1,280 on an iPhone), with room for what hangs over. */
const WHOLE = matchMedia("(any-pointer: coarse)").matches ? 1200 : 1900;

/**
 * The same in CSS px as the page is zoomed now: WebKit counts zoomed ones. By the window's width, which a sidebar of Safari's
 * makes too large a zoom of: lower groups than need be, never too high ones.
 */
function whole(): number {
	const zoom = outerWidth > innerWidth && innerWidth > 0 ? outerWidth / innerWidth : 1;
	return Math.floor(WHOLE / Math.min(4, zoom < 1.05 ? 1 : zoom));
}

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
/** Wheel events no further apart are one move. */
const GESTURE_MS = 200;
/** Coming down to an end counts for this long after the answer grew past it, or since the reader's last move if that is longer. */
const LANDS_MS = 500;
/** As far from the end still counts as at it. */
const AT_END = 4;
const WEBKIT = CSS.supports("font", "-apple-system-body");

/** `frame` is as high as the list says, whatever the row in it (`element`) does: the two change together, with the free room. */
/**
 * Rows in a row, together as high as WebKit paints a layer whole, or one that is higher or still grows. It comes and goes as one:
 * touched by what the scroller is about to show, all of it is painted.
 */
type Group = { readonly element: HTMLElement; readonly keys: string[]; height: number };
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
	const free = around.appendChild(document.createElement("div"));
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
	/** The reader's last wheel step, key or finger: the browser may still be on its way to what was the end then. */
	let hand = -Infinity;
	/** Where the end was before it moved down lately, as `below` was then. */
	const ends: { readonly below: number; readonly at: number }[] = [];
	let follows = true;
	let view = scroller.clientHeight;
	/** The reader's way, up above 0, in px a millisecond. */
	let speed = 0;
	/** The width and the group's height everything is measured for. */
	let width = scroller.clientWidth;
	let limit = Math.min(reach.group, whole());
	let seen = { position: 0, at: 0 };
	let pressed = false;
	let quiet = 0 as ReturnType<typeof setTimeout> | 0;
	let moving = false;
	let frame = 0;
	let preparing = 0;
	let gone = false;

	/**
	 * Whether the whole may change its height now: nothing moves and no hand is on it. A wheel step, a key or a finger comes before
	 * the first scroll event: older rows taken in between made the whole higher, and WebKit, which counts a glide from the top, began
	 * that much further up (10,900 px once).
	 */
	const resting = () => !moving && !pressed && performance.now() - hand > QUIET_MS;
	/** How far the view's lower edge is above the end of the whole. */
	const position = () => -scroller.scrollTop;
	const heightOf = (n: number) => heights.get(keys[n]!) ?? (n === 0 ? 0 : mean);
	const sum = (a: number, b: number) => {
		let all = 0;
		for (let n = a; n < b; n++) all += heightOf(n);
		return all;
	};
	const room = () => {
		free.style.height = `${Math.max(0, top)}px`;
		box.style.marginBlockEnd = `${below}px`;
	};

	/** The groups made, in the page or ready outside it, by each of their rows. */
	const groups = new Map<string, Group>();

	/** Rows whose text is still written stay alone: what they paint anew is no other's. The chat's upper edge too, as older rows come in below it. */
	const alone = (n: number) => n === 0 || (n >= keys.length - 2 && chat.growing());

	/** The group that begins (`way` 1) or ends (`way` -1) with row `n`. */
	function group(n: number, way: 1 | -1): Group {
		const made = groups.get(keys[n]!);
		if (made !== undefined) {
			const start = way === 1 ? n : n - made.keys.length + 1;
			if (made.keys.every((key, i) => keys[start + i] === key)) return made;
			disband(made);
		}
		const members: string[] = [];
		let height = 0;
		for (let m = n; m >= 0 && m < keys.length && !groups.has(keys[m]!); m += way) {
			if (members.length > 0 && alone(m)) break;
			if (!heights.has(keys[m]!)) measure(m, way, limit - height);
			const more = heights.get(keys[m]!)!;
			if (members.length > 0 && height + more > limit) break;
			members.push(keys[m]!);
			height += more;
			row(m);
			if (alone(m)) break;
		}
		if (way === -1) members.reverse();
		const element = document.createElement("div");
		element.className = styles.frame!;
		if (reach.layers) element.style.willChange = "transform";
		const one: Group = { element, keys: members, height };
		for (const key of members) {
			const { element: content, frame } = held.get(key)!;
			frame.style.height = `${heights.get(key)!}px`;
			colorNow(content);
			element.append(frame);
			groups.set(key, one);
		}
		sized(one);
		return one;
	}

	/** Takes `one` apart; its rows stay ready. */
	function disband(one: Group): void {
		one.element.remove();
		for (const key of one.keys) {
			groups.delete(key);
			const row = held.get(key);
			if (row === undefined) continue;
			sizes.unobserve(row.element);
			row.frame.remove();
		}
	}

	/** `one` as high as its rows; where that is too high to be painted whole, what is in it gets the layers (`stand.module.css`). */
	function sized(one: Group): void {
		one.element.style.height = `${one.height}px`;
		if (!reach.layers) return;
		one.element.toggleAttribute("data-tall", one.height > whole());
	}

	/**
	 * The heights of row `n` and the ones after it that fill `pixels`, as far as they aren't known. Off to the side: a layout with
	 * the rows in their place and their room not yet taken back would be one of another height, and WebKit then puts the
	 * scroll back to where this thread last saw it.
	 */
	function measure(n: number, way: 1 | -1, pixels: number): void {
		const unknown: number[] = [];
		for (let m = n, sum = 0; m >= 0 && m < keys.length && (unknown.length === 0 || sum < pixels) && !groups.has(keys[m]!); m += way) {
			if (!heights.has(keys[m]!)) unknown.push(m);
			sum += heightOf(m);
		}
		chat.batch(() => {
			for (const m of unknown) row(m);
		});
		aside.append(...unknown.map((m) => row(m).frame));
		for (const m of unknown) heights.set(keys[m]!, row(m).element.getBoundingClientRect().height);
		aside.replaceChildren();
	}

	/** At rest: small groups side by side, as rows written one by one leave them, become one. */
	function join(): void {
		const selection = document.getSelection();
		if (selection !== null && !selection.isCollapsed) return;
		for (let n = from; n < to - 3; ) {
			const one = groups.get(keys[n]!)!;
			const end = n + one.keys.length;
			const next = end < to - 3 ? groups.get(keys[end]!) : undefined;
			if (next === undefined) return;
			if (n === 0 || end + next.keys.length > to - 3 || one.height + next.height > limit) {
				n = end;
				continue;
			}
			for (const key of next.keys) {
				one.element.append(held.get(key)!.frame);
				one.keys.push(key);
				groups.set(key, one);
			}
			one.height += next.height;
			next.element.remove();
			sized(one);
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
		const its = groups.get(key);
		if (its !== undefined) disband(its);
		one.undo();
		held.delete(key);
	}

	/** The rows a selection or the focus is in stay. */
	function needed(element: Element): boolean {
		if (element.contains(document.activeElement)) return true;
		const selection = document.getSelection();
		return selection !== null && !selection.isCollapsed && selection.containsNode(element, true);
	}

	/**
	 * Takes the drawn rows to `a` up to `b` at least, by whole groups; the ones that stay are where they were on the screen.
	 * What comes is made and measured before anything goes: measuring lays the page out, and with rows gone and their
	 * room not yet there it would be lower for that moment, where a browser cuts the position off.
	 */
	function draw(a: number, b: number): void {
		if (a === from && b === to) return;
		const apart = a >= to || b <= from;
		// Passed over faster than rows came, all anew: up from `b`, which is where one of its groups ends.
		const its = apart ? groups.get(keys[b - 1]!) : undefined;
		const end = its === undefined ? b : Math.max(b, (at.get(its.keys.at(-1)!) ?? b - 1) + 1);
		const above: Group[] = [];
		for (let n = apart ? end : from; n > a; n -= above.at(-1)!.keys.length) above.push(group(n - 1, -1));
		const under: Group[] = [];
		if (!apart) for (let n = to; n < b; n += under.at(-1)!.keys.length) under.push(group(n, 1));
		if (apart) {
			// Where the new ones are goes by the heights of all between.
			const whole = top + sum(from, to) + below;
			below = end <= from ? below + sum(end, to) : below - sum(to, end);
			while (from < to) from = out(from);
			top = whole - below;
			from = end;
			to = end;
		} else {
			while (from < a) {
				const one = groups.get(keys[from]!)!;
				if (from + one.keys.length > a) break;
				top += one.height;
				from = out(from);
			}
			while (to > b) {
				const one = groups.get(keys[to - 1]!)!;
				if (to - one.keys.length < b) break;
				below += one.height;
				to -= one.keys.length;
				out(to);
			}
		}
		const now = performance.now();
		for (const one of above) {
			box.prepend(one.element);
			for (const key of one.keys) fresh.set(key, now);
			top -= one.height;
			from -= one.keys.length;
			watch(one);
		}
		for (const one of under) {
			box.append(one.element);
			for (const key of one.keys) fresh.delete(key);
			below -= one.height;
			to += one.keys.length;
			watch(one);
		}
		room();
	}

	function watch(one: Group): void {
		for (const key of one.keys) sizes.observe(held.get(key)!.element);
	}

	/** The group that begins with row `n` out of the page, where it stands ready; the row after it. */
	function out(n: number): number {
		const one = groups.get(keys[n]!)!;
		one.element.remove();
		for (const key of one.keys) sizes.unobserve(held.get(key)!.element);
		return n + one.keys.length;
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
		let [a, b] = range(here, up, down);
		// What was laid out once stays for the whole move, and for a while around where the reader rests: hung in again, the
		// browser styles and lays all of it out anew, which is nearly all a throw costs. Off screen it is neither painted nor held in memory.
		const keep = (moving ? 3 * reach.stock : reach.stock + 2) * view;
		const [first, last] = range(here, keep, keep);
		if (from <= a && from < to && a <= to) a = Math.max(from, first);
		if (to >= b && from < to && b >= from) b = Math.min(to, last);
		if (follows) b = keys.length;
		if (a > from || b < to)
			for (let n = from; n < to; n++)
				if ((n < a || n >= b) && needed(held.get(keys[n]!)!.element)) {
					a = Math.min(a, n);
					b = Math.max(b, n + 1);
				}
		draw(a, b);
		edges();
		button.toggleAttribute("data-shown", !follows && (to < keys.length || here - below > view / 2));
		if (from < STOCK && chat.more()) chat.loadEarlier();
		prepare();
	}

	/** The rows that cover the view and `up` and `down` px around it, counted from the drawn ones outward; the reader is at `here`. */
	function range(here: number, up: number, down: number): [from: number, to: number] {
		const high = here + view + up;
		const low = here - down;
		let b = to;
		let edge = below;
		while (b < keys.length && edge > low) edge -= heightOf(b++);
		while (b > 1 && edge + heightOf(b - 1) < low) edge += heightOf(--b);
		let a = b;
		let covered = edge;
		while (a > 0 && (covered < high || a === b)) covered += heightOf(--a);
		return [a, b];
	}

	/** At the chat's two ends the free room is none: the first row is the first, the last one the last. */
	function edges(): void {
		// In motion only once the reader comes up into it: until then the whole stays as high as it is.
		if (from === 0 && !chat.more() && top !== 0 && (resting() || position() + view > below + sum(from, to))) {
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
		// Or down to where the end was a moment ago: the browser stopped them there, and the answer has grown on since.
		const now = performance.now();
		while (ends.length > 0 && ends[0]!.at < Math.min(now - LANDS_MS, hand)) ends.shift();
		// Elsewhere than in WebKit nobody gets past the browser's own end, 0, and what hangs below it came since they set out.
		const end = speed < 0 ? Math.max(below, WEBKIT ? below : 0, ...ends.map((each) => each.below)) : below;
		if (here <= end + AT_END && (speed < 0 || !moving)) follows = true;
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
			if (more || (!moving && stocked())) prepare();
		});
	}

	/** At rest: one more group into the page, until the stock on both sides is there; whether it did. */
	function stocked(): boolean {
		const [first, last] = range(position(), reach.stock * view, reach.stock * view);
		const above = from > first && from > 1;
		const under = to < last;
		if (!above && !under) return false;
		// The side with less of it first.
		if (above && (!under || to - reading() > reading() - from)) draw(from - 1, to);
		else draw(from, to + 1);
		return true;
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
			const its = groups.get(key)!;
			its.height += grown;
			sized(its);
			changed = true;
			// One that just came in from above and folds itself in view does so at its upper edge, as they come up to it.
			const comes = speed > 0 && performance.now() - (fresh.get(key) ?? -Infinity) < FOLDS_MS;
			if (!follows && n >= stands && !comes) {
				if (grown > 0) ends.push({ below, at: performance.now() });
				below -= grown;
			}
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
			if (resting()) {
				settle();
				join();
			} else stir();
		} else {
			const line = anchor(before);
			for (const one of new Set(groups.values())) disband(one);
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

	/** Every height is another one (the window narrower, the page zoomed): measured anew, the first row in view where its top was. */
	function reflow(): void {
		const n = from < to ? reading() : undefined;
		const upper = n === undefined ? 0 : below + sum(n, to);
		for (const one of new Set(groups.values())) disband(one);
		heights.clear();
		if (follows || n === undefined) {
			from = keys.length;
			to = keys.length;
			below = 0;
		} else {
			measure(n, -1, 1);
			from = n + 1;
			to = n + 1;
			below = upper - heights.get(keys[n]!)!;
			draw(n, n + 1);
		}
		top = spare() + sum(0, from);
		room();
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
		const was = Math.max(seen.at, hand);
		requestAnimationFrame(() => {
			if (gone || Math.max(seen.at, hand) !== was || position() !== seen.position) return;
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
		join();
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
	/** Moves the list by `by`, no further up than the first loaded row: above it is only the room kept for older ones. */
	const step = (by: number) => {
		const highest = () => (from === 0 ? Math.max(0, below + sum(0, to) - view) : Infinity);
		const here = position();
		const there = by < 0 ? Math.max(here, Math.min(highest(), here - by)) : here - by;
		if (there !== here) scroller.scrollTop = -there;
		onScroll();
		// Where the first row is was an estimate until it was drawn just now.
		if (by < 0 && position() > Math.max(here, highest())) {
			scroller.scrollTop = -Math.max(here, highest());
			onScroll();
		}
	};
	/** The wheel's way since the last frame, in one step before this one is painted. */
	const turn = () => {
		turning = 0;
		const by = asked;
		asked = 0;
		if (gone || by === 0) return;
		step(by);
	};
	// FOR THE TEST OF THE FIRST MOVEMENT ONLY (`&first=`; what wins stays, the rest goes): `frame` moves the list in the next
	// frame's callback; `now` as the event is heard, with its rows; `lean` as `now`, and nothing is read before the
	// browser has its answer; `awake` as `lean`, and frames are asked for as long as the pointer is over the list, so the
	// browser needn't start them again.
	const first = new URLSearchParams(location.search).get("first") ?? "frame";
	let beat = 0;
	if (reach.held && first === "awake") {
		const go = () => {
			beat = requestAnimationFrame(go);
		};
		scroller.addEventListener("pointerenter", () => {
			if (beat === 0) go();
		});
		scroller.addEventListener("pointerleave", () => {
			cancelAnimationFrame(beat);
			beat = 0;
		});
	}
	let wheeled = -Infinity;
	/**
	 * A wheel the page takes has no gesture to the browser: each event goes to what lies under the pointer then. So a move begun
	 * on the list stays the list's until the wheel rests, whatever opens under the pointer meanwhile, and a hint over the list
	 * (a path's whole name) is no place to scroll either.
	 */
	const onWheel = (event: WheelEvent) => {
		const target = event.target as Element;
		const now = performance.now();
		const inside = scroller.contains(target);
		const ours = now - wheeled < GESTURE_MS;
		if (!inside && !ours && target.closest('[role="tooltip"], [class*="tooltip-module"]') === null) return;
		// Zooming, a row that took it, and what scrolls sideways or in a box of its own stay the browser's.
		if (!event.cancelable || event.defaultPrevented || event.ctrlKey || Math.abs(event.deltaX) > Math.abs(event.deltaY)) return;
		const lean = first === "lean" || first === "awake";
		if (lean) event.preventDefault();
		for (let each: Element | null = target; !lean && !ours && inside && each !== null && each !== scroller; each = each.parentElement) {
			const left = event.deltaY < 0 ? each.scrollTop : each.scrollHeight - each.clientHeight - each.scrollTop;
			if (left > 4 && /auto|scroll/.test(getComputedStyle(each).overflowY)) return;
		}
		event.preventDefault();
		wheeled = now;
		asked += event.deltaMode === 1 ? event.deltaY * 20 : event.deltaMode === 2 ? event.deltaY * view : event.deltaY;
		if (turning !== 0) return;
		turning = requestAnimationFrame(turn);
		if (first === "frame") return;
		const by = asked;
		asked = 0;
		step(by);
	};
	if (reach.held) window.addEventListener("wheel", onWheel, { passive: false });
	const onHand = (event: Event) => {
		hand = performance.now();
		stir();
		// Standing on the browser's own end, no scroll tells of a wheel that goes on down: they are at the end.
		if (WEBKIT || follows || position() >= 1 || !(event instanceof WheelEvent) || event.deltaY <= 0) return;
		follows = true;
		settle();
	};
	for (const type of ["wheel", "keydown", "touchmove", "touchend"])
		scroller.addEventListener(type, onHand, { passive: true, capture: true });
	scroller.addEventListener("scroll", onScroll, { passive: true });
	scroller.addEventListener("touchstart", touch, { passive: true });
	scroller.addEventListener("touchend", lift, { passive: true });
	scroller.addEventListener("touchcancel", lift, { passive: true });
	// Elanor's faded edges only on what is wide enough and near.
	const stopEffects = watchRowEffects(scroller, () => {});
	const frameSize = new ResizeObserver(() => {
		const high = scroller.clientHeight;
		// Hidden: as it was, for when it shows again.
		if (high === 0) return;
		const now = Math.min(reach.group, whole());
		if (high !== view && !follows && !moving) {
			// It stands on its end: a keyboard coming in from below would push what is read up by its height.
			scroller.scrollTop -= view - high;
			seen = { position: position(), at: performance.now() };
		}
		view = high;
		if (scroller.clientWidth !== width || now !== limit) {
			width = scroller.clientWidth;
			limit = now;
			reflow();
		}
		schedule();
	});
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
			stopEffects?.();
			sizes.disconnect();
			frameSize.disconnect();
			cancelAnimationFrame(frame);
			cancelAnimationFrame(preparing);
			cancelAnimationFrame(turning);
			cancelAnimationFrame(beat);
			window.removeEventListener("wheel", onWheel);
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
	List: withoutReact(stand({ rest: 2, stock: 10, lead: 400, ahead: 10, behind: 1, held: false, layers: false, group: Infinity })),
	following: () => mountedList()?.following?.() ?? false,
} satisfies ListPlug;
