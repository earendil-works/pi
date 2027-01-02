// The reader's input on the list (`listenToReader`) and whether the reader moves the list right now:
// a finger or the mouse is down on it, or the
// scroll it started (a fling's momentum, a wheel's or a key's smooth scroll) still runs. Meanwhile the list writes no
// scroll position: iOS ignores a write under a finger and stops a fling's momentum on one, Safari's next scroll step
// undoes it (its scrolling thread goes on from the position it had: the rows jump by the write and back), and a write
// cancels a wheel's smooth scroll. Writes wait (`plain-list.tsx`) until the scroll settles.
//
// After the input ends a tail stays open while scroll events come: momentum sends scroll events but no touch events,
// so each one opens the tail again, which closes `SETTLE_MS` after the last one. The slow end of a fling can move less
// than a pixel per event: a tail whose list still moved since the last event stays open. A long task on the page (an
// earlier page's rows drawn) holds back the input and the scroll events of the gesture going on meanwhile, and a timer
// firing right after it would take a fling still going for one that ended: a timer or a frame held back that long
// waits again. On a slow device every frame can be that late: after a quiet second even slow frames count. Two frames
// without a scroll must still pass (a frame's scroll events are dispatched before its frame callbacks).
// A finger or the mouse lifted without a scroll since it went down (a tap: on a button, on the composer, its keyboard
// coming up next) settles at once: no momentum follows it, and the end it would hold back moves with the keyboard. A
// finger that moved is no tap, also with no scroll yet: a quick flick lifts before its first scroll event (iOS).
//
// In WebKit on iOS a finger that lands on a glide sends the page no event at all, nor when it moves or lifts: a glide it
// holds still looks like one that ran out. What tells them apart is `scrollend`, which waits for that finger to lift. So
// there (`tellsEnd`) the tail after a finger's scroll closes with `scrollend`, not with the quiet.

/** A scroll rests once no scroll event came for this many milliseconds (and two frames after them). */
export const SETTLE_MS = 150;

/** A tail's timer or frame this many milliseconds late was held back by a long task: it waits again. */
const HELD_BACK_MS = 50;

/** A tail that waits for `scrollend` closes without it after this many milliseconds with no scroll. */
const NO_END_MS = 5000;

/** After this long without input, a scroll or movement, late frames count too. */
const QUIET_MS = 1000;

/** The page's time: its next frame (a callback run then; its cancel), and the time now in milliseconds. */
export type GestureClock = {
	readonly frame: (callback: () => void) => () => void;
	readonly now: () => number;
};

/** What the tail waits on: the time since the last scroll, then the frames confirming it. */
type Tail =
	| { readonly kind: "timer"; readonly timer: ReturnType<typeof setTimeout> }
	| { readonly kind: "frames"; readonly cancel: () => void };

/** The reader's gesture on the list (see the file's head). */
export class ScrollGesture {
	#down = false;
	/** The list scrolled, or the finger moved, since the finger or the mouse went down. */
	#movedDown = false;
	/** The last press was a finger's that moved: scrolls after it are its glide's, or a finger's nobody heard. */
	#glides = false;
	#finger = false;
	/** The list scrolled since that press, and the browser hasn't said that it ended. */
	#scrolling = false;
	#tail: Tail | undefined;
	readonly #settled: () => void;
	readonly #moving: () => boolean;
	readonly #clock: GestureClock;
	readonly #tellsEnd: boolean;

	/**
	 * `settled`: the scroll ended, the list may write again; `moving`: whether it moved since the last scroll event;
	 * `clock`: the page's frames and time; `tellsEnd`: a finger's scroll is over only at its `scrollend` (`ended`).
	 */
	constructor(settled: () => void, moving: () => boolean, clock: GestureClock, tellsEnd: boolean) {
		this.#settled = settled;
		this.#moving = moving;
		this.#clock = clock;
		this.#tellsEnd = tellsEnd;
	}

	/** Whether the reader moves the list (writes wait). */
	get active(): boolean {
		return this.#down || this.#tail !== undefined;
	}

	/** Whether a finger or the mouse is down on the list. */
	get pressed(): boolean {
		return this.#down;
	}

	/**
	 * Whether the browser glides to a position of its own on the last input (`glide`). WebKit counts that position from
	 * the content's top, so rows coming or going above while it runs move the reader by their height.
	 */
	get gliding(): boolean {
		return this.#glides && this.active;
	}

	/** A finger or the mouse went down on the list. */
	press(): void {
		this.#close();
		this.#glides = false;
		this.#down = true;
		this.#movedDown = false;
		this.#finger = false;
		this.#scrolling = false;
	}

	/** The finger down moved: its lift may start a fling, also before the first scroll event. */
	dragged(): void {
		if (!this.#down) return;
		this.#movedDown = true;
		this.#finger = true;
	}

	/** It lifted: the momentum it started runs in the tail; a tap's settles at once. */
	lift(): void {
		if (!this.#down) return;
		this.#down = false;
		if (this.#movedDown) this.#open();
		else this.#settled();
	}

	/** A wheel step that moves the list by itself: its scroll runs in the tail. */
	wheel(): void {
		if (this.#down) return;
		this.#glides = false;
		this.#finger = false;
		this.#open();
	}

	/** A scrolling key, or a wheel step the browser makes smooth: a glide of the browser's own runs in the tail. */
	glide(): void {
		if (this.#down) return;
		this.#glides = true;
		this.#finger = false;
		this.#open();
	}

	/** A scroll event: momentum keeps an open tail open; one without input before it (the list's own write) opens none. */
	scrolled(): void {
		this.#scrolling = true;
		if (this.#down) this.#movedDown = true;
		if (this.#tail !== undefined) this.#open();
	}

	/** A scroll the list didn't write, where a finger on a glide goes unheard (WebKit): after a finger's it opens a tail. */
	unheard(): void {
		if (!this.#down && this.#finger) this.#open();
	}

	/** The browser's `scrollend`: a finger's scroll is over, its glide run out, an unheard finger that held it lifted. */
	ended(): void {
		if (!this.#scrolling) return;
		this.#scrolling = false;
		// With a finger down it is the end of the scroll before, or of a pause in this one.
		if (this.#down || !this.#finger || this.#tail === undefined) return;
		this.#close();
		// Two frames on: a write in the first ones after the lift was still undone once (iOS 27).
		const now = this.#clock.now();
		this.#confirm(2, now, now);
	}

	/**
	 * The scroll came back to rest at the list's top after its bounce (Safari's rubber band): over at once, unless a
	 * finger is down. Nothing moves the list after its bounce, and the tail would wait out timers a busy page delays.
	 */
	rested(): void {
		if (this.#down || this.#tail === undefined) return;
		this.#close();
		this.#settled();
	}

	/** The list is gone: nothing waits. */
	dispose(): void {
		this.#close();
		this.#down = false;
	}

	#open(quietSince?: number): void {
		this.#close();
		const now = this.#clock.now();
		const wait = this.#tellsEnd && this.#finger && this.#scrolling ? NO_END_MS : SETTLE_MS;
		const due = now + wait;
		this.#tail = { kind: "timer", timer: setTimeout(() => this.#confirm(2, due, quietSince ?? now), wait) };
	}

	/**
	 * No scroll came for a while (as of `due`): over once `frames` more frames passed without one and the list
	 * stands still. Only a retry for lateness keeps the quiet time so far.
	 */
	#confirm(frames: number, due: number, quietSince: number): void {
		const now = this.#clock.now();
		if (this.#moving()) {
			this.#open();
			return;
		}
		if (now - due > HELD_BACK_MS && now - quietSince < QUIET_MS) {
			this.#open(quietSince);
			return;
		}
		if (frames > 0) {
			this.#tail = { kind: "frames", cancel: this.#clock.frame(() => this.#confirm(frames - 1, now, quietSince)) };
			return;
		}
		this.#tail = undefined;
		if (!this.#down) this.#settled();
	}

	#close(): void {
		if (this.#tail?.kind === "timer") clearTimeout(this.#tail.timer);
		else if (this.#tail?.kind === "frames") this.#tail.cancel();
		this.#tail = undefined;
	}
}

/** Safari moves the list by each wheel event as it comes; other WebKit browsers (GNOME Web) glide to where it leads. */
const WHEEL_GLIDES = !/Mac OS X/.test(navigator.userAgent);

/** What the list does at the reader's input (`listenToReader`). */
export type ReaderInput = {
	/** A wheel, a press, a key or a finger down: the reader takes the list. */
	readonly started: () => void;
	/** That was a wheel or a key: the browser goes no further than where the end is now. */
	readonly stepped: () => void;
	/** A wheel turn or a finger's move: the reader moves the list. */
	readonly moved: () => void;
	/** The reader moves the list up, away from its end: heard before the scroll it makes. */
	readonly up: () => void;
	/** A finger or the mouse lifted. */
	readonly lifted: () => void;
};

/**
 * Hears the reader's input on `element` for `gesture` and tells `on` (passive listeners: scrolling never waits on
 * them); the returned function stops. A touch alone doesn't move the list up (a tap on a button at the end); a finger
 * moving down does.
 */
export function listenToReader(element: HTMLElement, gesture: ScrollGesture, on: ReaderInput): () => void {
	let touchY = 0;
	// The element a finger went down on: a row leaving the DOM under the finger takes the finger's events with it, the
	// lift too (it no longer reaches the list), so the lift is heard there as well.
	let touched: EventTarget | null = null;
	const untouch = () => {
		// The list's own listeners stay.
		if (touched !== element) {
			touched?.removeEventListener("touchend", lifted);
			touched?.removeEventListener("touchcancel", lifted);
		}
		touched = null;
	};
	function lifted(): void {
		untouch();
		gesture.lift();
		on.lifted();
	}
	const listeners: [string, (event: Event) => void][] = [
		[
			"wheel",
			(event) => {
				// A row took the wheel for itself (an activity line turns its steps): the list doesn't scroll.
				if (event.defaultPrevented) return;
				if (WHEEL_GLIDES) gesture.glide();
				else gesture.wheel();
				on.started();
				on.stepped();
				on.moved();
				if ((event as WheelEvent).deltaY < 0) on.up();
			},
		],
		[
			"pointerdown",
			(event) => {
				// Touches go by their touch events: a scrolling touch cancels its pointer.
				if ((event as PointerEvent).pointerType === "touch") return;
				gesture.press();
				on.started();
			},
		],
		[
			"keydown",
			() => {
				gesture.glide();
				on.started();
				on.stepped();
			},
		],
		[
			"touchstart",
			(event) => {
				gesture.press();
				touchY = fingerY(event) ?? 0;
				untouch();
				touched = event.target;
				if (touched !== element) {
					touched?.addEventListener("touchend", lifted, { passive: true });
					touched?.addEventListener("touchcancel", lifted, { passive: true });
				}
				on.started();
			},
		],
		[
			"touchmove",
			(event) => {
				on.moved();
				const y = fingerY(event);
				if (y === undefined) return;
				if (Math.abs(y - touchY) > 4) gesture.dragged();
				if (y > touchY + 4) on.up();
			},
		],
		["touchend", lifted],
		["touchcancel", lifted],
		["contextmenu", lifted],
	];
	for (const [type, listener] of listeners) element.addEventListener(type, listener, { passive: true });
	// The mouse can be released outside the list (dragging its scroll bar, a selection dragged past its edge), or its
	// release never come (a context menu opened, the window left mid-press).
	const released = (event: Event) => {
		if ((event as PointerEvent).pointerType !== "touch") lifted();
	};
	window.addEventListener("pointerup", released, { passive: true });
	window.addEventListener("pointercancel", released, { passive: true });
	window.addEventListener("blur", lifted, { passive: true });
	return () => {
		untouch();
		for (const [type, listener] of listeners) element.removeEventListener(type, listener);
		window.removeEventListener("pointerup", released);
		window.removeEventListener("pointercancel", released);
		window.removeEventListener("blur", lifted);
	};
}

/** The first finger's height of a touch event; none for an event without fingers (a synthetic one carries none). */
function fingerY(event: Event): number | undefined {
	// Feature detection: an event dispatched as a plain `Event` has no `touches`.
	return "touches" in event ? (event as TouchEvent).touches[0]?.clientY : undefined;
}
