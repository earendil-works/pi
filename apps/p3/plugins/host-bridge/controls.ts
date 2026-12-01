// The page's control under the app's pointer in the titlebar area, for the app to drag the window from the rest of the
// area: WebKit has no CSS `app-region` and the web view takes the clicks in the top bar, so the page says what is under
// the pointer (ERNDL-1084, "Window dragging"; owner, 2026-12-01). The Windows app uses the same answers: one mechanism
// for every app. A control is the element under the point (inside open shadow roots too) that is interactive (a link, a
// button, a field, an element with a role a person clicks, anything editable) or inside one, or the outermost element
// whose `--app-region` custom property is `no-drag` (the stand-in for CSS `app-region`, which WebKit does not parse).
//
// The app gives the pointer's point on each move in the area (`pointer`), and `null` once it left. The page answers at
// once, and again at each animation frame while the pointer stays, whenever the answer changed: one `elementFromPoint`
// a frame, and none while the pointer is elsewhere. Whatever changes what is under a resting pointer (a `:hover`, the
// focus, a stylesheet switched on, a transition, an animation, a timer) is answered within a frame, with nothing of the
// page's own changes followed. Following every change instead (the design before, sampling the whole area on a grid)
// missed one way after another and cost samples for changes far from the bar. What it cannot answer is a change in the
// last frame before a press, while its answer is on its way: a control painted then can lose that press to a drag.
//
// The answer is the control's box when it holds the point, else the box of the element hit (a control of no box of its
// own, `display: contents`, or a part sticking out of its control's box), clipped to the viewport, edges rounded
// outwards; `null` for no control. An app may take the box's other points as the control's until the next answer
// (the Windows app's caption regions); it takes a point as free only from an answer for that very point.

import { type Point, type Rect, sameRect } from "./bridge.ts";

/** Answers the app's pointer in the titlebar area with the control under it, to `report`; `stop` ends it. */
export class TitlebarControls {
	readonly #report: (at: Point, control: Rect | null) => void;
	/** Where the app's pointer is, while it is in the titlebar area. */
	#at: Point | undefined;
	/** The answer for `#at` given last; `undefined` before the first for it. */
	#last: Rect | null | undefined;
	#frame = 0;

	constructor(report: (at: Point, control: Rect | null) => void) {
		this.#report = report;
	}

	/** The app's pointer is at `at` in the titlebar area, or left it (`null`): answered at once, then each frame. */
	pointer(at: Point | null): void {
		cancelAnimationFrame(this.#frame);
		this.#frame = 0;
		this.#at = at ?? undefined;
		this.#last = undefined;
		this.#answer();
	}

	/** Stops answering. */
	stop(): void {
		cancelAnimationFrame(this.#frame);
		this.#frame = 0;
	}

	/** Answers the app when the control under its pointer changed, and looks again next frame. */
	#answer(): void {
		const at = this.#at;
		if (at === undefined) return;
		const control = controlAt(at);
		const last = this.#last;
		if (last === undefined || (last === null || control === null ? last !== control : !sameRect(last, control))) {
			this.#last = control;
			this.#report(at, control);
		}
		this.#frame = requestAnimationFrame(() => this.#answer());
	}
}

/** What a person clicks: such an element, or anything inside one, is a control. */
const INTERACTIVE = [
	"a[href]",
	"button",
	"input",
	"textarea",
	"select",
	"summary",
	"label",
	'[role="button"]',
	'[role="link"]',
	'[role="tab"]',
	'[role="menuitem"]',
	'[role="switch"]',
	'[role="slider"]',
	'[tabindex]:not([tabindex="-1"])',
	"iframe",
	"video",
	"audio",
].join(", ");

/**
 * The box of the control at `at`, or `null`: the control's box when it holds the point, else the box of the element
 * hit there; a 1 px box at the point when neither holds it (a transformed element).
 */
function controlAt(at: Point): Rect | null {
	const hit = hitAt(at);
	if (hit === null) return null;
	const control = interactive(hit) ?? outermost(hit, editable) ?? outermost(hit, noDrag);
	if (control === null) return null;
	// The layout viewport without its scrollbars: what `elementFromPoint` hits.
	const root = document.documentElement;
	const viewport = { x: 0, y: 0, width: root.clientWidth, height: root.clientHeight };
	for (const element of [control, hit]) {
		const box = clipped(element.getBoundingClientRect(), viewport);
		if (box !== undefined && holds(box, at)) return box;
	}
	return { x: Math.floor(at.x), y: Math.floor(at.y), width: 1, height: 1 };
}

/** The element at `at`, looked for inside open shadow roots too (the document's hit is their host). */
function hitAt(at: Point): Element | null {
	let hit = document.elementFromPoint(at.x, at.y);
	while (hit?.shadowRoot) {
		const inner = hit.shadowRoot.elementFromPoint(at.x, at.y);
		if (inner === null || inner === hit) break;
		hit = inner;
	}
	return hit;
}

/** `element`'s parent, across a shadow root's boundary to its host. */
function parentOf(element: Element): Element | null {
	if (element.parentElement !== null) return element.parentElement;
	const root = element.getRootNode();
	return root instanceof ShadowRoot ? root.host : null;
}

/** The nearest of `hit` and its ancestors (across shadow roots) that a person clicks, or `null`. */
function interactive(hit: Element): Element | null {
	for (let element: Element | null = hit; element !== null; element = parentOf(element)) {
		if (element.matches(INTERACTIVE)) return element;
	}
	return null;
}

/**
 * The outermost of `hit` and its ancestors that `is` holds for, in an unbroken line from `hit`, or `null`: an editable
 * region, or a container marked `--app-region: no-drag` (the property inherits), is one control, not one per child.
 */
function outermost(hit: Element, is: (element: Element) => boolean): Element | null {
	if (!is(hit)) return null;
	let outer = hit;
	for (let parent = parentOf(outer); parent !== null && is(parent); parent = parentOf(outer)) outer = parent;
	return outer;
}

/** Whether a person edits `element` (`contenteditable`, any value but `false`, inherited). */
function editable(element: Element): boolean {
	// An SVG or MathML element has no `isContentEditable`; one inside an editable region is held by an HTML one.
	return element instanceof HTMLElement && element.isContentEditable;
}

/** Whether `element` is marked `--app-region: no-drag`. */
function noDrag(element: Element): boolean {
	return getComputedStyle(element).getPropertyValue("--app-region").trim() === "no-drag";
}

/** Whether `box` holds `at`. */
function holds(box: Rect, at: Point): boolean {
	return at.x >= box.x && at.x < box.x + box.width && at.y >= box.y && at.y < box.y + box.height;
}

/**
 * `box` clipped to `area`, or `undefined` when they do not meet; its edges rounded outwards to whole pixels (the app
 * compares answers exactly, and a box a fraction too large only gives the page a click).
 */
function clipped(box: Rect, area: Rect): Rect | undefined {
	const left = Math.max(box.x, area.x);
	const top = Math.max(box.y, area.y);
	const right = Math.min(box.x + box.width, area.x + area.width);
	const bottom = Math.min(box.y + box.height, area.y + area.height);
	if (right <= left || bottom <= top) return undefined;
	const x = Math.floor(left);
	const y = Math.floor(top);
	return { x, y, width: Math.ceil(right) - x, height: Math.ceil(bottom) - y };
}
