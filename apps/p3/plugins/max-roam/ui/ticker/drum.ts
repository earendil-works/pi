/*
 * The Ticker's drum, with iOS's picker physics (UIScrollView; Apple's "Designing Fluid Interfaces", WWDC 2018): it
 * follows the finger one to one. On release, the release velocity is projected to where iOS's deceleration would stop
 * it; the drum picks the item nearest that point and decays to it at the same rate, so the motion carries on from the
 * finger. A slow release settles quickly to the nearest item. Past the ends: the rubber band. Catching it stops it.
 *
 * It follows the newest item: a new one rolls in. While the reader scrolls it holds still, and once they have left it
 * alone for a few seconds it rolls to the newest item if new ones came in meanwhile. Positions are in items: 0 is the
 * oldest, `last` the newest.
 */

/** Height of an item (px), as `semantic.dimension.size.small`. */
export const FACE = 24;
/** Movement (px) before a press is a drag, not a tap. */
const SLOP = 6;
/** After the reader last scrolled, new items wait this long (ms) before the drum rolls to the newest. */
const IDLE = 4000;
/** iOS's normal deceleration: velocity is multiplied by this every millisecond. */
const DECELERATION = 0.998;
/** How far a release velocity (items per ms) carries: iOS's projection, v · d / (1 − d). */
const project = (velocity: number) => (velocity * DECELERATION) / (1 - DECELERATION);
/** A slow release or a short move (an item or less) settles faster: a crisp snap. */
const SNAP_DECELERATION = 0.986;
/** Velocity (items per ms) below which a release is a snap to the nearest item, not a fling. */
const FLING = 0.0015;
/** Samples of the finger in this window (ms) give the release velocity. */
const VELOCITY_WINDOW = 80;
/** The motion has ended within this distance (items). */
const REST = 0.004;
/** More items than this arriving at once are a catch-up (loading): the drum cuts to the newest, without rolling. */
const CATCH_UP = 2;
/** A turn of the mouse wheel (or a swipe on a trackpad) is over this long (ms) after its last event. */
const WHEEL_SETTLE = 90;
/** The drum goes after where the wheel has turned it to: each ms the way left shrinks by this. */
const WHEEL_FOLLOW = 0.98;
/** A turn of the wheel that moved at least this far (items) goes on to the next item, however short it was. */
const WHEEL_NUDGE = 0.05;
/** Pixels of wheel that turn the drum by one item. */
const WHEEL_ITEM = FACE * 2;
/** iOS's rubber band constant. */
const RUBBER_BAND = 0.55;

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

/** Past the ends, the drum gives less and less (iOS's rubber band, over one item). */
function band(position: number, last: number): number {
	const rubber = (over: number) => 1 - 1 / (over * RUBBER_BAND + 1);
	if (position < 0) {
		return -rubber(-position);
	}
	return position > last ? last + rubber(position - last) : position;
}

/**
 * How far (items) a wheel event turns the drum. A notch of a mouse wheel is one item, whatever distance the system
 * gives it; a wheel or trackpad that reports pixels turns it by those.
 */
function wheelMove(event: WheelEvent): number {
	const { deltaY } = event;
	// Pages, and lines (Firefox: three to a notch).
	if (event.deltaMode === 2) {
		return Math.sign(deltaY);
	}
	if (event.deltaMode === 1) {
		return Math.sign(deltaY) * Math.max(1, Math.round(Math.abs(deltaY) / 3));
	}
	// Chromium and Safari say a notch as a multiple of 120 beside the pixels.
	const notches = (event as WheelEvent & { wheelDeltaY?: number }).wheelDeltaY;
	if (notches && notches % 120 === 0 && Math.abs(deltaY) >= WHEEL_ITEM) {
		return (Math.sign(deltaY) * Math.abs(notches)) / 120;
	}
	return deltaY / WHEEL_ITEM;
}

/**
 * Wheel events closer together than this (ms) are one turn of the wheel (a flick of a trackpad and the momentum after
 * it come every frame; a mouse wheel's notches turned quickly, every few tens of ms).
 */
const WHEEL_GESTURE = 200;

/** The page's turn of the wheel: where it began, and when its last event came. Seen before any drum sees it. */
let wheelTurn: { start: EventTarget | null; last: number } | undefined;
if (typeof window !== "undefined")
	window.addEventListener(
		"wheel",
		(event) => {
			if (!wheelTurn || event.timeStamp - wheelTurn.last >= WHEEL_GESTURE)
				wheelTurn = { start: event.target, last: event.timeStamp };
			else wheelTurn.last = event.timeStamp;
		},
		{ capture: true, passive: true },
	);

/**
 * Whether the turn of the wheel `event` belongs to began outside `drum`: the page was scrolling and the drum came
 * under the pointer. That turn is the page's, in every browser (Chromium alone says so, by not letting it be
 * cancelled).
 */
function begunElsewhere(drum: Element): boolean {
	const start = wheelTurn?.start;
	return !(start instanceof Node && drum.contains(start));
}

/** A turn of the wheel in progress. */
interface Turn {
	/** The item it started from. */
	from: number;
	/** Where the wheel has turned the drum to; the drum goes after it. */
	target: number;
	/** How far the wheel has turned, ends of the drum aside. */
	moved: number;
	/** Whether events still come; after the last one the drum goes on to an item. */
	turning: boolean;
	/** When the drum last moved. */
	time: number;
}

interface Drag {
	y: number;
	start: number;
	moved: boolean;
	samples: { time: number; position: number }[];
}

export interface Drum {
	/** The newest item changed: follow it, or wait while the reader scrolls. */
	setLast: (last: number) => void;
	/** The item the drum rests nearest to. */
	index: () => number;
	/** Whether the reader moves the drum (a drag, the wheel, a key, and what that carries on to), not the drum itself. */
	byReader: () => boolean;
	/** Whether the press that ended in this click was a drag (then the click is not a tap). Resets it. */
	takeDragged: () => boolean;
	wheel: (event: WheelEvent) => void;
	pointerDown: (event: PointerEvent) => void;
	pointerMove: (event: PointerEvent) => void;
	pointerUp: (event: PointerEvent) => void;
	pointerCancel: () => void;
	/** The pointer's capture ended (it can without a pointerup, as Firefox and Safari do), or the window lost focus. */
	lostCapture: () => void;
	/** Moves one item towards the oldest (-1) or the newest (1). */
	step: (direction: -1 | 1) => void;
	destroy: () => void;
}

/** Creates a drum resting on item `initial`; `onMove` receives each new position. */
export function createDrum(initial: number, onMove: (position: number) => void): Drum {
	let at = initial;
	let last = initial;
	let pending = false;
	let touched = 0;
	let frame = 0;
	let idleTimer: ReturnType<typeof setTimeout> | undefined;
	let wheelTimer: ReturnType<typeof setTimeout> | undefined;
	let turn: Turn | undefined;
	let drag: Drag | undefined;
	let dragged = false;

	const place = (next: number) => {
		at = next;
		onMove(next);
	};

	/** Whatever else moves the drum ends a turn of the wheel. */
	const endTurn = () => {
		clearTimeout(wheelTimer);
		turn = undefined;
	};

	/**
	 * Goes after where the wheel has turned the drum to, frame by frame: wheel events come in steps and at their
	 * own pace, and the drum placed at each would move in jerks.
	 */
	const glide = () => {
		cancelAnimationFrame(frame);
		const tick = (now: number) => {
			if (!turn) {
				return;
			}
			const left = (turn.target - at) * WHEEL_FOLLOW ** Math.max(0, now - turn.time);
			turn.time = now;
			if (!turn.turning && Math.abs(left) < REST) {
				const { target } = turn;
				turn = undefined;
				place(target);
				return;
			}
			place(turn.target - left);
			frame = requestAnimationFrame(tick);
		};
		frame = requestAnimationFrame(tick);
	};

	/** Decays from where the drum is to item `target`: each ms the way left shrinks by `rate`. */
	const settle = (target: number, rate: number) => {
		endTurn();
		cancelAnimationFrame(frame);
		const from = at;
		let start = 0;
		const tick = (now: number) => {
			start ||= now;
			const left = (target - from) * rate ** (now - start);
			if (Math.abs(left) < REST) {
				place(target);
				return;
			}
			place(target - left);
			frame = requestAnimationFrame(tick);
		};
		frame = requestAnimationFrame(tick);
	};

	/** Rolls to the newest item: a crisp snap for one item, iOS's deceleration for a longer way. */
	const follow = () => {
		pending = false;
		cancelAnimationFrame(frame);
		const distance = Math.abs(last - at);
		if (distance <= REST) {
			return;
		}
		settle(last, distance <= 1 ? SNAP_DECELERATION : DECELERATION);
	};

	/** The reader touched the drum: hold still, and look again once they have left it alone for IDLE. */
	const interacted = () => {
		touched = Date.now();
		clearTimeout(idleTimer);
		const check = () => {
			if (drag) {
				idleTimer = setTimeout(check, IDLE);
				return;
			}
			if (pending) {
				follow();
			}
		};
		idleTimer = setTimeout(check, IDLE);
	};

	/** Released at `velocity` (items per ms): a fling goes where iOS would stop it, a slow release to the nearest item. */
	const release = (velocity: number) => {
		const fling = Math.abs(velocity) > FLING;
		const target = clamp(Math.round(at + (fling ? project(velocity) : 0)), 0, last);
		settle(target, fling && Math.abs(target - at) > 1 ? DECELERATION : SNAP_DECELERATION);
	};

	const handlers: Drum = {
		setLast: (next) => {
			const added = next - last;
			last = next;
			if (added === 0) {
				return;
			}
			if (drag || Date.now() - touched < IDLE) {
				pending = Math.round(at) !== last;
				return;
			}
			// Many items at once are a catch-up: straight to the newest, without spinning through them.
			if (added > CATCH_UP || added < 0) {
				endTurn();
				cancelAnimationFrame(frame);
				place(last);
				return;
			}
			follow();
		},
		index: () => clamp(Math.round(at), 0, last),
		byReader: () => drag !== undefined || Date.now() - touched < IDLE,
		takeDragged: () => {
			const was = dragged;
			dragged = false;
			return was;
		},
		// Like a scroll area inside the page that keeps its scrolling (`overscroll-behavior: contain`): a turn of the
		// wheel that begins on the drum is the drum's, also at its ends, where it turns nothing; the page scrolls only
		// for a turn that began elsewhere, or on a drum of one item, which cannot turn.
		wheel: (event) => {
			// The page scrolls already (the wheel began to turn outside the drum, which then came under the pointer):
			// that turn is the page's.
			if (
				(!turn?.turning &&
					(!event.cancelable ||
						(event.currentTarget instanceof Element && begunElsewhere(event.currentTarget)))) ||
				event.ctrlKey
			) {
				return;
			}
			const move = wheelMove(event);
			if (move === 0) {
				return;
			}
			if (!turn?.turning) {
				// From where the drum is going, when the last turn has not come to rest yet.
				const start = turn?.target ?? at;
				if ((move < 0 && start <= 0) || (move > 0 && start >= last)) {
					if (last > 0) {
						event.preventDefault();
					}
					return;
				}
				turn = { from: Math.round(start), target: start, moved: 0, turning: true, time: performance.now() };
				glide();
			}
			// A turn that reached the drum's end stays the drum's: the page does not take over halfway.
			event.preventDefault();
			interacted();
			turn.target = clamp(turn.target + move, 0, last);
			turn.moved += move;
			clearTimeout(wheelTimer);
			wheelTimer = setTimeout(() => {
				if (!turn) {
					return;
				}
				// To the nearest item; a short turn (a slow notch of a few pixels) still goes to the next one.
				let target = Math.round(turn.target);
				if (target === turn.from && Math.abs(turn.moved) >= WHEEL_NUDGE) {
					target += Math.sign(turn.moved);
				}
				turn.target = clamp(target, 0, last);
				turn.turning = false;
			}, WHEEL_SETTLE);
		},
		pointerDown: (event) => {
			if (event.currentTarget instanceof Element) {
				event.currentTarget.setPointerCapture(event.pointerId);
			}
			// Catching the drum stops it where it is, as a finger on iOS does.
			endTurn();
			cancelAnimationFrame(frame);
			dragged = false;
			drag = { y: event.clientY, start: at, moved: false, samples: [] };
			interacted();
		},
		pointerMove: (event) => {
			if (!drag) {
				return;
			}
			// A mouse whose button is no longer down was released where no pointerup reached the drum (outside the
			// window).
			if (event.pointerType === "mouse" && event.buttons === 0) {
				handlers.pointerUp(event);
				return;
			}
			const dy = event.clientY - drag.y;
			if (!drag.moved && Math.abs(dy) < SLOP) {
				return;
			}
			drag.moved = true;
			interacted();
			// One to one with the finger, in items.
			const raw = drag.start - dy / FACE;
			drag.samples.push({ time: event.timeStamp, position: raw });
			while (drag.samples.length > 2 && event.timeStamp - (drag.samples[0]?.time ?? 0) > VELOCITY_WINDOW) {
				drag.samples.shift();
			}
			place(band(raw, last));
		},
		pointerUp: (event) => {
			const done = drag;
			drag = undefined;
			if (!done) {
				return;
			}
			if (!done.moved) {
				// A tap while it moved only catches it: settle where it is.
				release(0);
				return;
			}
			dragged = true;
			const first = done.samples[0];
			const latest = done.samples.at(-1);
			// No move in the window before release: the finger was held still, no fling.
			const velocity =
				first && latest && latest.time > first.time && event.timeStamp - latest.time < VELOCITY_WINDOW
					? (latest.position - first.position) / (latest.time - first.time)
					: 0;
			release(velocity);
		},
		pointerCancel: () => {
			if (!drag) {
				return;
			}
			drag = undefined;
			release(0);
		},
		lostCapture: () => {
			// After a pointerup the drag is over already; otherwise this is the drag's end, and the drum must settle.
			if (!drag) {
				return;
			}
			dragged = drag.moved;
			drag = undefined;
			release(0);
		},
		step: (direction) => {
			interacted();
			settle(clamp(Math.round(at) + direction, 0, last), SNAP_DECELERATION);
		},
		destroy: () => {
			cancelAnimationFrame(frame);
			clearTimeout(idleTimer);
			clearTimeout(wheelTimer);
		},
	};
	return handlers;
}
