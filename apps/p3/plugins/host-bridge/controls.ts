// The page's control under the app's pointer in the titlebar area, for the app to drag the window from the rest of the
// area: WebKit has no CSS `app-region` and the web view takes the clicks in the top bar, so the page says what is under
// the pointer (ERNDL-1084, "Window dragging"; owner, 2026-12-01). The Windows app uses the same answers: one mechanism
// for every app.
//
// The window drags only where the page marks it, as with CSS `app-region` in Chromium and Electron and the Window
// Controls Overlay (owner, 2026-12-01, review round 8): `--app-region: drag`, a custom property standing in for
// `app-region`, which WebKit does not parse, inherited as custom properties are, `no-drag` taking a part out again.
// Everywhere else every press is the page's, so what the page cannot see (a scrollbar, a resize handle, the document's
// scrollbar, where its hit test finds no element) can never lose a press to a drag. Before, every point not proven a
// control dragged, and each review round found another kind of control the page missed. Inside a marked region a
// control is still the page's: the element under the point (inside open shadow roots too) that is interactive (a link
// or an image map's area, a button, a field, a `<details>` with the summary the browser draws for it, an element with a
// role a person clicks among its role's tokens, anything editable) or inside one, in the flat tree (an element slotted
// into a shadow root's button is inside the button), or the outermost element marked `--app-region: no-drag`.
//
// The app gives the pointer's point on each move in the area (`pointer`, numbered), and `null` once it left. The page
// answers at once, and again at each animation frame while the pointer stays, whenever the answer changed, with the
// number it answers: one hit test a frame (one or two more for each open shadow root on the way), and none while the
// pointer is elsewhere. Whatever changes what is under a resting pointer (a `:hover`, the focus, a stylesheet switched
// on, a transition, an animation, a timer) is answered within a frame, with nothing of the page's own changes followed.
// Following every change instead (the design before, sampling the whole area on a grid) missed one way after another
// and cost samples for changes far from the bar. What it cannot answer is a change in the last frame before a press,
// while its answer is on its way: a control painted then can lose that press to a drag.
//
// The answer is the control's box when it holds the point, else the box of the element hit (a control of no box of its
// own, `display: contents`, or a part sticking out of its control's box), clipped to the viewport, edges rounded
// outwards; `null` where the window drags. An app may take the box's other points as the control's until the next
// answer (the Windows app's caption regions); it takes a point as free only from an answer for that very point.

import { type Point, type Rect, sameRect } from "./bridge.ts";

/** Answers the app's pointer in the titlebar area with the control under it, to `report`; `stop` ends it. */
export class TitlebarControls {
	readonly #report: (ask: number, control: Rect | null) => void;
	/** Where the app's pointer is, while it is in the titlebar area, and the number the app gave it. */
	#at: { readonly point: Point; readonly ask: number } | undefined;
	/** The answer for `#at` given last; `undefined` before the first for it. */
	#last: Rect | null | undefined;
	#frame = 0;

	constructor(report: (ask: number, control: Rect | null) => void) {
		this.#report = report;
	}

	/**
	 * The app's pointer numbered `ask` is at `at` in the titlebar area, or left it (`null`): answered at once, then
	 * each frame.
	 */
	pointer(ask: number, at: Point | null): void {
		cancelAnimationFrame(this.#frame);
		this.#frame = 0;
		this.#at = at === null ? undefined : { point: at, ask };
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
		const control = controlAt(at.point);
		const last = this.#last;
		if (last === undefined || (last === null || control === null ? last !== control : !sameRect(last, control))) {
			this.#last = control;
			this.#report(at.ask, control);
		}
		this.#frame = requestAnimationFrame(() => this.#answer());
	}
}

/**
 * What a person clicks: such an element, or anything inside one, is a control. A role is any of the attribute's tokens
 * (the first the browser knows counts, which may be any of them).
 */
const INTERACTIVE = [
	":any-link",
	"button",
	"input",
	"textarea",
	"select",
	"summary",
	"label",
	// The roles a person clicks, also in a list moved through by keys (`tabindex="-1"` on all but one).
	'[role~="button"]',
	'[role~="link"]',
	'[role~="tab"]',
	'[role~="menuitem"]',
	'[role~="menuitemcheckbox"]',
	'[role~="menuitemradio"]',
	'[role~="option"]',
	'[role~="treeitem"]',
	'[role~="checkbox"]',
	'[role~="radio"]',
	'[role~="switch"]',
	'[role~="slider"]',
	'[role~="combobox"]',
	'[role~="textbox"]',
	'[role~="searchbox"]',
	'[role~="spinbutton"]',
	'[tabindex]:not([tabindex="-1"])',
	"iframe",
	"video",
	"audio",
].join(", ");

/**
 * The box of the control at `at`, or `null` for a point the window drags from: the control's box when it holds the
 * point, else the box of the element hit there; a 1 px box at the point when neither holds it (a transformed element)
 * or nothing is hit (the document's scrollbar).
 */
function controlAt(at: Point): Rect | null {
	const hit = hitAt(at);
	if (hit === null) return dot(at);
	const control = interactive(hit) ?? implicitSummary(hit) ?? editableRegion(hit) ?? marked(hit);
	if (control === null) return null;
	// The layout viewport without its scrollbars: what `elementFromPoint` hits.
	const root = document.documentElement;
	const viewport = { x: 0, y: 0, width: root.clientWidth, height: root.clientHeight };
	for (const element of [control, hit]) {
		const box = clipped(element.getBoundingClientRect(), viewport);
		if (box !== undefined && holds(box, at)) return box;
	}
	return dot(at);
}

/** A 1 px box at `at`. */
function dot(at: Point): Rect {
	return { x: Math.floor(at.x), y: Math.floor(at.y), width: 1, height: 1 };
}

/**
 * The element at `at`, looked for inside open shadow roots too (the document's hit is their host), descending only to
 * an element of the root looked in: for text slotted straight into a shadow root's element Chromium's
 * `elementFromPoint` gives the host, also the root's, and for text passed on through two slots the inner root's gives
 * the outer host (Astra, review rounds 6 and 7: going back there never ends). Then the root's topmost element there,
 * when it is the root's own.
 */
function hitAt(at: Point): Element | null {
	let hit = document.elementFromPoint(at.x, at.y);
	while (hit?.shadowRoot) {
		const root = hit.shadowRoot;
		let inner = root.elementFromPoint(at.x, at.y);
		if (inner?.getRootNode() !== root) {
			const top = root.elementsFromPoint(at.x, at.y)[0];
			inner = top?.getRootNode() === root ? top : null;
		}
		if (inner === null) break;
		hit = inner;
	}
	return hit;
}

/**
 * `element`'s parent in the flat tree, what a click on it reaches: the slot it is assigned to, else its parent, else
 * (at a shadow root) the root's host.
 */
function parentOf(element: Element): Element | null {
	if (element.assignedSlot !== null) return element.assignedSlot;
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
 * `hit` when it is a `<details>` with no `<summary>` of its own: the point is on the summary the browser draws for it,
 * whose click opens and closes it, or on its content (a control too: a missed drag at most).
 */
function implicitSummary(hit: Element): Element | null {
	return hit instanceof HTMLDetailsElement && hit.querySelector(":scope > summary") === null ? hit : null;
}

/**
 * The outermost of `hit` and its ancestors that `is` holds for, in an unbroken line from `hit`, or `null`: an editable
 * region is one control, not one per child.
 */
function outermost(hit: Element, is: (element: Element) => boolean): Element | null {
	return is(hit) ? widest(hit, is) : null;
}

/** The outermost of `element` (which `is` holds for) and its ancestors that `is` holds for, in an unbroken line. */
function widest(element: Element, is: (element: Element) => boolean): Element {
	let outer = element;
	for (let parent = parentOf(outer); parent !== null && is(parent); parent = parentOf(outer)) outer = parent;
	return outer;
}

/**
 * The editable region `hit` is in (`contenteditable`, any value but `false`, inherited), or `null`: looked for from the
 * nearest HTML element (an SVG or MathML element has no `isContentEditable`), its outermost editable ancestor.
 */
function editableRegion(hit: Element): Element | null {
	let html: Element | null = hit;
	while (html !== null && !(html instanceof HTMLElement)) html = parentOf(html);
	return html === null ? null : outermost(html, editable);
}

/** Whether a person edits `element`. */
function editable(element: Element): boolean {
	return element instanceof HTMLElement && element.isContentEditable;
}

/**
 * What `hit`'s mark makes of it (`--app-region` as it inherits it, read once): `null` in a region marked for dragging;
 * the outermost element marked `no-drag`; else `hit`, which the page has not marked (Opus and Astra, review round 10:
 * the mark read once a look, and only for a hit that is no control of its own).
 */
function marked(hit: Element): Element | null {
	switch (region(hit)) {
		case "drag":
			return null;
		case "no-drag":
			return widest(hit, noDrag);
		default:
			return hit;
	}
}

/** Whether `element` is marked `--app-region: no-drag`. */
function noDrag(element: Element): boolean {
	return region(element) === "no-drag";
}

/** `element`'s `--app-region`, as it inherits it: `drag`, `no-drag`, or none. */
function region(element: Element): string {
	return getComputedStyle(element).getPropertyValue("--app-region").trim();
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
