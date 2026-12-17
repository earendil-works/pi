// The restore's quiet time (`restore.ts`) over a fake scroller, its observers and its frames, with fake timers: content
// growing within `QUIET_MS` of the last growth is waited for (sideways too; a view shorter than the scroller growing,
// or put in place of a shorter one; content growing inside a view as high as the scroller, also one drawn empty, also
// inside a column filling it, also a padded one's, also one held lower by its least height, also one filling a padded
// scroller, also a body filling what a header leaves; a shorter view's own growth; content that shrank and came back,
// or one view put in place of another as high, is no growth), the time counted from the first frame where nothing grows
// (a growth before that frame counts from itself; a list's first page arriving 150 ms after Back is restored); a child
// the scroller lost is watched no more; content growing only after it moves nothing, the scroller left where the content
// allowed and the restore ended; content grown with nothing observed is tried once more at the quiet time's end; no box
// is read once the position is reached; a growth that starts a quiet time of its own again. A view inside boxless
// command scopes counts for growth and clamps. The rest of the restore's rules run in a browser
// (`entry-restore.test.ts`, `entry-restore-moves.test.ts`, `entry-restore-yields.test.ts`).

import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it, mock } from "node:test";
import { QUIET_MS, restore } from "../restore.ts";

/**
 * An element in the scroller, from `top` (the content's top: 0) down `height`, scrolled with it; its bottom padding;
 * its children.
 */
class FakeElement {
	display = "block";
	height: number;
	top = 0;
	/** How many times its box was read. */
	reads = 0;
	padding = 0;
	scroller: { readonly scrollTop: number } | undefined;
	children: FakeElement[] = [];
	/** The element it is a child of: none once taken out. */
	parentNode: object | null = null;

	constructor(height: number) {
		this.height = height;
	}

	getBoundingClientRect(): { readonly bottom: number; readonly height: number } {
		this.reads += 1;
		return { bottom: this.top + this.height - (this.scroller?.scrollTop ?? 0), height: this.height };
	}
}

/** A command scope has no box of its own. */
function scope(...children: FakeElement[]): FakeElement {
	const wrapper = new FakeElement(0);
	wrapper.display = "contents";
	wrapper.children = children;
	return wrapper;
}

/** A scroller's offsets and sizes, its view (its one child at first), its listeners, and the scroll it clamps. */
class FakeScroller {
	scrollTop = 0;
	scrollLeft = 0;
	scrollHeight: number;
	scrollWidth = 800;
	readonly clientHeight = 500;
	readonly clientWidth = 800;
	readonly clientTop = 0;
	padding = 0;
	readonly dataset: Record<string, string> = {};
	readonly view: FakeElement;
	children: FakeElement[];
	readonly listeners = new Map<string, () => void>();

	constructor(height: number, view = height) {
		this.scrollHeight = height;
		this.view = new FakeElement(view);
		this.view.scroller = this;
		this.view.parentNode = this;
		this.children = [this.view];
	}

	getBoundingClientRect(): { readonly top: number } {
		return { top: 0 };
	}

	scrollTo(to: { readonly top: number; readonly left: number }): void {
		this.scrollTop = Math.max(0, Math.min(to.top, this.scrollHeight - this.clientHeight));
		this.scrollLeft = Math.max(0, Math.min(to.left, this.scrollWidth - this.clientWidth));
	}

	addEventListener(type: string, listener: () => void): void {
		this.listeners.set(type, listener);
	}

	removeEventListener(type: string): void {
		this.listeners.delete(type);
	}
}

/** A size observer: its callback while connected, and what it watches. */
type SizeWatch = { callback: (() => void) | undefined; readonly targets: Set<object> };

/** The size observers made. */
const sizeWatches: SizeWatch[] = [];

/** The mutation observers' callbacks, while connected. */
const changeWatches: { callback: ((records: readonly object[]) => void) | undefined }[] = [];

/** The frame callbacks waiting. */
let frames: (() => void)[] = [];

/** Runs the frame callbacks waiting: the next frame. */
function frame(): void {
	const due = frames;
	frames = [];
	for (const callback of due) callback();
}

/** `targets` resized, as the size observers watching them report it. */
function resized(...targets: readonly object[]): void {
	for (const watch of sizeWatches) if (targets.some((target) => watch.targets.has(target))) watch.callback?.();
}

/** Content grown to `height` (the scroller's scroll extent), the view `view` high, as the size observers report it. */
function grow(scroller: FakeScroller, height: number, view = height): void {
	scroller.scrollHeight = height;
	scroller.view.height = view;
	// The view's box grows; the scroller's does not (its scroll extent is no size an observer reports).
	resized(scroller.view);
}

/** A change inside `target` (rows added to it), as the mutation observers report it. */
function changed(target: object): void {
	for (const watch of changeWatches) watch.callback?.([{ target, addedNodes: [], removedNodes: [] }]);
}

/** `child` put in place of `target`'s children, as the mutation observers and then the size observers report it. */
function swap(scroller: FakeScroller, child: FakeElement, target: FakeScroller | FakeElement = scroller): void {
	const removed = target.children;
	for (const old of removed) old.parentNode = null;
	child.scroller = scroller;
	child.parentNode = target;
	target.children = [child];
	for (const watch of changeWatches) watch.callback?.([{ target, addedNodes: [child], removedNodes: removed }]);
	resized(child);
}

beforeEach(() => {
	mock.timers.enable({ apis: ["setTimeout"] });
	sizeWatches.length = 0;
	changeWatches.length = 0;
	frames = [];
	Object.assign(globalThis, {
		Element: FakeElement,
		ResizeObserver: class {
			readonly #watch: SizeWatch;
			constructor(callback: () => void) {
				this.#watch = { callback, targets: new Set() };
				sizeWatches.push(this.#watch);
			}
			observe(target: object): void {
				this.#watch.targets.add(target);
			}
			unobserve(target: object): void {
				this.#watch.targets.delete(target);
			}
			disconnect(): void {
				this.#watch.callback = undefined;
			}
		},
		MutationObserver: class {
			readonly #watch: { callback: ((records: readonly object[]) => void) | undefined };
			constructor(callback: (records: readonly object[]) => void) {
				this.#watch = { callback };
				changeWatches.push(this.#watch);
			}
			observe(): void {}
			disconnect(): void {
				this.#watch.callback = undefined;
			}
		},
		requestAnimationFrame: (callback: () => void) => frames.push(callback),
		cancelAnimationFrame: () => {},
		getComputedStyle: (element: { readonly padding: number; readonly display?: string }) => ({
			display: element.display,
			paddingBottom: `${element.padding}px`,
			borderBottomWidth: "0px",
		}),
	});
});

afterEach(() => mock.timers.reset());

/** The restore's aim: 2000 down, the position to reach. */
const TO_2000 = { position: [2000, 0], final: true } as const;

/** A restore of `scroller` to 2000, and whether it ended. */
function restoring(scroller: FakeScroller): { readonly ended: () => boolean } {
	let ended = false;
	// The fake has what the restore uses of an element.
	const restored = restore(
		scroller as unknown as HTMLElement,
		() => TO_2000,
		() => {
			ended = true;
		},
	);
	assert.equal(restored.kind, "waiting");
	return { ended: () => ended };
}

describe("the restore's quiet time", () => {
	it("waits for content growing within the quiet time of its last growth", () => {
		const scroller = new FakeScroller(1000);
		const at = restoring(scroller);
		frame();
		mock.timers.tick(QUIET_MS - 100);
		grow(scroller, 1500);
		assert.equal(scroller.scrollTop, 1000, "as far as the content reaches");
		mock.timers.tick(QUIET_MS - 100);
		assert.equal(at.ended(), false, "counted from the last growth");
		grow(scroller, 3000);
		assert.equal(scroller.scrollTop, 2000, "the position reached");
		assert.equal(at.ended(), true);
	});

	it("restores a list's first page arriving 150 ms after Back", () => {
		const scroller = new FakeScroller(600);
		const at = restoring(scroller);
		frame();
		mock.timers.tick(150);
		grow(scroller, 4000);
		assert.equal(scroller.scrollTop, 2000);
		assert.equal(at.ended(), true);
	});

	it("moves nothing for content growing only after the quiet time, the scroller left where the content allowed", () => {
		const scroller = new FakeScroller(1000);
		const at = restoring(scroller);
		frame();
		mock.timers.tick(QUIET_MS);
		assert.equal(at.ended(), true, "the content quiet for the quiet time");
		assert.equal(scroller.dataset.restoring, undefined, "scroll anchoring back");
		grow(scroller, 4000);
		assert.equal(scroller.scrollTop, 500, "no jump");
	});

	// Astra, review round 9: the first frame armed the quiet time again after a growth before it.
	it("counts a growth before the first frame from itself, not from the frame", () => {
		const scroller = new FakeScroller(1000);
		const at = restoring(scroller);
		grow(scroller, 1200);
		mock.timers.tick(200);
		frame();
		mock.timers.tick(QUIET_MS - 200);
		assert.equal(at.ended(), true, "quiet since the growth");
		grow(scroller, 4000);
		assert.equal(scroller.scrollTop, 700, "no jump");
	});

	it("follows a clamp when a view added inside boxless command scopes shrinks", () => {
		const scroller = new FakeScroller(500);
		const inner = scope();
		scroller.children = [scope(inner)];
		const at = restoring(scroller);
		swap(scroller, scroller.view, inner);
		grow(scroller, 1000);
		assert.equal(scroller.scrollTop, 500, "the new view's size watched");
		// The browser clamps the position before reporting the smaller size. More rows arrive before the scroll event.
		scroller.scrollTop = 300;
		grow(scroller, 800);
		grow(scroller, 3000);
		assert.equal(scroller.scrollTop, 2000, "the clamp followed, not mistaken for another scroll");
		assert.equal(at.ended(), true);
	});

	it("counts a short view's growth inside a boxless command scope", () => {
		const scroller = new FakeScroller(500, 200);
		scroller.children = [scope(scroller.view)];
		const at = restoring(scroller);
		frame();
		mock.timers.tick(QUIET_MS - 100);
		grow(scroller, 500, 400);
		mock.timers.tick(100);
		assert.equal(at.ended(), false, "the view's growth inside the scope started the quiet time again");
	});

	// Astra, review round 13: a view shorter than the main area grew with no scroll extent growing.
	it("counts a view's growth while it is shorter than the scroller", () => {
		const scroller = new FakeScroller(500, 200);
		const at = restoring(scroller);
		frame();
		mock.timers.tick(QUIET_MS - 100);
		grow(scroller, 500, 400);
		mock.timers.tick(QUIET_MS - 100);
		assert.equal(at.ended(), false, "the view's growth started the quiet time again");
		grow(scroller, 3000);
		assert.equal(scroller.scrollTop, 2000, "reached as the view grew");
		assert.equal(at.ended(), true);
	});

	// Opus and Astra, review round 14: a view put in place of a shorter one (a preview swapped for its list) is a growth
	// though no element grew, and it is watched for its size from then on. The one it replaced is watched no more: the
	// size observer would keep it, and what it holds, while the restore waits (hot swap: a view drawn anew by an apply).
	it("counts a child put in place of a shorter one as a growth, and watches it, the one it replaced no more", () => {
		const scroller = new FakeScroller(500, 248);
		const at = restoring(scroller);
		frame();
		mock.timers.tick(300);
		const list = new FakeElement(448);
		const preview = scroller.view;
		swap(scroller, list);
		assert.equal(
			sizeWatches.some((watch) => watch.targets.has(preview)),
			false,
			"the child replaced is watched no more",
		);
		mock.timers.tick(QUIET_MS - 100);
		assert.equal(at.ended(), false, "the taller child started the quiet time again");
		list.height = 3000;
		scroller.scrollHeight = 3000;
		resized(list);
		assert.equal(scroller.scrollTop, 2000, "the child put in place watched as it grew");
		assert.equal(at.ended(), true);
	});

	it("counts no growth for a child put in place of another as high", () => {
		const scroller = new FakeScroller(500, 248);
		const at = restoring(scroller);
		frame();
		mock.timers.tick(300);
		swap(scroller, new FakeElement(248));
		mock.timers.tick(QUIET_MS - 300);
		assert.equal(at.ended(), true, "a child as high is no growth");
	});

	// Astra, review round 15: a view's root filling the main area (`flex: 1`, page.md) holds its rows inside, its box as
	// high as the main area whatever they take.
	it("counts content growing inside a view as high as the scroller", () => {
		const scroller = new FakeScroller(500);
		const rows = new FakeElement(200);
		rows.scroller = scroller;
		scroller.view.children = [rows];
		const at = restoring(scroller);
		frame();
		mock.timers.tick(QUIET_MS - 100);
		rows.height = 400;
		changed(scroller.view);
		mock.timers.tick(QUIET_MS - 100);
		assert.equal(at.ended(), false, "the rows' growth inside a filling view");
		rows.height = 3000;
		scroller.scrollHeight = 3000;
		changed(scroller.view);
		assert.equal(scroller.scrollTop, 2000);
		assert.equal(at.ended(), true);
	});

	// Astra, review round 16: a view's phone tree drew its root empty, then a short level, then the level's things.
	it("counts the first rows of a view root as high as the scroller, drawn empty, as a growth", () => {
		const scroller = new FakeScroller(500);
		const at = restoring(scroller);
		frame();
		mock.timers.tick(330);
		const level = new FakeElement(162);
		level.scroller = scroller;
		scroller.view.children = [level];
		changed(scroller.view);
		mock.timers.tick(330);
		assert.equal(at.ended(), false, "the first rows of an empty root");
		level.height = 3000;
		scroller.scrollHeight = 3000;
		changed(scroller.view);
		assert.equal(scroller.scrollTop, 2000);
	});

	// Astra, review round 17: Coding's phone start screen holds its rail in a column filling a root filling the main area.
	it("counts content growing two boxes deep, in a column filling a root as high as the scroller", () => {
		const scroller = new FakeScroller(500);
		const column = new FakeElement(500);
		const rail = new FakeElement(112);
		for (const element of [column, rail]) element.scroller = scroller;
		column.children = [rail];
		scroller.view.children = [column];
		const at = restoring(scroller);
		frame();
		mock.timers.tick(QUIET_MS - 100);
		rail.height = 232;
		changed(column);
		mock.timers.tick(QUIET_MS - 100);
		assert.equal(at.ended(), false, "the rail's growth two boxes deep");
	});

	// Astra, review round 18: a column filling a padded root's content box is lower than the root's box.
	it("counts content growing in a column filling a padded root's content box", () => {
		const scroller = new FakeScroller(500);
		scroller.view.padding = 8;
		const column = new FakeElement(484);
		column.top = 8;
		const rows = new FakeElement(80);
		rows.top = 8;
		for (const element of [column, rows]) element.scroller = scroller;
		column.children = [rows];
		scroller.view.children = [column];
		const at = restoring(scroller);
		frame();
		mock.timers.tick(QUIET_MS - 100);
		rows.height = 200;
		changed(column);
		mock.timers.tick(QUIET_MS - 100);
		assert.equal(at.ended(), false, "the rows' growth in a padded root's column");
	});

	// Opus, review round 20: the main area's own padding: a root filling it ends above its bottom padding.
	it("counts content growing inside a view filling a padded scroller", () => {
		const scroller = new FakeScroller(500, 452);
		scroller.padding = 24;
		scroller.view.top = 24;
		const rows = new FakeElement(200);
		rows.top = 24;
		rows.scroller = scroller;
		scroller.view.children = [rows];
		const at = restoring(scroller);
		frame();
		mock.timers.tick(QUIET_MS - 100);
		rows.height = 400;
		changed(scroller.view);
		mock.timers.tick(QUIET_MS - 100);
		assert.equal(at.ended(), false, "the rows' growth inside a view filling a padded scroller");
	});

	// Astra, review round 19: a list body filling what a header above it leaves in a root filling the main area.
	it("counts content growing in a body filling what a header above it leaves", () => {
		const scroller = new FakeScroller(500);
		const header = new FakeElement(48);
		const body = new FakeElement(452);
		body.top = 48;
		const rows = new FakeElement(80);
		rows.top = 48;
		for (const element of [header, body, rows]) element.scroller = scroller;
		body.children = [rows];
		scroller.view.children = [header, body];
		const at = restoring(scroller);
		frame();
		mock.timers.tick(QUIET_MS - 100);
		rows.height = 400;
		changed(body);
		mock.timers.tick(QUIET_MS - 100);
		assert.equal(at.ended(), false, "the list's growth below a header");
	});

	// Opus, review round 18: a view's `min-block-size: 24rem` holds its root lower than a short main area's end.
	it("counts content growing in a root held lower than the scroller's end, drawn empty", () => {
		const scroller = new FakeScroller(600, 600);
		const at = restoring(scroller);
		frame();
		mock.timers.tick(330);
		const level = new FakeElement(162);
		level.scroller = scroller;
		scroller.view.children = [level];
		changed(scroller.view);
		mock.timers.tick(330);
		assert.equal(at.ended(), false, "the first rows of a root held lower");
	});

	// Opus, review round 18: a box shorter than its room counts by its own end, not by what it holds.
	it("counts a shorter root's own growth, its children as they were", () => {
		const scroller = new FakeScroller(500, 200);
		const inner = new FakeElement(100);
		inner.scroller = scroller;
		scroller.view.children = [inner];
		const at = restoring(scroller);
		frame();
		mock.timers.tick(QUIET_MS - 100);
		grow(scroller, 500, 300);
		mock.timers.tick(QUIET_MS - 100);
		assert.equal(at.ended(), false, "the shorter root's own growth");
	});

	// Opus, review round 15: the largest size so far, not the latest.
	it("counts content that shrank and came back as no growth", () => {
		const scroller = new FakeScroller(1000);
		const at = restoring(scroller);
		frame();
		mock.timers.tick(100);
		grow(scroller, 700);
		mock.timers.tick(100);
		grow(scroller, 1000);
		mock.timers.tick(QUIET_MS - 200);
		assert.equal(at.ended(), true, "content that came back is no growth");
	});

	it("counts a short view that shrank and came back as no growth", () => {
		const scroller = new FakeScroller(500, 400);
		const at = restoring(scroller);
		frame();
		mock.timers.tick(100);
		grow(scroller, 500, 200);
		mock.timers.tick(100);
		grow(scroller, 500, 400);
		mock.timers.tick(QUIET_MS - 200);
		assert.equal(at.ended(), true, "a short view that came back is no growth");
	});

	it("counts sideways content that shrank and came back as no growth", () => {
		const scroller = new FakeScroller(1000);
		scroller.scrollWidth = 1600;
		const at = restoring(scroller);
		frame();
		mock.timers.tick(100);
		scroller.scrollWidth = 800;
		resized(scroller.view);
		mock.timers.tick(100);
		scroller.scrollWidth = 1600;
		resized(scroller.view);
		mock.timers.tick(QUIET_MS - 200);
		assert.equal(at.ended(), true, "sideways content that came back is no growth");
	});

	it("counts a growth sideways", () => {
		const scroller = new FakeScroller(1000);
		const at = restoring(scroller);
		frame();
		mock.timers.tick(QUIET_MS - 100);
		scroller.scrollWidth = 1600;
		resized(scroller.view);
		mock.timers.tick(QUIET_MS - 100);
		assert.equal(at.ended(), false, "the sideways growth started the quiet time again");
	});

	// Astra, review round 20: the content was measured though the retry had reached the position (52 rows of a
	// tree read for nothing).
	it("reads no box once a growth lets the position be reached", () => {
		const scroller = new FakeScroller(1000);
		const at = restoring(scroller);
		frame();
		const reads = scroller.view.reads;
		grow(scroller, 3000);
		assert.equal(scroller.scrollTop, 2000);
		assert.equal(at.ended(), true);
		assert.equal(scroller.view.reads, reads, "no box read once the position is reached");
	});

	it("counts the quiet time from the first frame where nothing grows", () => {
		const scroller = new FakeScroller(1000);
		const at = restoring(scroller);
		mock.timers.tick(QUIET_MS * 2);
		assert.equal(at.ended(), false, "no frame yet");
		frame();
		mock.timers.tick(499);
		assert.equal(at.ended(), false, "500 ms");
		mock.timers.tick(1);
		assert.equal(at.ended(), true);
	});

	// Astra, review round 11: content grown with nothing observed (a style sheet moving an element placed absolutely)
	// was not tried at the quiet time's end.
	it("tries once more at the quiet time's end where the content grew unobserved", () => {
		const scroller = new FakeScroller(1000);
		const at = restoring(scroller);
		frame();
		mock.timers.tick(QUIET_MS - 100);
		scroller.scrollHeight = 3000;
		const reads = scroller.view.reads;
		mock.timers.tick(100);
		assert.equal(scroller.scrollTop, 2000, "the content grown unobserved, tried at the end");
		assert.equal(at.ended(), true);
		assert.equal(scroller.view.reads, reads, "no box read at the quiet time's end once reachable");
	});

	// Astra, review round 13: a growth found at the quiet time's end has to start a quiet time of its own.
	it("ends a quiet time after a growth found at the last one's end, the content quiet since", () => {
		const scroller = new FakeScroller(1000);
		const at = restoring(scroller);
		frame();
		scroller.scrollHeight = 1500;
		mock.timers.tick(QUIET_MS);
		mock.timers.tick(499);
		assert.equal(at.ended(), false, "waiting the new quiet time");
		mock.timers.tick(1);
		assert.equal(at.ended(), true, "re-armed for a quiet time");
		grow(scroller, 4000);
		assert.equal(scroller.scrollTop, 1000, "no jump");
	});

	it("counts a growth found at the quiet time's end as a growth: the quiet time starts again", () => {
		const scroller = new FakeScroller(1000);
		const at = restoring(scroller);
		frame();
		scroller.scrollHeight = 1500;
		mock.timers.tick(QUIET_MS);
		assert.equal(scroller.scrollTop, 1000, "as far as the content reaches");
		assert.equal(at.ended(), false, "the quiet time started again");
		mock.timers.tick(QUIET_MS - 100);
		grow(scroller, 3000);
		assert.equal(scroller.scrollTop, 2000);
		assert.equal(at.ended(), true);
	});
});
