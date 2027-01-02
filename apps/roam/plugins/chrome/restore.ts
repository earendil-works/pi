// A restore of a scroller's position (`entry-scroll.ts`: at Back, Forward, a reload). It retries as the content comes
// until the content has not grown for `QUIET_MS` (our stand-in for the browser's load event), the person acts on the
// scroller, or something else scrolls it. The browser's scroll anchoring is off meanwhile (`data-restoring`).

import type { Position } from "./entry-positions.ts";

/** A restore still waiting: its stop for when the page moves on, and its check whether something else scrolled. */
export type Waiting = {
	readonly stop: () => void;
	/** Ends the restore where something else scrolled the main area since it did; whether it did. */
	readonly yielded: () => boolean;
};

/** What a restore came to: the position reached at once, or still waiting. */
export type Restored = { readonly kind: "reached" } | ({ readonly kind: "waiting" } & Waiting);

/** A restore that reached its position at once, or had none to reach. */
export const REACHED: Restored = { kind: "reached" };

/**
 * Where a restore puts its scroller, worked out at each try: a position, `final` where it is the one to reach, or one
 * on the way to it (a list's row it is put back by, not drawn yet: `scrollers.ts`).
 */
export type Aim = { readonly position: Position; readonly final: boolean };

/**
 * What the person does to scroll the main area themselves: a restore still waiting gives way to it. Heard in the
 * capture phase, before a view's own handler can stop it.
 */
export const PERSON = ["wheel", "touchstart", "pointerdown", "keydown"] as const;

/**
 * How long the content of a page Back went to may stay as it is before the restore takes it for whole: 500 ms after
 * its last growth, or after the first frame when nothing grows. Our stand-in for the browser's load event, which ends
 * the browser's own restore of a document: a page we restore has no such event (its holds are often live at once on
 * Back, and a list's rows come after them). A page whose content comes later than that lands short of the position.
 */
export const QUIET_MS = 500;

/**
 * For a restore that holds its position once it is reached: how long the content may stay as it is before the restore
 * takes it for whole, short of the position (`quiet`) and at it (`settled`), and the most it is held once reached.
 */
export type Held = { readonly quiet: number; readonly settled: number; readonly most: number };

/**
 * Scrolls `element` to where `aim` says, and while it falls short (its content not all there yet, or the aim not final),
 * again as the content changes (a size, the elements in it, their attributes and text, an image loaded), until a final
 * aim is reached, the content has not grown for `QUIET_MS` (the main area then stays where the content allows), the
 * person acts on it or something else scrolls it; then `ended` (not for a restore that reached its position at once:
 * `REACHED`). A `top` of `Infinity` is the content's end: followed as the content grows, until it is quiet. With `held`
 * the position is held as the content changes around it, until that is quiet too: a list's reader at their row, whose
 * list draws what it knew when they left, then what came since.
 */
export function restore(element: HTMLElement, aim: () => Aim, ended: () => void, held?: Held): Restored {
	// Where the restore put the main area last: a scroll to anywhere else was not the restore's.
	let made: Position = [0, 0];
	// Whether the last scroll's event came: a list learns only by it where it stands.
	let told = true;
	const again = () => {
		const { position, final } = aim();
		const [top, left] = position;
		// Only where the main area can come closer: a scroll that cannot move it would still stop a view's smooth scroll
		// that has not moved it yet.
		const closer = [
			Math.min(top, element.scrollHeight - element.clientHeight),
			Math.min(left, element.scrollWidth - element.clientWidth),
		] as const;
		// To where it can come, not `top`: a scroll to an infinite offset (the end) goes to 0.
		const from = element.scrollTop;
		if (Math.abs(closer[0] - element.scrollTop) >= 1 || Math.abs(closer[1] - element.scrollLeft) >= 1)
			element.scrollTo({ top: closer[0], left: closer[1], behavior: "instant" });
		if (element.scrollTop !== from) told = false;
		made = [element.scrollTop, element.scrollLeft];
		return final && Math.abs(made[0] - top) < 1 && Math.abs(made[1] - left) < 1;
	};
	let there = again();
	if (there && held === undefined) return REACHED;
	// Checked at each scroll event, which ends the restore (and its hold on scroll anchoring) as soon as a view scrolls;
	// and before each retry and when the page leaves the entry, as a view's scroll and a change of the page or a step
	// can come in one task, before the scroll's event.
	const yielded = () => {
		const [y, x] = [element.scrollTop, element.scrollLeft];
		if (held !== undefined && slipped(y, made[0])) made = [y, made[1]];
		if (
			moved(y, made[0], element.scrollHeight - element.clientHeight) ||
			moved(x, made[1], element.scrollWidth - element.clientWidth)
		) {
			stop();
			return true;
		}
		made = [y, x];
		return false;
	};
	// How far down the content reaches, from its top. A box reaching down to the end of the box it is in (a view's root
	// filling the main area, page.md's `flex: 1`, or held lower by its least height; a column filling that root's content
	// box; a list body filling what a header above it leaves) tells nothing of what it holds: its children count
	// instead, and nothing while it has none (an empty root is no mark for the rows it gets later). A box made that long
	// by its content is looked into too, as its own growth shows in the scroll extent; a box ending above counts by its
	// end. A view shorter than the main area grows, or is put in place of a shorter one, with no scroll extent growing.
	// Read only while a restore falls short: one box per child, and per child of the boxes that far down.
	const reach = () => {
		const origin = element.getBoundingClientRect().top + element.clientTop - element.scrollTop;
		return ends(element, element.clientHeight - parseFloat(getComputedStyle(element).paddingBottom), origin);
	};
	// The content's size, the largest so far: the quiet time counts from its last growth past it (content that shrank and
	// came back, a spinner in place of the rows and the rows again, is no new content).
	let height = element.scrollHeight;
	let width = element.scrollWidth;
	let reached = reach();
	const extended = () => element.scrollHeight > height || element.scrollWidth > width;
	const grown = (end: number) => extended() || end > reached;
	let quiet: ReturnType<typeof setTimeout> | undefined;
	// The frame it waits for: the first one, or one to hand over in.
	let first = 0;
	const settle = () => {
		clearTimeout(quiet);
		quiet = setTimeout(quieted, held === undefined ? QUIET_MS : there ? held.settled : held.quiet);
	};
	let longest: ReturnType<typeof setTimeout> | undefined;
	// To its list, once that knows where it stands: in between it would take the last step for the reader's row moving.
	const handOver = () => {
		if (told) stop();
		else first = requestAnimationFrame(handOver);
	};
	const reachedNow = () => {
		there = true;
		// A turn going on never leaves it quiet: then its list holds the reader.
		longest ??= setTimeout(handOver, held!.most);
		settle();
	};
	// The content may have grown with nothing observed (a style sheet moving an element placed absolutely): tried once
	// more then, which counts as a growth.
	const quieted = () => {
		// The scroll extent first: grown, it may let the position be reached with no box read. Held there, it alone counts.
		if (extended() || (!there && reach() > reached)) check();
		else if (there) handOver();
		else stop();
	};
	const check = () => {
		if (yielded()) return;
		if (again()) {
			if (held === undefined) stop();
			else if (!there) reachedNow();
			else if (extended()) {
				settle();
				height = element.scrollHeight;
				width = element.scrollWidth;
			}
			return;
		}
		// Measured only while the position is still out of reach: a growth then starts the quiet time again.
		const end = reach();
		if (grown(end)) settle();
		height = Math.max(height, element.scrollHeight);
		width = Math.max(width, element.scrollWidth);
		reached = Math.max(reached, end);
	};
	const scrolled = () => {
		told = true;
		yielded();
	};
	const sizes = new ResizeObserver(check);
	// Watch the scroller's direct child boxes. A command scope (`display: contents`) has no box to resize: the
	// view inside it can shrink and clamp the position before the next scroll event, so watch its children instead,
	// including those added later. A box that left its parent is watched no more (the observer would keep it, and a
	// view drawn anew in its place, while the restore waits). Changes deeper in the view still retry the restore
	// without watching every row.
	const parents = new WeakSet<Node>([element]);
	const watch = (node: Element) => {
		if (getComputedStyle(node).display !== "contents") {
			sizes.observe(node);
			return;
		}
		parents.add(node);
		for (const child of node.children) watch(child);
	};
	const unwatch = (node: Element) => {
		sizes.unobserve(node);
		if (!parents.delete(node)) return;
		for (const child of node.children) unwatch(child);
	};
	const changes = new MutationObserver((records) => {
		for (const record of records) {
			if (!parents.has(record.target)) continue;
			for (const node of record.removedNodes)
				if (node instanceof Element && node.parentNode !== record.target) unwatch(node);
			for (const node of record.addedNodes) if (node instanceof Element) watch(node);
		}
		check();
	});
	// Held at a place, it gives way to the person wherever they act: a list's button to its end stands beside it.
	const heard: EventTarget = held === undefined ? element : window;
	const stop = () => {
		cancelAnimationFrame(first);
		clearTimeout(quiet);
		clearTimeout(longest);
		sizes.disconnect();
		changes.disconnect();
		delete element.dataset.restoring;
		element.removeEventListener("scroll", scrolled);
		element.removeEventListener("load", check, { capture: true });
		for (const type of PERSON) heard.removeEventListener(type, stop, { capture: true });
		ended();
	};
	// No scroll anchoring meanwhile (frame.module.css): the browser would move the main area to keep what it shows in
	// place as content comes above it, which reads as someone else's scroll; the restore puts it where it was left.
	// Kept where the caller marked it already (`scrollers.ts`: `"end"` for a restore to the content's end).
	element.dataset.restoring ??= "";
	// From the first frame, unless content grew before it (that growth counts from itself).
	first = requestAnimationFrame(() => {
		if (quiet === undefined) settle();
	});
	sizes.observe(element);
	for (const child of element.children) watch(child);
	changes.observe(element, { childList: true, subtree: true, attributes: true, characterData: true });
	element.addEventListener("scroll", scrolled, { passive: true });
	// A load does not bubble: heard in the capture phase, from any image or frame in the view.
	element.addEventListener("load", check, { capture: true });
	for (const type of PERSON) heard.addEventListener(type, stop, { capture: true, passive: true });
	if (there) reachedNow();
	return { kind: "waiting", stop, yielded };
}

/** How far below `origin` the content in `node` reaches, `last` the end of its content box (see `restore`'s `reach`). */
function ends(node: Element, last: number, origin: number): number {
	let end = 0;
	for (const child of node.children) {
		const rect = child.getBoundingClientRect();
		// A boxless scope's children still fill the surrounding box, not the scope's empty rectangle.
		if (rect.height === 0 && getComputedStyle(child).display === "contents") {
			end = Math.max(end, ends(child, last, origin));
			continue;
		}
		const bottom = rect.bottom - origin;
		end = Math.max(end, bottom > last - 1 ? ends(child, bottom - below(child), origin) : bottom);
	}
	return end;
}

/** What lies below `node`'s content box inside its box: its bottom padding and border. */
function below(node: Element): number {
	const style = getComputedStyle(node);
	return parseFloat(style.paddingBottom) + parseFloat(style.borderBottomWidth);
}

/**
 * Whether a list standing on its end lies at `at`, lower than `made`, where the restore put it, but not at its end (a list
 * following that went there). It slipped: where content or its own height changes, WebKit lays it out in steps, in
 * between the position is clamped, and by the time anyone looks there is room for it again, so `moved` can't tell. What
 * else scrolls a list down just then isn't told from it: the person's input is heard by itself (`PERSON`).
 */
function slipped(at: number, made: number): boolean {
	return at < 0 && at - made >= 1;
}

/** So close to the content's end counts as at it: the browser says both sizes it follows from in whole pixels. */
const CLAMPED = 2;

/**
 * Whether a scroll offset is no longer `made`, where the restore put it, by something else's scroll: not a clamp to
 * `end`, the content's end, as content shrank (the browser's, which the restore follows). A clamp is told apart only
 * while it lasts (content that shrank and grew back within one task leaves an offset no view's scroll differs from).
 * An offset below 0 runs down to `-end` (a list standing on its end, a right-to-left page's sideways one).
 */
function moved(at: number, made: number, end: number): boolean {
	const clamped = made < 0 ? at > made && Math.abs(at + end) < CLAMPED : at < made && Math.abs(at - end) < CLAMPED;
	return Math.abs(at - made) >= 1 && !clamped;
}
