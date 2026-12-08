// The control under the app's pointer in the titlebar area (`spec/README.md`, "Capabilities", `pointer`): WebKit has
// no CSS `app-region` and the web view takes the top bar's clicks, so the page tells the app where the window drags.
// It drags only where the page marks it: what the page cannot see (a scrollbar, a resize handle) never loses a press.

import type { Point, Rect } from "./spec/schemas.ts";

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

	/**
	 * Answers the app when the control under its pointer changed, and looks again next frame: one hit test a frame
	 * catches whatever changes under a resting pointer (a `:hover`, the focus, a stylesheet, a transition) without
	 * following the page's own changes. Only a change in the frame before a press can lose that press to a drag.
	 */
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
 * (the first the browser knows counts, which may be any of them), in any ASCII case, as the browser reads it.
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
	'[role~="button" i]',
	'[role~="link" i]',
	'[role~="tab" i]',
	'[role~="menuitem" i]',
	'[role~="menuitemcheckbox" i]',
	'[role~="menuitemradio" i]',
	'[role~="option" i]',
	'[role~="treeitem" i]',
	'[role~="checkbox" i]',
	'[role~="radio" i]',
	'[role~="switch" i]',
	'[role~="slider" i]',
	'[role~="combobox" i]',
	'[role~="textbox" i]',
	'[role~="searchbox" i]',
	'[role~="spinbutton" i]',
	'[tabindex]:not([tabindex="-1"])',
	// An editable region: any value but `false` (`plaintext-only` among them); what is inside it inherits it.
	'[contenteditable]:not([contenteditable="false" i])',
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
	const hit = document.elementFromPoint(at.x, at.y);
	if (hit === null) return dot(at);
	const control = hit.closest(INTERACTIVE) ?? marked(hit);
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
 * What `hit`'s mark makes of it (`--app-region` as it inherits it, read once): `null` in a region marked for dragging;
 * the outermost element marked `no-drag`; else `hit`, which the page has not marked. Read only for a hit that is no
 * control of its own: a computed style each look costs.
 */
function marked(hit: Element): Element | null {
	switch (region(hit)) {
		case "drag":
			return null;
		case "no-drag": {
			// The outermost: a region marked `no-drag` is one control, not one per child.
			let outer = hit;
			while (outer.parentElement !== null && region(outer.parentElement) === "no-drag") outer = outer.parentElement;
			return outer;
		}
		default:
			return hit;
	}
}

/** `element`'s `--app-region`, as it inherits it: `drag`, `no-drag`, or none. */
function region(element: Element): string {
	return getComputedStyle(element).getPropertyValue("--app-region").trim();
}

/** Whether `a` and `b` are the same rectangle. */
function sameRect(a: Rect, b: Rect): boolean {
	return a.x === b.x && a.y === b.y && a.width === b.width && a.height === b.height;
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
