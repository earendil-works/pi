// The wheel held by the page (Safari on a Mac, the Mac app). Safari scrolls on a thread of its own and shows what it has, painted or not:
// in a hard throw that is the bare ground. Here the page takes the wheel's events, its glide's too (macOS makes those, not
// Safari), and moves the list in the frame that paints it: what isn't painted can't be scrolled to. Its price: a page
// that is busy makes the list stand still for that long, and Safari gives a page 60 frames a second, also on a display
// that shows 120.
//
// Off unless asked for, while it is tried against Safari's own scrolling (`holdsWheel`).
//
// Everything else that scrolls stays Safari's: keys, the scroll bar, a finger, a pinch, a turn that goes sideways or begins
// over something in a row that scrolls by itself or takes the wheel (an activity line turning its steps). The list's own
// listeners hear each event first (this one is the window's, in the bubble phase), unprevented, and each move comes to
// them as a scroll they didn't write: to them it is the reader's, as Safari's own is.
//
// Each event goes to what lies under the pointer at that moment. A turn that began on the list stays the list's until the wheel
// rests, also where a tooltip came up under the pointer or another line with steps passes below it. The listener stays for the list's life:
// one more or less in a turn has WebKit go through the whole page anew.

/** What the wheel moves. Its position is read anew for each step: rows come, and the list may turn (`edges.ts`). */
export type Wheeled = {
	readonly at: () => number;
	readonly range: () => readonly [start: number, end: number];
	readonly go: (at: number) => void;
};

/** What is kept in the browser to try it: `on` holds the wheel. */
const ASKED = "pi.transcript.held-wheel";

/** A turn goes on until the wheel rests this long. */
const TURN_MS = 200;
/**
 * A wheel with notches sends steps of some pixels, each by itself; a trackpad begins with a pixel or two and sends a step
 * for every frame. A notch is gone over some frames, this share of what is left in each, as Safari does.
 */
const NOTCH_PX = 4;
const NOTCH_APART_MS = 30;
const NOTCH_SHARE = 0.35;
/** After this long without a step, the next event takes its own at once: the hand feels a frame's wait as it starts. */
const IDLE_MS = 34;

/** Whether the page holds the wheel over the list: in WebKit on a Mac, where it was asked for. */
export function holdsWheel(): boolean {
	// A font only Apple's WebKit has; an iPad says it is a Mac, with fingers.
	if (!CSS.supports("font", "-apple-system-body")) return false;
	if (!navigator.platform.startsWith("Mac") || navigator.maxTouchPoints > 0) return false;
	try {
		return localStorage.getItem(ASKED) === "on";
	} catch {
		// Storage refused (a frame of another site).
		return false;
	}
}

/** Holds the wheel over `scroller`, and over `overlay` where something lies on it, and moves `list` by it until `stop`. */
export class HeldWheel {
	readonly #scroller: HTMLElement;
	readonly #overlay: HTMLElement | null;
	readonly #list: Wheeled;
	/** The last event's time, and whether the turn it belongs to is the list's. */
	#turn = { at: Number.NEGATIVE_INFINITY, held: false };
	#notched = false;
	/** The way not gone yet, and the place the turn has led to: the browser rounds what is written. */
	#pending = 0;
	#exact = 0;
	#frame = 0;
	#stepped = Number.NEGATIVE_INFINITY;

	constructor(scroller: HTMLElement, list: Wheeled, overlay: HTMLElement | null = null) {
		this.#scroller = scroller;
		this.#overlay = overlay;
		this.#list = list;
		window.addEventListener("wheel", this.#onWheel, { passive: false });
		for (const type of OTHERS) window.addEventListener(type, this.#cancel, { capture: true, passive: true });
	}

	stop(): void {
		this.#cancel();
		window.removeEventListener("wheel", this.#onWheel);
		for (const type of OTHERS) window.removeEventListener(type, this.#cancel, { capture: true });
	}

	/** The reader goes on by another way (the button to the end, a key): what is left of the turn is dropped. */
	readonly #cancel = (): void => {
		cancelAnimationFrame(this.#frame);
		this.#frame = 0;
		this.#pending = 0;
	};

	readonly #onWheel = (event: WheelEvent): void => {
		// A pinch, or a turn the browser already scrolls by itself.
		if (event.ctrlKey || !event.cancelable) return;
		const since = event.timeStamp - this.#turn.at;
		if (since > TURN_MS) {
			this.#turn.held =
				!event.defaultPrevented &&
				this.#covers(event.target as Node | null) &&
				Math.abs(event.deltaY) >= Math.abs(event.deltaX) &&
				!scrollsItself(event, this.#scroller);
			this.#notched = Math.abs(event.deltaY) >= NOTCH_PX;
		} else if (since < NOTCH_APART_MS) this.#notched = false;
		this.#turn.at = event.timeStamp;
		if (!this.#turn.held) return;
		event.preventDefault();
		if (event.deltaY === 0) return;
		this.#pending += event.deltaY * unit(event, this.#scroller);
		if (this.#frame !== 0) return;
		if (performance.now() - this.#stepped > IDLE_MS) this.#step();
		else this.#frame = requestAnimationFrame(this.#step);
	};

	#covers(target: Node | null): boolean {
		return this.#scroller.contains(target) || (this.#overlay?.contains(target) ?? false);
	}

	readonly #step = (): void => {
		this.#frame = 0;
		this.#stepped = performance.now();
		const by = this.#notched && Math.abs(this.#pending) > 1 ? this.#pending * NOTCH_SHARE : this.#pending;
		this.#pending -= by;
		// Moved by the list (a row kept, its end followed, turned to its other side): on from there.
		const at = this.#list.at();
		if (Math.abs(this.#exact - at) >= 1) this.#exact = at;
		const [start, end] = this.#list.range();
		this.#exact = Math.max(start, Math.min(end, this.#exact + by));
		if (Math.abs(this.#exact - at) >= 0.5) this.#list.go(Math.round(this.#exact));
		if (this.#pending !== 0) this.#frame = requestAnimationFrame(this.#step);
	};
}

const OTHERS = ["pointerdown", "keydown", "touchstart"] as const;

/** How many pixels one of `event`'s units is: a pixel, a line, or a page. */
function unit(event: WheelEvent, scroller: HTMLElement): number {
	if (event.deltaMode === WheelEvent.DOM_DELTA_LINE) return 16;
	return event.deltaMode === WheelEvent.DOM_DELTA_PAGE ? scroller.clientHeight : 1;
}

/** Whether `event` is over something inside `scroller` that scrolls by itself that way, and isn't at its end. */
function scrollsItself(event: WheelEvent, scroller: HTMLElement): boolean {
	for (let at = event.target as Element | null; at !== null && at !== scroller; at = at.parentElement) {
		const room = at.scrollHeight - at.clientHeight;
		if (room <= 1 || !/auto|scroll/.test(getComputedStyle(at).overflowY)) continue;
		if (event.deltaY < 0 ? at.scrollTop > 0 : at.scrollTop < room - 1) return true;
	}
	return false;
}
