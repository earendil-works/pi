// Swiping between views where they show one at a time: a finger moving sideways over the view in use takes it along,
// the view beside it comes in from that side, and let go the two settle by how far and how fast they were moved. Beyond
// the first view a swipe back may go somewhere else (`back`), and the whole screen goes along (`screen`); beyond the
// last one the view gives a little and comes back. Vertical drags (scrolling) and drags of things that take the finger
// themselves (a wheel, a text field) are left alone.

import { tokenTime } from "../utils/motion.ts";

/** A finger that moves this far (px) shows which way it goes. */
const DECIDE = 10;
/** Sideways means more sideways than up or down, by this factor. */
const SIDEWAYS = 1.2;
/** Let go after this share of the width, the swipe goes through; or faster than `FLING` (px per ms). */
const THROUGH = 0.3;
const FLING = 0.4;
/** Samples of the finger in this window (ms) give the speed it lets go with. */
const VELOCITY_WINDOW = 80;
/** How the views settle: Elanor's `movement.navigation`; `settleTime` its duration in ms, for what waits for it. */
const SETTLE = "var(--semantic-transition-movement-navigation)";
const settleTime = (): number => tokenTime("--semantic-transition-movement-navigation-duration");
/** Where there is nothing to go to, the view moves this share of the finger's way. */
const RESISTANCE = 0.25;

export interface SwipeTarget {
	/** The element the views are in, and the view in use and its neighbours (elements, or none). */
	readonly container: HTMLElement;
	readonly current: () => HTMLElement | undefined;
	readonly previous: () => HTMLElement | undefined;
	readonly next: () => HTMLElement | undefined;
	/** Shows the view before (-1) or after (1): as the finger lets go, while the two views settle. */
	readonly go: (direction: -1 | 1) => void;
	/** Where a swipe back from the first view goes, if anywhere. */
	readonly back?: (() => void) | undefined;
	/**
	 * What a swipe back (`back`) takes along: the whole screen the views are in, which goes, not just the view. It
	 * has `data-back-peek` while it is moved, for what it leaves to show (the screen it goes back to, beneath it). It
	 * goes as far as leaves its `--back-rest` (a length, CSS) in view at the end, where the page keeps it; all the way
	 * without one.
	 */
	readonly screen?: (() => HTMLElement | undefined) | undefined;
	/**
	 * How far the swipe has gone towards the view after (positive) or before (negative), as a share of the width:
	 * for what follows it (the tab row's mark). 0: back where it was (`animate`: on its way there, as the views).
	 */
	readonly progress?: ((share: number, animate: boolean) => void) | undefined;
}

/** Whether a touch on `element` is for something that takes the finger itself. */
function takesTheFinger(element: Element | null, container: HTMLElement): boolean {
	for (let node = element; node && node !== container; node = node.parentElement) {
		if (node.matches("textarea, input, select, [contenteditable=''], [contenteditable='true'], [role='slider']"))
			return true;
		const action = getComputedStyle(node).touchAction;
		if (action === "none" || action === "pan-y") return true;
	}
	return false;
}

/**
 * Whether a sideways drag from `element` by `dx` scrolls something in the view (a wide table, a code block) rather
 * than the views: a box around it that scrolls sideways and has room left that way.
 */
function scrollsSideways(element: Element | null, container: HTMLElement, dx: number): boolean {
	for (let node = element; node && node !== container; node = node.parentElement) {
		if (node.scrollWidth <= node.clientWidth + 1) continue;
		const overflow = getComputedStyle(node).overflowX;
		if (overflow !== "auto" && overflow !== "scroll") continue;
		if (dx < 0 ? node.scrollLeft + node.clientWidth < node.scrollWidth - 1 : node.scrollLeft > 0) return true;
	}
	return false;
}

const reducedMotion = (): boolean => matchMedia("(prefers-reduced-motion: reduce)").matches;

/** Lets the views in `target.container` be swiped between. Returns what ends it. */
export function swipeViews(target: SwipeTarget): { stop: () => void } {
	const { container } = target;
	let start: { x: number; y: number } | undefined;
	/** What the finger landed on. */
	let origin: Element | null = null;
	let axis: "x" | "y" | undefined;
	let samples: { time: number; x: number }[] = [];
	/** The elements moved by this swipe, to be cleared. */
	let moved: HTMLElement[] = [];
	let settling = false;

	const width = (): number => container.getBoundingClientRect().width || 1;
	/** How much of the screen stays in view once it went back (`--back-rest`), px. */
	const rest = (screen: HTMLElement): number => {
		const probe = document.createElement("div");
		probe.style.cssText = "position:absolute;visibility:hidden;inline-size:var(--back-rest, 0px)";
		screen.append(probe);
		const value = probe.getBoundingClientRect().width;
		probe.remove();
		return value;
	};
	const place = (element: HTMLElement | undefined, x: number, animate: boolean): void => {
		if (!element) return;
		element.style.transition = animate && !reducedMotion() ? `transform ${SETTLE}` : "none";
		element.style.transform = `translateX(${x}px)`;
		if (!moved.includes(element)) moved.push(element);
	};
	/**
	 * The screen going back (`screen`), at `x`: also how far it is towards where it rests (`--park`, 0 to 1, on the
	 * screen's parent, which the page's look of it and around it follows: rounded corners, a hairline, a dim, the
	 * strip under the status bar), in the same time and on the same curve.
	 */
	const placeScreen = (screen: HTMLElement, x: number, animate: boolean): void => {
		place(screen, x, animate);
		const around = screen.parentElement;
		if (!around) return;
		const way = Math.max(1, width() - rest(screen));
		around.style.transition = animate && !reducedMotion() ? `--park ${SETTLE}` : "none";
		around.style.setProperty("--park", String(Math.min(Math.max(x / way, 0), 1)));
		if (!parked.includes(around)) parked.push(around);
	};
	/** The parents `--park` was written on, to be cleared. */
	let parked: HTMLElement[] = [];
	/** A neighbour shows while it is swiped in (it is unseen otherwise); the screen, what is beneath it. */
	const peek = (element: HTMLElement | undefined, name: "peek" | "backPeek" = "peek"): void => {
		if (!element) return;
		element.dataset[name] = "";
		if (!moved.includes(element)) moved.push(element);
	};
	const clear = (): void => {
		for (const element of moved) {
			element.style.transition = "";
			element.style.transform = "";
			delete element.dataset.peek;
			delete element.dataset.backPeek;
		}
		for (const element of parked) {
			element.style.transition = "";
			element.style.removeProperty("--park");
		}
		parked = [];
		moved = [];
		settling = false;
	};
	/** Where the swipe stands, for the finger `dx` px from where it began. */
	const follow = (dx: number): void => {
		const current = target.current();
		const neighbour = dx > 0 ? target.previous() : target.next();
		const w = width();
		// Back from the first view: the whole screen goes, with the view in it.
		const screen = target.back ? target.screen?.() : undefined;
		if (screen) {
			const backing = dx > 0 && !neighbour;
			if (backing) {
				place(current, 0, false);
				peek(screen, "backPeek");
				placeScreen(screen, dx, false);
				target.progress?.(0, false);
				return;
			}
			if (moved.includes(screen)) {
				delete screen.dataset.backPeek;
				screen.style.transform = "";
				screen.parentElement?.style.removeProperty("--park");
			}
		}
		const away = !neighbour && !(dx > 0 && target.back);
		const x = away ? dx * RESISTANCE : dx;
		place(current, x, false);
		const other = dx > 0 ? target.next() : target.previous();
		if (other) {
			delete other.dataset.peek;
			other.style.transform = "";
		}
		if (neighbour) {
			peek(neighbour);
			place(neighbour, x + (dx > 0 ? -w : w), false);
		}
		target.progress?.(neighbour ? Math.min(Math.max(-x / w, -1), 1) : 0, false);
	};
	const begin = (event: TouchEvent): void => {
		if (settling || event.touches.length !== 1) return;
		const touch = event.touches[0];
		if (!touch || takesTheFinger(event.target as Element | null, container)) return;
		start = { x: touch.clientX, y: touch.clientY };
		origin = event.target as Element | null;
		axis = undefined;
		samples = [{ time: event.timeStamp, x: touch.clientX }];
	};
	const move = (event: TouchEvent): void => {
		const touch = event.touches[0];
		if (!start || !touch || event.touches.length !== 1) return;
		const dx = touch.clientX - start.x;
		const dy = touch.clientY - start.y;
		if (axis === undefined) {
			if (Math.hypot(dx, dy) < DECIDE) return;
			axis = Math.abs(dx) > Math.abs(dy) * SIDEWAYS ? "x" : "y";
			// Sideways in something that scrolls that way: it scrolls, the views stay.
			if (axis === "x" && scrollsSideways(origin, container, dx)) {
				start = undefined;
				return;
			}
		}
		if (axis !== "x") return;
		// Sideways: the page does not scroll as well.
		if (event.cancelable) event.preventDefault();
		samples.push({ time: event.timeStamp, x: touch.clientX });
		while (samples.length > 2 && event.timeStamp - (samples[0]?.time ?? 0) > VELOCITY_WINDOW) samples.shift();
		follow(dx);
	};
	const end = (event: TouchEvent): void => {
		if (!start || event.touches.length > 0) return;
		const from = start;
		start = undefined;
		if (axis !== "x") return;
		const last = event.changedTouches[0];
		const dx = (last?.clientX ?? from.x) - from.x;
		const first = samples[0];
		const latest = samples.at(-1);
		const velocity =
			first && latest && latest.time > first.time && event.timeStamp - latest.time < VELOCITY_WINDOW
				? (latest.x - first.x) / (latest.time - first.time)
				: 0;
		const w = width();
		const direction: -1 | 1 = dx > 0 ? -1 : 1;
		const neighbour = direction === -1 ? target.previous() : target.next();
		const back = direction === -1 && !neighbour ? target.back : undefined;
		const through =
			(neighbour || back) &&
			(Math.abs(dx) > w * THROUGH || (Math.abs(velocity) > FLING && Math.sign(velocity) === Math.sign(dx)));
		const current = target.current();
		const screen = back ? target.screen?.() : undefined;
		if (screen) {
			// The whole screen goes, or comes back.
			if (through) settling = true;
			placeScreen(screen, through ? w - rest(screen) : 0, true);
			window.setTimeout(
				() => {
					if (through) back?.();
					clear();
				},
				reducedMotion() ? 0 : settleTime(),
			);
			return;
		}
		if (!through) {
			// Back to where it was.
			target.progress?.(0, true);
			place(current, 0, true);
			if (neighbour) place(neighbour, direction === -1 ? -w : w, true);
			window.setTimeout(clear, reducedMotion() ? 0 : settleTime());
			return;
		}
		settling = true;
		place(current, direction === -1 ? w : -w, true);
		if (neighbour) {
			place(neighbour, 0, true);
			// The view swiped to is the one in use from the moment the finger lets go, and its tab with it: the one
			// leaving stays drawn on its way out.
			peek(current);
			target.go(direction);
		}
		window.setTimeout(
			() => {
				if (back) back();
				clear();
			},
			reducedMotion() ? 0 : settleTime(),
		);
	};
	const cancel = (): void => {
		if (start && axis === "x") {
			place(target.current(), 0, true);
			const screen = target.screen?.();
			if (screen && moved.includes(screen)) placeScreen(screen, 0, true);
			window.setTimeout(clear, reducedMotion() ? 0 : settleTime());
		}
		start = undefined;
	};
	container.addEventListener("touchstart", begin, { passive: true });
	container.addEventListener("touchmove", move, { passive: false });
	container.addEventListener("touchend", end, { passive: true });
	container.addEventListener("touchcancel", cancel, { passive: true });
	return {
		stop: () => {
			clear();
			container.removeEventListener("touchstart", begin);
			container.removeEventListener("touchmove", move);
			container.removeEventListener("touchend", end);
			container.removeEventListener("touchcancel", cancel);
		},
	};
}
