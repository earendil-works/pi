// Whether the reader moves the list right now (p2's `scroll-gesture.ts`): a finger or the mouse is down on it, or the
// scroll it started (a fling's momentum, a wheel's or a key's smooth scroll) still runs. Meanwhile the list writes no
// scroll position: iOS ignores a write under a finger and stops a fling's momentum on one, Safari's next scroll step
// undoes it (its scrolling thread goes on from the position it had: the rows jump by the write and back), and a write
// cancels a wheel's smooth scroll. Corrections wait (`virtual-list.tsx`) until the scroll settles.
//
// After the input ends a tail stays open while scroll events come: momentum sends scroll events but no touch events,
// so each one opens the tail again, which closes `SETTLE_MS` after the last one. The slow end of a fling can move less
// than a pixel per event: a tail whose list still moved since the last event stays open. A long task on the page (an
// earlier page's rows drawn) holds back the input and the scroll events of the gesture going on meanwhile, and a timer
// firing right after it would take a fling still going for one that ended: a timer or a frame held back that long
// waits again, and a tail is over only once two frames passed after it with no scroll (a frame's scroll events are
// dispatched before its frame callbacks).
// A finger or the mouse lifted without a scroll since it went down (a tap: on a button, on the composer, its keyboard
// coming up next) settles at once: no momentum follows it, and the end it would hold back moves with the keyboard.

/** A scroll rests once no scroll event came for this many milliseconds (and two frames after them). */
export const SETTLE_MS = 150;

/** A tail's timer or frame this many milliseconds late was held back by a long task: it waits again. */
const HELD_BACK_MS = 50;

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
	/** The list scrolled since the finger or the mouse went down. */
	#scrolledDown = false;
	#tail: Tail | undefined;
	readonly #settled: () => void;
	readonly #moving: () => boolean;
	readonly #clock: GestureClock;

	/**
	 * `settled`: the scroll ended, the list may write again; `moving`: whether it moved since the last scroll event;
	 * `clock`: the page's frames and time.
	 */
	constructor(settled: () => void, moving: () => boolean, clock: GestureClock) {
		this.#settled = settled;
		this.#moving = moving;
		this.#clock = clock;
	}

	/** Whether the reader moves the list (writes wait). */
	get active(): boolean {
		return this.#down || this.#tail !== undefined;
	}

	/** Whether a finger or the mouse is down on the list. */
	get pressed(): boolean {
		return this.#down;
	}

	/** A finger or the mouse went down on the list. */
	press(): void {
		this.#close();
		this.#down = true;
		this.#scrolledDown = false;
	}

	/** It lifted: the momentum it started runs in the tail; a tap's settles at once. */
	lift(): void {
		if (!this.#down) return;
		this.#down = false;
		if (this.#scrolledDown) this.#open();
		else this.#settled();
	}

	/** A wheel step or a scrolling key: its scroll runs in the tail. */
	wheel(): void {
		if (!this.#down) this.#open();
	}

	/** A scroll event: momentum keeps an open tail open; one without input before it (the list's own write) opens none. */
	scrolled(): void {
		if (this.#down) this.#scrolledDown = true;
		if (this.#tail !== undefined) this.#open();
	}

	/** The list is gone: nothing waits. */
	dispose(): void {
		this.#close();
		this.#down = false;
	}

	#open(): void {
		this.#close();
		const due = this.#clock.now() + SETTLE_MS;
		this.#tail = { kind: "timer", timer: setTimeout(() => this.#confirm(2, due), SETTLE_MS) };
	}

	/**
	 * No scroll came for a while (as of `due`): over once `frames` more frames passed without one, none of them held
	 * back, and the list stands still.
	 */
	#confirm(frames: number, due: number): void {
		const now = this.#clock.now();
		if (now - due > HELD_BACK_MS || this.#moving()) {
			this.#open();
			return;
		}
		if (frames > 0) {
			this.#tail = { kind: "frames", cancel: this.#clock.frame(() => this.#confirm(frames - 1, now)) };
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
