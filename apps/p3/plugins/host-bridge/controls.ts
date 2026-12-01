// The page's controls in the titlebar area, for the app to drag the window from the rest of it: WebKit has no CSS
// `app-region` and the web view takes the clicks in the top bar, so the page says where its controls are (ERNDL-1084,
// "Window dragging"). The Windows app uses the same report, though WebView2 can honour CSS `app-region`: one mechanism
// for every app. A control is an element under a point of the area that is interactive (a link, a button, a field, an
// element with a role a person clicks) or inside one, or the outermost element whose `--app-region` custom property is
// `no-drag` (the stand-in for CSS `app-region`, which WebKit does not parse).
//
// The area, as far as it is in the viewport, is sampled with `elementFromPoint` on a grid that includes both its edges:
// it needs nothing of the page's markup and finds what is on top. Each control is reported as its box clipped to the
// area, edges rounded outwards. A sample reads hundreds of points (a few ms), so it runs `SETTLE_MS` after the first
// of a burst of changes that can change what is under the area, and once a moving area came to rest:
// - a resize, a font loaded, a scroll of the page;
// - a scroll, or the end of a transition or an animation, of an element found under the area last time (or of one
//   holding it);
// - a mutation of such an element (or of one holding it), or one that removed it;
// - an element whose box meets the area once it was added or changed (an added element's controls included), or ended
//   a transition or an animation there (one that came in); for a wrapper of no box of its own (`display: contents`),
//   the boxes of the controls in it. Those boxes are read in the next animation frame, whose layout pays for them: a
//   mutation or an event never forces a layout of its own. Past `MAX_PENDING` elements waiting for that frame (frames
//   held back: a hidden window) the area is sampled instead, so the page keeps none of them, removed meanwhile, alive.
// A transcript streaming below the bar is none of these. With no titlebar area (full screen, the bar away) mutations
// are not looked at: nothing can be under it. The page's root and body are left out of what was found: they hold
// everything, and would make every change of the page one. Only a changed list is reported, and the list at each of the
// page's answers to the app (`report`). More than the app takes is reported as the whole area.

import { MAX_CONTROLS, type Rect, sameRect } from "./bridge.ts";

/** How long a sample waits after the first change that asked for it: changes in a burst share one sample. */
const SETTLE_MS = 100;

/** Most elements kept for the next frame to read their boxes: past it the area is sampled instead. */
const MAX_PENDING = 256;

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
	'[contenteditable=""]',
	'[contenteditable="true"]',
	'[tabindex]:not([tabindex="-1"])',
	"iframe",
	"video",
	"audio",
].join(", ");

/** Follows the controls under the titlebar area and reports each changed list to `report`; `stop` ends it. */
export class TitlebarControls {
	readonly #report: (controls: Rect[]) => void;
	readonly #mutations: MutationObserver;
	readonly #schedule = (): void => {
		this.#timer ??= setTimeout(() => this.#sample(), SETTLE_MS);
	};
	readonly #nearby = (event: Event): void => {
		if (event.target === document || (event.target instanceof Node && this.#touches(event.target))) this.#schedule();
	};
	readonly #ended = (event: Event): void => {
		if (!(event.target instanceof Element)) return;
		if (this.#touches(event.target)) {
			this.#schedule();
			return;
		}
		this.#changed.add(event.target);
		this.#awaitFrame();
	};
	#area: Rect | undefined;
	/** The elements found under the area by the last sample, the root and the body left out. */
	#found: readonly Element[] = [];
	/** The list reported last; none before the first. */
	#last: readonly Rect[] | undefined;
	#timer: ReturnType<typeof setTimeout> | undefined;
	/** Elements added, changed or come to rest since the last frame, whose boxes the next frame reads. */
	readonly #changed = new Set<Element>();
	#frame = 0;

	constructor(report: (controls: Rect[]) => void) {
		this.#report = report;
		this.#mutations = new MutationObserver((records) => this.#mutated(records));
		this.#mutations.observe(document.documentElement, {
			subtree: true,
			childList: true,
			characterData: true,
			attributes: true,
		});
		addEventListener("resize", this.#schedule);
		addEventListener("scroll", this.#nearby, { capture: true, passive: true });
		addEventListener("transitionend", this.#ended, true);
		addEventListener("animationend", this.#ended, true);
		document.fonts.addEventListener("loadingdone", this.#schedule);
	}

	/** The titlebar area is `area` now: sampled once it stopped moving (a window resized: once, after the last frame). */
	setArea(area: Rect): void {
		if (this.#area !== undefined && sameRect(this.#area, area)) return;
		this.#area = area;
		clearTimeout(this.#timer);
		this.#timer = undefined;
		this.#schedule();
	}

	/**
	 * Samples now and reports the list, changed or not (a sample waiting runs now): the page answers the app, which must
	 * have the controls first, with this answer's number.
	 */
	report(): void {
		clearTimeout(this.#timer);
		this.#last = undefined;
		this.#sample();
	}

	/** Stops following. */
	stop(): void {
		this.#mutations.disconnect();
		removeEventListener("resize", this.#schedule);
		removeEventListener("scroll", this.#nearby, { capture: true });
		removeEventListener("transitionend", this.#ended, true);
		removeEventListener("animationend", this.#ended, true);
		document.fonts.removeEventListener("loadingdone", this.#schedule);
		clearTimeout(this.#timer);
		this.#timer = undefined;
		cancelAnimationFrame(this.#frame);
		this.#frame = 0;
	}

	/** Whether `target` holds or is held by an element under the area: a change there can change the controls. */
	#touches(target: Node): boolean {
		return this.#found.some((element) => element.contains(target) || target.contains(element));
	}

	/** Whether there is no titlebar area: nothing is under it (read from the values, no layout). */
	#noArea(): boolean {
		return this.#area === undefined || this.#area.width <= 0 || this.#area.height <= 0;
	}

	/** Schedules a sample for `records` that can change the controls; elements they bring are checked next frame. */
	#mutated(records: readonly MutationRecord[]): void {
		// A sample asked for already sees them all.
		if (this.#timer !== undefined || this.#noArea()) return;
		if (this.#found.some((element) => !element.isConnected) || records.some((r) => this.#touches(r.target))) {
			this.#schedule();
			return;
		}
		for (const record of records) {
			if (record.type === "attributes" && record.target instanceof Element) this.#changed.add(record.target);
			for (const node of record.addedNodes) {
				if (!(node instanceof Element)) continue;
				this.#changed.add(node);
				for (const control of node.querySelectorAll(INTERACTIVE)) this.#changed.add(control);
			}
		}
		this.#awaitFrame();
	}

	/**
	 * Has the next frame read the boxes of the elements waiting (added, changed or come to rest); past `MAX_PENDING` of
	 * them, the area is sampled instead.
	 */
	#awaitFrame(): void {
		if (this.#changed.size > MAX_PENDING) {
			this.#changed.clear();
			this.#schedule();
		} else if (this.#changed.size > 0 && this.#frame === 0) {
			this.#frame = requestAnimationFrame(() => this.#checkChanged());
		}
	}

	/** Schedules a sample if an element added, changed or come to rest since the last frame meets the area. */
	#checkChanged(): void {
		this.#frame = 0;
		const area = this.#visibleArea();
		const changed = [...this.#changed];
		this.#changed.clear();
		if (area !== undefined && changed.some((element) => meets(element, area))) this.#schedule();
	}

	/** Samples the area and reports its controls when they changed. */
	#sample(): void {
		this.#timer = undefined;
		const area = this.#visibleArea();
		const hits = new Set<Element>();
		const controls = new Set<Element>();
		if (area !== undefined) {
			for (const y of steps(area.y, area.height)) {
				for (const x of steps(area.x, area.width)) {
					const hit = document.elementFromPoint(x, y);
					if (hit === null || hits.has(hit)) continue;
					hits.add(hit);
					const control = hit.closest(INTERACTIVE) ?? outermostNoDrag(hit);
					if (control !== null) controls.add(control);
				}
			}
		}
		hits.delete(document.documentElement);
		hits.delete(document.body);
		this.#found = [...hits];
		const rects: Rect[] = [];
		if (area !== undefined && controls.size > MAX_CONTROLS) rects.push(area);
		else if (area !== undefined) {
			for (const control of controls) {
				const rect = clipped(control.getBoundingClientRect(), area);
				if (rect !== undefined) rects.push(rect);
			}
		}
		const last = this.#last;
		if (last !== undefined && last.length === rects.length && last.every((r, i) => sameRect(r, rects[i]!))) return;
		this.#last = rects;
		this.#report(rects);
	}

	/** The area as far as it is in the viewport, or `undefined` when none of it is: a sample never leaves the page. */
	#visibleArea(): Rect | undefined {
		// The layout viewport without its scrollbars: what `elementFromPoint` can hit.
		const root = document.documentElement;
		const viewport = { x: 0, y: 0, width: root.clientWidth, height: root.clientHeight };
		return this.#area === undefined ? undefined : clipped(this.#area, viewport);
	}
}

/**
 * Whether `element`'s box meets `area`; for a wrapper of no box of its own (`display: contents`), whether the box of a
 * control in it does.
 */
function meets(element: Element, area: Rect): boolean {
	if (getComputedStyle(element).display === "contents") {
		return [...element.querySelectorAll(INTERACTIVE)].some((control) => meets(control, area));
	}
	return clipped(element.getBoundingClientRect(), area) !== undefined;
}

/** The grid's step: no control a person clicks is smaller. */
const STEP = 8;

/** Points from `start` across `length`, `STEP` apart, the first on the near edge and the last on the far one. */
function steps(start: number, length: number): number[] {
	const points: number[] = [];
	const end = start + length - 1;
	for (let at = start; at < end; at += STEP) points.push(at);
	points.push(end);
	return points;
}

/**
 * The outermost element marked `--app-region: no-drag` that holds `hit`, or `null`: the custom property inherits, so
 * a marked container is one control, not one per child the grid hits.
 */
function outermostNoDrag(hit: Element): Element | null {
	const marked = (element: Element) => getComputedStyle(element).getPropertyValue("--app-region").trim() === "no-drag";
	if (!marked(hit)) return null;
	let outer = hit;
	while (outer.parentElement !== null && marked(outer.parentElement)) outer = outer.parentElement;
	return outer;
}

/**
 * `box` clipped to `area`, or `undefined` when they do not meet; its edges rounded outwards to whole pixels (the app
 * compares the lists exactly, and a hole a fraction too large only gives the page a click).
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
