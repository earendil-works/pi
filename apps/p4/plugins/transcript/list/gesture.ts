// Whether the reader moves the list right now (p2's `scroll-gesture.ts`): a finger or the mouse is down on it, or the
// scroll it started (a fling's momentum, a wheel's or a key's smooth scroll) still runs. Meanwhile the list writes no
// scroll position: iOS ignores a write under a finger and stops a fling's momentum on one, Safari's next scroll step
// undoes it, and a write cancels a wheel's smooth scroll. Corrections wait, held as a transform of the rows, until the
// scroll settles.
//
// After the input ends a tail stays open while scroll events come: momentum sends scroll events but no touch events,
// so each one opens the tail again, which closes `SETTLE_MS` after the last one. The slow end of a fling can move less
// than a pixel per event: a tail whose list still moved since the last event stays open. A finger or the mouse lifted
// without a scroll since it went down (a tap: on a button, on the composer, its keyboard coming up next) settles at
// once: no momentum follows it, and the end it would hold back moves with the keyboard.

/** A scroll rests once no scroll event came for this many milliseconds. */
export const SETTLE_MS = 150;

/** The reader's gesture on the list (see the file's head). */
export class ScrollGesture {
	#down = false;
	/** The list scrolled since the finger or the mouse went down. */
	#scrolledDown = false;
	#tail: ReturnType<typeof setTimeout> | undefined;
	readonly #settled: () => void;
	readonly #moving: () => boolean;

	/** `settled`: the scroll ended, the list may write again; `moving`: whether it moved since the last scroll event. */
	constructor(settled: () => void, moving: () => boolean) {
		this.#settled = settled;
		this.#moving = moving;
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
		this.#tail = setTimeout(() => {
			this.#tail = undefined;
			if (this.#moving()) {
				this.#open();
				return;
			}
			if (!this.#down) this.#settled();
		}, SETTLE_MS);
	}

	#close(): void {
		if (this.#tail !== undefined) clearTimeout(this.#tail);
		this.#tail = undefined;
	}
}
