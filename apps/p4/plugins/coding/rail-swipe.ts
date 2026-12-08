// The phone's swipe that opens the rail drawer, p2's rules (`apps/p2/src/web/drawer-swipe.ts`, its opening half; the
// drawer closes by its own swipe, Elanor's `Drawer`): a drag toward the inline end anywhere on the main area drags the
// drawer open, following the finger 1:1; on release it settles by fling velocity, else by position (past half open),
// with a duration that continues the finger's speed (`drag-gesture.ts`). Settled open, it opens through the frame's
// sheet (`onOpen`, the ☰'s `sheet.open("rail")`), so Back closes it as after ☰; settled back, it goes. While the finger
// drags it the drawer is mounted (`swiping`) and moved by inline styles over its CSS; they go once it has settled.
//
// Left to the page: a touch starting within `EDGE` of the screen's inline start (the phone's own back gesture starts
// there, and the page gets its touch too), a touch outside the main area (an open sheet or dialog covers it: none
// starts there), text fields
// (the composer), elements with `touch-action: none`, horizontal scrollers that can still scroll the way the finger
// pushes (a code block scrolled away from its start), and a drag while text is selected. A drag the browser scrolls
// anyway (one that interrupts a fling has no cancelable move) gives the touch up and settles back.

import { type RefCallback, type RefObject, useCallback, useEffect, useRef, useState } from "react";
import { FLING, SETTLE_EASING, settleDuration, trackDrags } from "./drag-gesture.ts";

/** Fields where a horizontal drag moves a caret, selects text or moves a slider. */
const OWN_DRAG = "input, textarea, select, [contenteditable=''], [contenteditable='true']";

/** The width (px) at the screen's inline start where the system's back gesture starts: no swipe starts there. */
const EDGE = 32;

/** How long (ms) a settled-open drawer waits for its sheet to be open before handing back to its CSS anyway. */
const SHEET_WAIT = 1000;

/** One swipe: where it started, its direction, and the distance dragged. */
type Swipe = {
	readonly target: Element;
	readonly root: Element;
	/** 1 in LTR, -1 in RTL: the sign of a drag toward the inline end. */
	readonly sign: 1 | -1;
	/** Captured without a cancelable move: a scroll of the page under it ends the drag. */
	uncancelable: boolean;
	/** The distance (px) dragged toward the inline end, from where the drag was taken. */
	dragged: number;
};

/** Whether a horizontal scroller between `target` and `root` can still scroll the way the finger pushes it. */
function scrollerTakes(target: Element, root: Element, towardEnd: boolean): boolean {
	for (let element: Element | null = target; element !== null && element !== root; element = element.parentElement) {
		const room = element.scrollWidth - element.clientWidth;
		if (room < 1) continue;
		const overflow = getComputedStyle(element).overflowX;
		if (overflow !== "auto" && overflow !== "scroll") continue;
		// `scrollLeft` is 0 at the inline start in both directions (negative toward the end in RTL).
		const offset = Math.abs(element.scrollLeft);
		if (towardEnd ? offset > 0.5 : offset < room - 0.5) return true;
	}
	return false;
}

/** Whether `target` or an element above it handles its own drags (`touch-action: none`). */
function ownsDrags(target: Element): boolean {
	for (let element: Element | null = target; element !== null; element = element.parentElement)
		if (getComputedStyle(element).touchAction === "none") return true;
	return false;
}

/**
 * The swipe (see the file's head) while `enabled` (a phone), never while the drawer's sheet is `open`. `main` goes on
 * the main area, `popup` and `backdrop` (ref callbacks) on the drawer's; `swiping`: mount the drawer.
 */
export function useRailSwipe({
	enabled,
	open,
	onOpen,
}: {
	readonly enabled: boolean;
	readonly open: boolean;
	readonly onOpen: () => void;
}): {
	readonly swiping: boolean;
	readonly main: RefObject<HTMLElement | null>;
	readonly popup: RefCallback<HTMLDivElement>;
	readonly backdrop: RefCallback<HTMLDivElement>;
} {
	const main = useRef<HTMLElement>(null);
	const popup = useRef<HTMLDivElement>(null);
	const backdrop = useRef<HTMLDivElement>(null);
	const [swiping, setSwiping] = useState(false);
	// Read by the listeners, which live as long as `enabled` holds.
	const latest = useRef({ open, onOpen });
	latest.current = { open, onOpen };
	/** The swipe the drawer follows now, or the one settling. */
	const active = useRef<Swipe | undefined>(undefined);
	/** A settled-open drawer waiting for its sheet: hands back once it is open. */
	const waiting = useRef<(() => void) | undefined>(undefined);

	// The drawer mounted for a swipe: painted where the finger is as it attaches, before the browser draws it (else it
	// shows open for a frame); the backdrop attaches first.
	const popupRef = useCallback((element: HTMLDivElement | null) => {
		popup.current = element;
		paint(active.current, element, backdrop.current);
	}, []);
	const backdropRef = useCallback((element: HTMLDivElement | null) => {
		backdrop.current = element;
	}, []);

	// The sheet open: a drawer settled open hands back to its CSS.
	useEffect(() => {
		if (open) waiting.current?.();
	}, [open]);

	useEffect(() => {
		if (!enabled) return;
		let timer: ReturnType<typeof setTimeout> | undefined;
		/** Drops the inline styles and the swipe: the drawer is its CSS's again (or unmounts, settled back). */
		const handBack = () => {
			clearTimeout(timer);
			waiting.current = undefined;
			for (const element of [popup.current, backdrop.current]) {
				element?.style.removeProperty("transition");
				element?.style.removeProperty("transform");
				element?.style.removeProperty("opacity");
			}
			active.current = undefined;
			setSwiping(false);
		};
		const settle = (swipe: Swipe, opened: boolean, velocity: number) => {
			const element = popup.current;
			if (element === null) return handBack();
			const width = element.getBoundingClientRect().width;
			const progress = Math.min(1, Math.max(0, swipe.dragged / width));
			const remaining = Math.abs((opened ? 1 : 0) - progress) * width;
			const duration = settleDuration(remaining, width, opened ? velocity : -velocity);
			const transition = `transform ${duration}ms ${SETTLE_EASING}, opacity ${duration}ms ${SETTLE_EASING}`;
			element.style.transition = transition;
			element.style.transform = opened ? "translateX(0)" : `translateX(${-102 * swipe.sign}%)`;
			if (backdrop.current !== null) {
				backdrop.current.style.transition = transition;
				backdrop.current.style.opacity = opened ? "1" : "0";
			}
			if (!opened) {
				timer = setTimeout(handBack, duration);
				return;
			}
			latest.current.onOpen();
			timer = setTimeout(() => {
				if (latest.current.open) return handBack();
				// The sheet's push may land later (behind a close on its way): hand back then, or give up waiting.
				waiting.current = handBack;
				timer = setTimeout(handBack, SHEET_WAIT);
			}, duration);
		};
		const drags = trackDrags<Swipe>({
			axis: "x",
			begin: (target, touch) => {
				const root = main.current;
				if (root === null || active.current !== undefined || latest.current.open) return undefined;
				if (!root.contains(target) || target.closest(OWN_DRAG) !== null || ownsDrags(target)) return undefined;
				const sign = getComputedStyle(root).direction === "rtl" ? -1 : 1;
				const fromStart = sign === 1 ? touch.clientX : window.innerWidth - touch.clientX;
				if (fromStart < EDGE) return undefined;
				return { target, root, sign, uncancelable: false, dragged: 0 };
			},
			take: (swipe, along, cancelable) => {
				if (along * swipe.sign <= 0) return false;
				if (document.getSelection()?.isCollapsed === false) return false;
				if (scrollerTakes(swipe.target, swipe.root, true)) return false;
				// Drop the keyboard (and its viewport resize) while the drawer covers the composer.
				if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
				swipe.uncancelable = !cancelable;
				active.current = swipe;
				setSwiping(true);
				return true;
			},
			move: (swipe, along) => {
				swipe.dragged = along * swipe.sign;
				paint(swipe, popup.current, backdrop.current);
			},
			end: (swipe, velocity) => {
				if (velocity === undefined) return settle(swipe, false, 0);
				const toward = velocity * swipe.sign;
				const width = popup.current?.getBoundingClientRect().width;
				const opened = Math.abs(toward) > FLING ? toward > 0 : width !== undefined && swipe.dragged / width > 0.5;
				settle(swipe, opened, toward);
			},
		});
		// A drag the browser scrolls anyway (taken without a cancelable move) gives the touch up.
		const scrolled = (event: Event) => {
			const swipe = active.current;
			if (swipe?.uncancelable !== true || !(event.target instanceof Node) || !swipe.root.contains(event.target))
				return;
			drags.cancel();
		};
		const passive = { capture: true, passive: true };
		document.addEventListener("scroll", scrolled, passive);
		return () => {
			document.removeEventListener("scroll", scrolled, passive);
			drags.stop();
			clearTimeout(timer);
		};
	}, [enabled]);

	return { swiping, main, popup: popupRef, backdrop: backdropRef };
}

/** Paints the drawer `swipe.dragged` px open; nothing before it is mounted (its mount paints it then). */
function paint(swipe: Swipe | undefined, popup: HTMLElement | null, backdrop: HTMLElement | null): void {
	if (swipe === undefined || popup === null) return;
	const width = popup.getBoundingClientRect().width;
	const progress = Math.min(1, Math.max(0, swipe.dragged / width));
	popup.style.transition = "none";
	popup.style.transform = `translateX(${(progress - 1) * width * swipe.sign}px)`;
	if (backdrop !== null) {
		backdrop.style.transition = "none";
		backdrop.style.opacity = String(progress);
	}
}
