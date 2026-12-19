// The phone's swipe that opens a drawer at the screen's inline start or end (`side`: the coding rail's at the start,
// a plugin's at the end; the drawer closes by its own swipe): a drag away from the drawer's edge, across the element
// the swipe starts in (`within`: the coding app's main area for the rail, the session's area for a drawer of its views). Settled open, it opens through the caller's sheet (`onOpen`) as its button does, so Back
// closes it as after the button. A drag ending in `touchcancel` (the system took the touch, the page hidden or
// navigating) puts it back at once, no frame drawn.
//
// The phone's form ending (a rotation, a resize past the phone's width) ends a swipe at whatever stage; the drawer then
// holds nothing open, its inline styles gone.
//
// Left to the page: a touch starting within `EDGE` of the drawer's edge of the screen (the phone's own back gesture
// starts at the edges), a drag toward that edge (the other drawer's swipe, if any), text fields, elements with `touch-action: none`, horizontal scrollers that can still scroll the way the
// finger pushes, and a drag while text is selected. A drag the browser scrolls anyway (one that interrupts a fling has
// no cancelable move) gives the touch up.

import {
	type RefCallback,
	type RefObject,
	useCallback,
	useEffect,
	useLayoutEffect,
	useMemo,
	useRef,
	useState,
} from "react";
import { FLING, SETTLE_EASING, settleDuration, trackDrags } from "./drag-gesture.ts";

/** Fields where a horizontal drag moves a caret, selects text or moves a slider. */
const OWN_DRAG = "input, textarea, select, [contenteditable=''], [contenteditable='true']";

/**
 * The width (px) at the screen's edges where the system's back gesture starts (Android's: about 24-40 dp, wider with
 * its sensitivity turned up; iOS's at the left edge): no swipe starts there.
 */
const EDGE = 48;

/** How far (px) a decided drag goes before the drawer shows: a short one the system takes never draws it. */
const SHOW = 24;

/** How long (ms) a settled-open drawer waits for its sheet to be open before handing back to its CSS anyway. */
const SHEET_WAIT = 1000;

/** One swipe: where it started, its direction, and the distance dragged. */
type Swipe = {
	readonly target: Element;
	readonly root: Element;
	/** The sign of a drag that opens the drawer, along the screen's x: 1 from a drawer at the left edge, -1 at the right. */
	readonly sign: 1 | -1;
	/** Captured without a cancelable move: a scroll of the page under it ends the drag. */
	uncancelable: boolean;
	/** Whether the drawer shows: the drag went `SHOW` past where it was taken. */
	shown: boolean;
	/** The distance (px) the drawer is dragged open: toward the inline end, past `SHOW`. */
	dragged: number;
};

/**
 * Whether a horizontal scroller between `target` and `root` can still scroll the way the finger pushes it (`towardEnd`:
 * toward the inline end).
 */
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

/** What a drawer's swipe gives its drawer: refs for the drawer's parts, and its state. */
export type DrawerSwipe = {
	/** Whether a swipe drags the drawer now: the drawer is open (drawn) meanwhile, the sheet not yet. */
	readonly swiping: boolean;
	/** On the drawer's popup and its backdrop, which the swipe paints where the finger is. */
	readonly popup: RefCallback<HTMLDivElement>;
	readonly backdrop: RefCallback<HTMLDivElement>;
};

/**
 * The swipe (see the file's head) opening a drawer at the screen's `side` from a drag starting `within` that element,
 * while `enabled` (a phone), never while its sheet is `open`; settled open, it calls `onOpen` (which opens the sheet).
 * One object while `swiping` stays.
 */
export function useDrawerSwipe({
	side,
	within: main,
	enabled,
	open,
	onOpen,
}: {
	readonly side: "start" | "end";
	readonly within: RefObject<HTMLElement | null>;
	readonly enabled: boolean;
	readonly open: boolean;
	readonly onOpen: () => void;
}): DrawerSwipe {
	const popup = useRef<HTMLDivElement>(null);
	const backdrop = useRef<HTMLDivElement>(null);
	const [swiping, setSwiping] = useState(false);
	// Read by the listeners, which live as long as `enabled` holds: the props of the last commit (set as it commits,
	// never during a render that may be thrown away).
	const latest = useRef({ open, onOpen });
	useLayoutEffect(() => {
		latest.current = { open, onOpen };
	});
	/** The swipe the drawer follows now, or the one settling. */
	const active = useRef<Swipe | undefined>(undefined);
	/** A settled-open drawer waiting for its sheet: hands back once it is open. */
	const waiting = useRef<(() => void) | undefined>(undefined);

	// The drawer attached during a swipe: painted where the finger is, before the browser draws it (else it shows open
	// for a frame); the backdrop attaches first.
	const popupRef = useCallback((element: HTMLDivElement | null) => {
		popup.current = element;
		paint(active.current, element, backdrop.current);
	}, []);
	const backdropRef = useCallback((element: HTMLDivElement | null) => {
		backdrop.current = element;
	}, []);

	// The drawer shown for a swipe (kept mounted, it was hidden, so a paint before measured nothing): painted where the
	// finger is before the browser draws it.
	useLayoutEffect(() => {
		if (swiping) paint(active.current, popup.current, backdrop.current);
	}, [swiping]);

	// The sheet open: a drawer settled open hands back to its CSS; one opened by ☰ drops what a swipe settled back left.
	useEffect(() => {
		if (!open) return;
		if (waiting.current !== undefined) {
			waiting.current();
			return;
		}
		if (active.current === undefined) unstyled(popup.current, backdrop.current);
	}, [open]);

	useEffect(() => {
		if (!enabled) return;
		let timer: ReturnType<typeof setTimeout> | undefined;
		/** A settle back under way: a navigation meanwhile ends it at once. */
		let closing = false;
		/** Ends the swipe: its timer, its wait for the sheet, the swipe itself. */
		const finish = () => {
			clearTimeout(timer);
			closing = false;
			waiting.current = undefined;
			active.current = undefined;
		};
		/** A drawer settled open: its inline styles go, it is its CSS's again (the sheet's open drawer). */
		const handBack = () => {
			finish();
			unstyled(popup.current, backdrop.current);
			setSwiping(false);
		};
		/**
		 * The drawer back where it was, at once: held out of sight until its next open (its CSS would draw it open for
		 * the frame before it is hidden).
		 */
		const putBack = () => {
			const sign = active.current?.sign ?? 1;
			finish();
			if (popup.current !== null) {
				popup.current.style.transition = "none";
				popup.current.style.transform = `translateX(${-102 * sign}%)`;
			}
			if (backdrop.current !== null) {
				backdrop.current.style.transition = "none";
				backdrop.current.style.opacity = "0";
			}
			setSwiping(false);
		};
		const settle = (swipe: Swipe, opened: boolean, velocity: number) => {
			const element = popup.current;
			if (element === null) return opened ? handBack() : putBack();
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
				closing = true;
				timer = setTimeout(putBack, duration);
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
				const rtl = getComputedStyle(root).direction === "rtl";
				const sign = rtl === (side === "start") ? -1 : 1;
				const fromEdge = sign === 1 ? touch.clientX : window.innerWidth - touch.clientX;
				if (fromEdge < EDGE) return undefined;
				return { target, root, sign, uncancelable: false, shown: false, dragged: 0 };
			},
			take: (swipe, along, cancelable) => {
				if (along * swipe.sign <= 0) return false;
				if (document.getSelection()?.isCollapsed === false) return false;
				if (scrollerTakes(swipe.target, swipe.root, side === "start")) return false;
				// Drop the keyboard (and its viewport resize) while the drawer covers the composer.
				if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
				swipe.uncancelable = !cancelable;
				active.current = swipe;
				return true;
			},
			move: (swipe, along) => {
				const past = along * swipe.sign - SHOW;
				if (!swipe.shown) {
					if (past <= 0) return;
					swipe.shown = true;
					setSwiping(true);
				}
				swipe.dragged = Math.max(0, past);
				paint(swipe, popup.current, backdrop.current);
			},
			end: (swipe, velocity) => {
				// Ended otherwise (the system took the touch, the page hidden), or before the drawer showed: back at once.
				if (velocity === undefined || !swipe.shown) return putBack();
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
		// A navigation (Back, a link) ends a drag, and a settle back, at once: the page under it is another.
		const navigated = () => {
			drags.cancel();
			if (closing) putBack();
		};
		const passive = { capture: true, passive: true };
		document.addEventListener("scroll", scrolled, passive);
		window.navigation.addEventListener("navigate", navigated);
		return () => {
			document.removeEventListener("scroll", scrolled, passive);
			window.navigation.removeEventListener("navigate", navigated);
			drags.stop();
			// Whatever stage the swipe was at (a drag, a settle either way): over, the drawer held open by nothing.
			finish();
			unstyled(popup.current, backdrop.current);
			setSwiping(false);
		};
	}, [enabled, side, main]);

	return useMemo(() => ({ swiping, popup: popupRef, backdrop: backdropRef }), [swiping, popupRef, backdropRef]);
}

/** The drawer's popup and backdrop as their CSS draws them: a swipe's inline styles gone. */
function unstyled(popup: HTMLElement | null, backdrop: HTMLElement | null): void {
	for (const element of [popup, backdrop]) {
		element?.style.removeProperty("transition");
		element?.style.removeProperty("transform");
		element?.style.removeProperty("opacity");
	}
}

/** Paints the drawer `swipe.dragged` px open; nothing while it is hidden or detached (showing it paints it then). */
function paint(swipe: Swipe | undefined, popup: HTMLElement | null, backdrop: HTMLElement | null): void {
	if (swipe === undefined || popup === null) return;
	const width = popup.getBoundingClientRect().width;
	// Hidden (closed, kept mounted): nothing to measure; painted once it shows.
	if (width === 0) return;
	const progress = Math.min(1, Math.max(0, swipe.dragged / width));
	popup.style.transition = "none";
	popup.style.transform = `translateX(${(progress - 1) * width * swipe.sign}px)`;
	if (backdrop !== null) {
		backdrop.style.transition = "none";
		backdrop.style.opacity = String(progress);
	}
}
