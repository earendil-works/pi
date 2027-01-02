// The wheel held by the page, for any scroller (Safari on a Mac and the Mac app). Safari scrolls on a thread of its own and shows what
// it has, painted or not: in a hard throw that is the bare ground. Here the page takes the wheel's events, its glide's too, as macOS
// makes those itself, and moves the list in the frame that paints it: what isn't painted can't be scrolled to. A busy page makes
// the list stand still for that long instead.
//
// A list with listeners of its own on the wheel keeps them: this one hears last, on the window, so they see an event nobody has
// prevented yet. A turn begun on the list stays the list's until it rests, whatever comes up under the pointer (a
// tooltip). The listener is there for good: one more or less has WebKit look at the whole page anew.

/** What the wheel needs of a list. Positions are the list's own, as `at` counts them. */
export type Wheeled = {
	/** Where the list is, and how far it goes now: read anew for each step, as rows come and the list may turn. */
	at(): number;
	range(): readonly [start: number, end: number];
	/** Goes to `at` in this frame: what is there is drawn first, then the position written. */
	go(at: number): void;
	/** Rows are pulled `by` px past an end (below 0: past the start), 0 once they're back. Left out: an end is an end. */
	pull?(by: number): void;
	/** An event of a held turn came in: whatever else moves the list gives way. */
	taken?(): void;
};

/** A turn of the wheel is one until it rests this long. */
const TURN_MS = 200;
/** What comes in steps of at least this, further apart than that, is a wheel with notches: its way is taken over some frames. */
const NOTCH = 4;
const NOTCH_MS = 30;
const NOTCH_SHARE = 0.35;
/** No step for this long: the next event takes its own at once. */
const IDLE_MS = 34;
/** How far rows can be pulled past an end, in px; how much of the way they give at first; and how much of it a frame leaves. */
const OVER = 90;
const PULL = 0.35;
const BACK = 0.86;

/** Holds the wheel over `scroller` for `list`; `stop` gives it back, `cancel` drops the way not yet gone (a button to the end, Back). */
export class HeldWheel {
	readonly #scroller: HTMLElement;
	readonly #list: Wheeled;
	#turn = { at: Number.NEGATIVE_INFINITY, held: false };
	#notched = false;
	/** The way not yet gone, and the place it has led to: browsers round what is written. */
	#pending = 0;
	#exact = 0;
	#over = 0;
	#frame = 0;
	#stepped = Number.NEGATIVE_INFINITY;

	constructor(scroller: HTMLElement, list: Wheeled) {
		this.#scroller = scroller;
		this.#list = list;
		window.addEventListener("wheel", this.#onWheel, { passive: false });
	}

	stop(): void {
		window.removeEventListener("wheel", this.#onWheel);
		this.cancel();
	}

	cancel(): void {
		cancelAnimationFrame(this.#frame);
		this.#frame = 0;
		this.#pending = 0;
		if (this.#over !== 0) this.#list.pull?.(0);
		this.#over = 0;
	}

	/** Whether a turn of the wheel, or what is left of it, moves the list. */
	get moving(): boolean {
		return this.#frame !== 0;
	}

	readonly #onWheel = (event: WheelEvent): void => {
		// A pinch, one somebody in the list took, or a turn the browser scrolls by itself already.
		if (event.ctrlKey || event.defaultPrevented || !event.cancelable) return;
		const gap = event.timeStamp - this.#turn.at;
		if (gap > TURN_MS) {
			this.#turn.held = false;
			if (!this.#scroller.contains(event.target as Node | null)) return;
			this.#turn.held = Math.abs(event.deltaY) >= Math.abs(event.deltaX) && !scrollsItself(event, this.#scroller);
			this.#notched = Math.abs(event.deltaY) >= NOTCH;
		} else if (gap < NOTCH_MS) this.#notched = false;
		this.#turn.at = event.timeStamp;
		if (!this.#turn.held) return;
		event.preventDefault();
		this.#list.taken?.();
		if (event.deltaY === 0) return;
		const unit = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? this.#scroller.clientHeight : 1;
		this.#pending += event.deltaY * unit;
		// A turn begins at once, not with the next frame's callbacks: the hand feels those milliseconds.
		if (this.#frame === 0 && performance.now() - this.#stepped > IDLE_MS) this.#step();
		else this.#wake();
	};

	#wake(): void {
		if (this.#frame === 0) this.#frame = requestAnimationFrame(this.#step);
	}

	readonly #step = (): void => {
		this.#frame = 0;
		this.#stepped = performance.now();
		const by = this.#notched && Math.abs(this.#pending) > 1 ? this.#pending * NOTCH_SHARE : this.#pending;
		this.#pending -= by;
		const at = this.#list.at();
		// Moved by another (a row kept, an end followed, the list turned): on from there.
		if (Math.abs(this.#exact - at) >= 1) this.#exact = at;
		const [start, end] = this.#list.range();
		// Rows came in past the end he was pulling at: he goes on from where the rows stand.
		if (this.#over < 0 ? this.#exact > start + 1 : this.#over > 0 && this.#exact < end - 1) {
			this.#exact += this.#over;
			this.#over = 0;
			this.#list.pull?.(0);
		}
		const aim = Math.max(start, Math.min(end, this.#exact + by));
		if (this.#list.pull !== undefined) this.#stretch(this.#exact + by - aim);
		if (aim !== this.#exact) {
			this.#exact = aim;
			this.#list.go(Math.round(aim));
		}
		if (this.#pending !== 0 || this.#over !== 0) this.#wake();
	};

	/** Pulls the rows past an end by `by` more, the less the further they are, and always lets them back a little. */
	#stretch(by: number): void {
		const before = this.#over;
		const room = Math.max(0, 1 - Math.abs(before) / OVER);
		this.#over = (before + Math.max(-OVER * room, Math.min(OVER * room, by * PULL * room))) * BACK;
		if (Math.abs(this.#over) < 0.5) this.#over = 0;
		if (this.#over !== before) this.#list.pull!(Math.round(this.#over));
	}
}

/** Whether the wheel is over something in the list that scrolls by itself that way. */
function scrollsItself(event: WheelEvent, scroller: HTMLElement): boolean {
	for (let at = event.target as HTMLElement | null; at !== null && at !== scroller; at = at.parentElement) {
		if (at.scrollHeight <= at.clientHeight + 1) continue;
		if (!/auto|scroll/.test(getComputedStyle(at).overflowY)) continue;
		if (event.deltaY < 0 ? at.scrollTop > 0 : at.scrollTop < at.scrollHeight - at.clientHeight - 1) return true;
	}
	return false;
}
