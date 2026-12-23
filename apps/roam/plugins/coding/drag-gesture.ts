// A one-finger drag along one axis that a gesture takes over from the page (the rail drawer's swipe),
// modeled on native drawers.
//
// One touch is either the page's (a scroll, a selection) or the gesture's, never both. The browser holds back the
// first moves of a touch (its touch slop) and then sends one cancelable touchmove; if nobody cancels it, the touch
// scrolls and every later touchmove is uncancelable. So the axis is decided on the first move far enough to measure
// (`DECIDE`): within `MAX_ANGLE` of the gesture's axis and accepted by the gesture (`take`: its direction, what is
// under the finger), the gesture owns the touch and cancels every move; otherwise the touch is the page's for good.
// That needs a non-passive touchmove listener; it returns at once for a touch that is no candidate. Pointer events
// cannot cancel a scroll, so they cannot guarantee this.
//
// On release it settles with the finger's velocity over `VELOCITY_WINDOW`, so a finger that rested has none. A second
// finger, `touchcancel`, the page hidden mid-drag (touchcancel may not come) and `cancel()` end it without a velocity:
// it settles back.

/** Movement (px) before the axis is decided, for browsers that report moves inside their touch slop. */
const DECIDE = 6;
/** Steepest angle (degrees from the gesture's axis) that still counts as the gesture. */
const MAX_ANGLE = 35;
/** Velocity is measured over this window (ms) before the release. */
const VELOCITY_WINDOW = 100;

/** px/ms: a release faster than this settles in the fling's direction whatever the position. */
export const FLING = 0.3;
/** The settle's easing (ease-out); its initial slope, so a settle starts at the finger's speed. */
export const SETTLE_EASING = "cubic-bezier(0.2, 0.8, 0.4, 1)";
const EASING_SLOPE = 4;
/** Settle durations (ms): a slow release takes up to `SLOWEST` for the whole distance, a fling at least `FASTEST`. */
const FASTEST = 120;
const SLOWEST = 320;

/**
 * How long a settle over `remaining` of `total` px takes, released at `toward` px/ms toward its destination: it
 * continues the finger's speed (capped); a slow or backward release takes a time in proportion to the distance.
 */
export function settleDuration(remaining: number, total: number, toward: number): number {
	const slow = FASTEST + (SLOWEST - FASTEST) * Math.min(1, remaining / Math.max(total, 1));
	return Math.round(toward > 0 ? Math.min(slow, Math.max(FASTEST, (EASING_SLOPE * remaining) / toward)) : slow);
}

/** A gesture `trackDrags` follows touches for; `C` what it keeps per touch. */
export type DragGesture<C> = {
	/** "x": a horizontal drag; "y": a vertical one. */
	readonly axis: "x" | "y";
	/** Whether a touch on `target` (at `touch`) may become this drag, and what it keeps of it; `undefined`: not. */
	begin(target: Element, touch: Touch): C | undefined;
	/**
	 * The axis is decided: `along` px so far, positive rightward or downward. True takes the touch (its moves are
	 * cancelled from now on); `cancelable` false: the browser scrolls it already (a touch that landed on a fling).
	 */
	take(context: C, along: number, cancelable: boolean): boolean;
	/** The finger moved: `along` px from where the drag was taken. */
	move(context: C, along: number): void;
	/** Released at `velocity` px/ms along the axis; `undefined`: ended otherwise (settle back). */
	end(context: C, velocity: number | undefined): void;
};

/** Follows touches for `gesture` until `stop`; `cancel` ends a drag under way without a velocity. */
export function trackDrags<C>(gesture: DragGesture<C>): { readonly stop: () => void; readonly cancel: () => void } {
	const along = (touch: Touch) => (gesture.axis === "x" ? touch.clientX : touch.clientY);
	let candidate: { id: number; x: number; y: number; context: C } | undefined;
	let drag: { id: number; from: number; samples: { at: number; t: number }[]; context: C } | undefined;

	// A touch stays on its first target even if a render removes it (the transcript replacing its loading
	// rows). Its moves and release then stop reaching the window. Listen on the target too, for this touch.
	let target: Element | undefined;
	const detached = (event: Event) => {
		if (target?.isConnected) return;
		// Element's event map doesn't name touch events. These listeners receive only the three below.
		if (event.type === "touchmove") move(event as TouchEvent);
		else end(event as TouchEvent);
	};
	const forget = () => {
		target?.removeEventListener("touchmove", detached, true);
		target?.removeEventListener("touchend", detached, true);
		target?.removeEventListener("touchcancel", detached, true);
		target = undefined;
		candidate = undefined;
		drag = undefined;
	};
	const cancel = () => {
		const current = drag;
		forget();
		if (current !== undefined) gesture.end(current.context, undefined);
	};
	const start = (event: TouchEvent) => {
		if (drag !== undefined || candidate !== undefined || event.touches.length > 1) {
			// A second finger: a pinch or an accidental touch, not a drag.
			cancel();
			return;
		}
		const touch = event.changedTouches[0];
		if (touch === undefined || !(event.target instanceof Element)) return;
		const context = gesture.begin(event.target, touch);
		if (context === undefined) return;
		candidate = { id: touch.identifier, x: touch.clientX, y: touch.clientY, context };
		target = event.target;
		target.addEventListener("touchmove", detached, blocking);
		target.addEventListener("touchend", detached, passive);
		target.addEventListener("touchcancel", detached, passive);
	};
	const move = (event: TouchEvent) => {
		const id = (drag ?? candidate)?.id;
		const touch = [...event.changedTouches].find((each) => each.identifier === id);
		if (touch === undefined) return;
		if (drag !== undefined) {
			if (event.cancelable) event.preventDefault();
			// The move is the gesture's, not the page's under it.
			event.stopPropagation();
			drag.samples.push({ at: along(touch), t: event.timeStamp });
			while (drag.samples.length > 2 && event.timeStamp - drag.samples[0]!.t > VELOCITY_WINDOW) drag.samples.shift();
			gesture.move(drag.context, along(touch) - drag.from);
			return;
		}
		const current = candidate!;
		const dx = touch.clientX - current.x;
		const dy = touch.clientY - current.y;
		if (Math.hypot(dx, dy) < DECIDE) return;
		const [primary, cross] = gesture.axis === "x" ? [dx, dy] : [dy, dx];
		if (Math.abs(cross) > Math.abs(primary) * Math.tan((MAX_ANGLE * Math.PI) / 180)) return forget();
		if (!gesture.take(current.context, primary, event.cancelable)) return forget();
		candidate = undefined;
		if (event.cancelable) event.preventDefault();
		event.stopPropagation();
		// Measured from here, so nothing jumps by the decision's distance.
		const from = along(touch);
		drag = { id: current.id, from, samples: [{ at: from, t: event.timeStamp }], context: current.context };
		gesture.move(current.context, 0);
	};
	const end = (event: TouchEvent) => {
		const id = (drag ?? candidate)?.id;
		if (![...event.changedTouches].some((touch) => touch.identifier === id)) return;
		const current = drag;
		forget();
		if (current === undefined) return;
		if (event.type === "touchcancel") return gesture.end(current.context, undefined);
		const recent = current.samples.filter((sample) => event.timeStamp - sample.t <= VELOCITY_WINDOW);
		const first = recent[0];
		const last = recent.at(-1);
		gesture.end(
			current.context,
			first !== undefined && last !== undefined && last.t > first.t ? (last.at - first.at) / (last.t - first.t) : 0,
		);
	};
	const hide = () => {
		if (document.visibilityState === "hidden") cancel();
	};

	const passive = { capture: true, passive: true };
	const blocking = { capture: true, passive: false };
	window.addEventListener("touchstart", start, passive);
	window.addEventListener("touchmove", move, blocking);
	window.addEventListener("touchend", end, passive);
	window.addEventListener("touchcancel", end, passive);
	document.addEventListener("visibilitychange", hide);
	return {
		stop: () => {
			forget();
			window.removeEventListener("touchstart", start, passive);
			window.removeEventListener("touchmove", move, blocking);
			window.removeEventListener("touchend", end, passive);
			window.removeEventListener("touchcancel", end, passive);
			document.removeEventListener("visibilitychange", hide);
		},
		cancel,
	};
}
