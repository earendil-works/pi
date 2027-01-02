// A virtual list whose reader stands still by construction: only the rows near the view are in the page, and no height
// that turns out wrong, no older row and no growing answer moves the row being read or writes the scroll position.
//
// Every place is counted from a fixed point in the chat (0): above it negative, below it positive. The scroller stands on
// its end (`flex-direction: column-reverse`); a box (`room`) reaches from the fixed point up, a second one (`rest`) hangs
// past it. WebKit scrolls into both, and each can change its height while the scroll position stays what it is. So a
// height changed above the reader moves only the rows above it, one below only those below, and both edges stay real ones.
// A list that follows its end takes the end as the row being read: a growing answer pushes the rows above it up, again
// with no write. Where a browser stops at the fixed point (Chromium, Firefox), the scroller stands on its top and the
// position is moved by as much as the room above changed: those browsers keep such a write in the middle of a glide.

/** What draws the rows. */
export type Drawer = {
	/**
	 * The elements of rows `keys`, each filled whole, in `aside` of the list's, which then gives them their places or only
	 * measures them.
	 */
	draw(keys: readonly string[], aside: HTMLElement): readonly HTMLElement[];
	/** Row `key` left the page: its element is the drawer's again, to keep for the next time or to throw away. */
	drop(key: string): void;
	/** A row's height before it was ever measured. */
	guess(key: string): number;
	/** Row `key` was measured for the first time. */
	measured?(key: string, height: number): void;
	/** Whether row `key` is filled and at hand: bringing it in costs no drawing. */
	ready?(key: string): boolean;
	/** Rows that stay in the page however far the view is: what a selection holds, or the focus is in. */
	pinned?(): ReadonlySet<string>;
};

export type Options = {
	/** Room before the first row and after the last. */
	readonly before?: number;
	readonly after?: number;
	/** The page takes the wheel itself: position and rows change in the same frame. */
	readonly wheel?: "native" | "held";
	/** How many views of rows further up, and down, are filled and measured out of the page while nothing else goes on. */
	readonly prepare?: readonly [up: number, down: number];
	/** Whether the room above changes at once also in a glide, or waits for rest. Left out: at once in Apple's WebKit only. */
	readonly range?: "live" | "rest";
	/** Whether older rows are left to load. */
	readonly more?: () => boolean;
	/** How far rows stay in the page past the view, in views. */
	readonly kept?: number;
	/** The reader moved the list: a wheel, a finger, a key, the scroll bar; not what the list or the chrome wrote. */
	readonly moved?: () => void;
	/** Called after each step that changed something: what is drawn, whether older rows are wanted. */
	readonly stepped?: (list: FreeList) => void;
};

/** How far rows are drawn past the view, in views: at least, ahead of a scroll, and kept. */
const NEAR = 0.3;
const AHEAD = 4;
const BEHIND = 1.5;
const KEPT = 6;
/** Room above the first row for older ones to come into, in views, where the room can't grow in a glide. */
const SPARE = 20;
/** Rows further behind than that stay too, as far as this, while the page has no more elements than `LIGHT`. */
const KEPT_LIGHT = 14;
const LIGHT = 2_500;
/** A row ahead that the scroll reaches within this time is drawn, even where it takes more than its share of the frame. */
const URGENT_MS = 120;
/** Elements of a row never drawn yet, for each pixel of its height; and how much dearer it is than one drawn before. */
const THICK = 0.25;
const FRESH = 2;
/** A frame drawn now is seen about this long after, on top of what the last frames took. */
const LATE_MS = 20;
/** What a frame may spend on rows further ahead: while scrolling, and at rest. */
const SPEND_MOVING_MS = 5;
const SPEND_RESTING_MS = 8;
/** No scroll for this long is rest. */
const REST_MS = 150;
/** A glide whose end the browser doesn't tell is over this long after its last move. */
const END_MS = 600;
/** And this many short frames in a row without one: after a long frame the scroll it held back is heard of only later. */
const QUIET_FRAMES = 4;
/** Within this many pixels of the end the list follows it. */
const AT_END = 2;

/**
 * How many places there are for rows, and how many of them lie after the rows of a list that opens at its end. Under
 * 200 with all else in the scroller that is no layer of its own: from there on WebKit takes the scroller for one that
 * paints, and paints it, 4 MB a piece, the whole way of a throw.
 */
const PLACES = 160;
const PLACES_AFTER = 24;
const MORE_PLACES = 24;
/** At most this many rows are in the page. */
const MOST_ROWS = 110;
/** A row put in a place stays there this long, whatever changes its height around it. */
const KEPT_MS = 1_500;
/** Catching up with an end that grew on while a throw went there. */
const CATCH_UP_MS = 200;
/** A change this soon after a move up belongs to a row that came in with it. */
const LATE_CHANGE_MS = 500;
/** A turn of the wheel is one until it rests this long. */
const GESTURE_MS = 200;
/** How far rows can be pulled past an end, in px; how much of the way they give at first; and how much of it a frame leaves. */
const OVER = 90;
const PULL = 0.35;
const BACK = 0.86;

type Drawn = { readonly key: string; readonly element: HTMLElement; top: number };

export class FreeList {
	readonly scroller: HTMLElement;
	readonly room = document.createElement("div");
	readonly rest = document.createElement("div");
	readonly rows = document.createElement("div");
	/** Where rows are measured before they're needed: in the page, as wide as the rows, of no height. */
	readonly #aside = document.createElement("div");
	/** The browser scrolls on past the fixed point (see the file's head). */
	readonly free: boolean;
	/** Its glides count from the top, so a room above that changes during one moves the reader (WebKit but Apple's). */
	readonly #leaps: boolean;
	readonly #drawer: Drawer;
	readonly #options: Options;
	readonly #before: number;
	readonly #after: number;

	#keys: readonly string[] = [];
	#index = new Map<string, number>();
	/** Every height known or guessed, by key: kept as rows come and go. */
	readonly #heights = new Map<string, number>();
	readonly #measured = new Set<string>();
	/** `#offsets[i]`: the heights before row i, added up. */
	#offsets = new Float64Array(1);
	/** The first row whose offset is out of date. */
	#stale = 0;
	/** Where the first row's top is. */
	#base = 0;
	/** What the rows' box is moved by: rows that only move together keep their own `top`. */
	#shift = 0;
	#shifted = "";
	#above = 0;
	#below = 0;

	/** The rows in the page: those from `#from` to `#to`, in one piece around the view, and pinned ones left behind. */
	readonly #drawn = new Map<string, Drawn>();
	readonly #strays = new Set<string>();
	/** How many elements a row has, by key, once drawn; what drawing took lately, in ms for each; and all in the page. */
	readonly #weights = new Map<string, number>();
	#rate = 0.03;
	#weight = 0;
	#from = 0;
	#to = 0;
	#view = 0;
	#width = 0;

	/** The list follows its end. */
	following = true;
	/** The view's lower edge. */
	#at = 0;
	#lastAt = 0;
	#lastTime = 0;
	/** Pixels a millisecond, down positive. */
	speed = 0;
	#movedAt = -1e9;
	/** The ends the list had during this scroll: a glide aims at the one there was as it began. */
	readonly #ends = new Set<number>();
	/** The last move was up. */
	#rising = false;
	/** A finger is on the list. */
	#pressed = false;
	/** What a frame took lately, in ms. */
	#pace = 16;
	/** The browser said that the scroll is over. */
	#ended = true;
	/** Frames since the last move. */
	#quiet = QUIET_FRAMES;
	#steppedAt = 0;
	#frame = 0;
	#timer: ReturnType<typeof setTimeout> | 0 = 0;
	/** The wheel's way not yet taken, and the exact place it has led to (the browser rounds). */
	#pending = 0;
	#exact = 0;
	#gesture: { at: number; held: boolean } = { at: -1e9, held: false };
	/** The wheel turns in notches: its way is taken over some frames. */
	#notched = false;
	/** How far the rows are pulled past an end. */
	#over = 0;
	/** The row `put` put somewhere: the one being read for a while, wherever it is in the view. */
	#kept: { readonly key: string; readonly until: number } | undefined;
	#glide: { readonly from: number; readonly began: number; readonly ms: number } | undefined;
	readonly #observer: ResizeObserver;
	#stopped = false;
	/** Counters for the bench. */
	readonly counts = { writes: 0, drawn: 0, dropped: 0, steps: 0 };

	constructor(scroller: HTMLElement, drawer: Drawer, options: Options = {}) {
		this.scroller = scroller;
		this.#drawer = drawer;
		this.#options = options;
		this.#before = options.before ?? 0;
		this.#after = options.after ?? 0;
		this.free = reachesPastItsStart();
		// Apple's glides keep to the fixed point, on a Mac and on an iPhone (iOS 26.5 and 27.2, in the simulator).
		const apple = /^(Mac|iP)/.test(navigator.platform);
		this.#leaps = this.free && options.wheel !== "held" && (options.range ?? (apple ? "live" : "rest")) === "rest";
		scroller.style.overflowAnchor = "none";
		if (this.free) Object.assign(scroller.style, { display: "flex", flexDirection: "column-reverse" });
		Object.assign(this.room.style, { position: "relative", flex: "none", inlineSize: "100%" });
		Object.assign(this.rest.style, { position: "absolute", top: "100%", insetInlineStart: "0", inlineSize: "1px", visibility: "hidden", pointerEvents: "none" });
		Object.assign(this.rows.style, { position: "absolute", insetInline: "0", blockSize: "0" });
		Object.assign(this.#aside.style, { position: "absolute", top: "0", insetInline: "0", blockSize: "0", overflow: "clip", visibility: "hidden", contain: "layout style" });
		this.#aside.inert = true;
		this.rows.append(...places(PLACES));
		this.room.append(this.rest, this.#aside, this.rows);
		scroller.append(this.room);
		this.#observer = new ResizeObserver((entries) => this.#resized(entries));
		this.#observer.observe(scroller);
		this.#view = scroller.clientHeight;
		this.#width = scroller.clientWidth;
		scroller.addEventListener("scroll", this.#onScroll, { passive: true });
		scroller.addEventListener("scrollend", this.#onScrollEnd, { passive: true });
		// The whole page's: each event of a turn goes to what is under the pointer then, which may be a tooltip that came up. For
		// good, not for a turn: a wheel listener more or less has WebKit style the whole page anew.
		if (options.wheel === "held") window.addEventListener("wheel", this.#onWheel, { passive: false, capture: true });
		for (const kind of ["touchstart", "touchend", "touchcancel"] as const) scroller.addEventListener(kind, this.#onTouch, { passive: true });
	}

	stop(): void {
		this.#stopped = true;
		cancelAnimationFrame(this.#frame);
		clearTimeout(this.#timer);
		this.#observer.disconnect();
		this.scroller.removeEventListener("scroll", this.#onScroll);
		this.scroller.removeEventListener("scrollend", this.#onScrollEnd);
		window.removeEventListener("wheel", this.#onWheel, { capture: true });
		for (const kind of ["touchstart", "touchend", "touchcancel"] as const) this.scroller.removeEventListener(kind, this.#onTouch);
		for (const key of this.#drawn.keys()) this.#drawer.drop(key);
		this.#drawn.clear();
		this.room.remove();
	}

	// ---- What the bench and the page read

	get view(): number {
		return this.#view;
	}
	get drawn(): number {
		return this.#drawn.size;
	}
	/** The view's lower edge, and the lowest and highest it can be. */
	get at(): number {
		return this.#at;
	}
	get start(): number {
		return this.#view - this.#above;
	}
	get end(): number {
		return this.#below;
	}
	/** The row heights measured so far, of all rows. */
	get known(): readonly [measured: number, rows: number] {
		return [this.#measured.size, this.#keys.length];
	}
	/** What the rows' boxes are made of, for the drawer to style. */
	get boxes(): readonly HTMLElement[] {
		return [this.rows, this.#aside];
	}
	/** How many pixels of rows are above the view; below 0 where it shows room before the first one. */
	get rowsAbove(): number {
		return this.#at - this.#view - this.#base + this.#before;
	}
	get base(): number {
		return this.#base;
	}
	/** The view's lower edge as the browser has it now. */
	get now(): number {
		return this.#read();
	}
	/** How many pixels of the view no drawn row covers. */
	get bare(): number {
		if (this.#keys.length === 0) return 0;
		const top = Math.max(this.#at - this.#view, this.#base);
		const bottom = Math.min(this.#at, this.#top(this.#keys.length));
		const from = this.#top(this.#from);
		const to = this.#top(this.#to);
		return Math.max(0, bottom - top - Math.max(0, Math.min(to, bottom) - Math.max(from, top)));
	}

	// ---- Rows

	/** The chat's rows, oldest first. Rows known before keep their heights; the reader's row stays where it is. */
	setRows(keys: readonly string[]): void {
		const held = this.#keys.length === 0 ? undefined : this.#held();
		const heldTop = held === undefined ? 0 : this.#top(this.#index.get(held)!);
		this.#keys = keys;
		this.#index = new Map(keys.map((key, index) => [key, index]));
		for (const key of keys) if (!this.#heights.has(key)) this.#heights.set(key, this.#drawer.guess(key));
		this.#offsets = new Float64Array(keys.length + 1);
		this.#stale = 0;
		for (const [key, row] of [...this.#drawn])
			if (!this.#index.has(key)) this.#take(row);
		this.#settleDrawn();
		const index = held === undefined ? undefined : this.#index.get(held);
		if (index === undefined) this.following ||= held === undefined;
		else this.#base = heldTop - this.#offset(index);
		this.#follow();
		this.#range();
		this.#step();
	}

	/** Row `key` is taken to be `height` high: for rows that aren't drawn. */
	setGuess(key: string, height: number): void {
		if (this.#drawn.has(key)) return;
		this.#grow([[key, height]], false);
		this.#range();
		this.#place();
	}

	/** Where the scroll position puts row `key`'s top at the view's: for who scrolls the list to a row that isn't drawn. */
	positionOf(key: string): number | undefined {
		const index = this.#index.get(key);
		if (index === undefined) return undefined;
		return Math.round(this.free ? this.#top(index) + this.#view : this.#above + this.#top(index));
	}

	/** Another places the list now (the chrome, on Back): it neither follows its end nor glides. */
	yield(): void {
		this.#glide = undefined;
		this.#over = 0;
		this.#kept = undefined;
		this.following = false;
	}

	/** The reader's place: a row and how far its top is below the view's. */
	place(): { key: string; offset: number; following: boolean } | undefined {
		const key = this.#held();
		if (key === undefined) return undefined;
		return { key, offset: this.#top(this.#index.get(key)!) - (this.#at - this.#view), following: this.following };
	}

	/**
	 * Puts row `key` `offset` pixels below the view's top, or the list at its end. At rest only: it may write. What changes
	 * its height soon after moves the other rows, not this one.
	 */
	put(place: { key: string; offset: number; following?: boolean } | "end"): void {
		this.#pending = 0;
		this.#glide = undefined;
		this.#over = 0;
		const top = this.#at - this.#view;
		const atEnd = place === "end" || place.following === true || !this.#index.has(place.key);
		this.#kept = atEnd ? undefined : { key: place.key, until: performance.now() + KEPT_MS };
		this.following = atEnd;
		// The rows move to the view, not the view to the rows: no write, unless the fixed point would lie outside the chat.
		const aim = () => {
			if (atEnd) this.#below = this.#at;
			else this.#base = top + place.offset - this.#offset(this.#index.get(place.key)!);
			this.#follow();
		};
		for (let pass = 0; pass < 4; pass++) {
			aim();
			this.#band(this.#at, 0, Number.POSITIVE_INFINITY);
		}
		aim();
		this.refix();
		this.#range();
		this.#place();
		this.#wake();
	}

	/**
	 * Glides to the end in `ms`, from at most a view before it, and follows it. The rows move, not the position, so
	 * nothing is written and a hand that takes the list in the middle goes on from what it sees.
	 */
	glideToEnd(ms: number): void {
		const away = Math.min(this.#view, Math.max(0, this.#top(this.#keys.length) + this.#after - this.#at));
		this.put("end");
		if (ms <= 0 || away < 1) return;
		this.#glide = { from: -away, began: performance.now(), ms };
		this.#over = -away;
		this.#draw(this.#at - this.#view - away, this.#at);
		this.#range();
		this.#place();
		this.#wake();
	}

	/** The glide's next step. */
	#glideOn(): void {
		if (this.#glide === undefined) return;
		const { from, began, ms } = this.#glide;
		const t = Math.min(1, (performance.now() - began) / ms);
		this.#over = from * (1 - t) ** 3;
		if (t === 1) {
			this.#over = 0;
			this.#glide = undefined;
		}
		this.#place();
		if (t < 1) this.#wake();
	}

	/** A hand takes the list in the middle of a glide: the rows stay where they are seen. */
	#leaveGlide(): void {
		if (this.#glide === undefined) return;
		this.#glide = undefined;
		this.following = false;
		this.#base -= Math.round(this.#over);
		this.#shift -= Math.round(this.#over);
		this.#over = 0;
		this.#range();
		this.#place();
	}

	/**
	 * Moves the fixed point where it has come to lie outside the chat (most of it was taken away), or by `by`. Rows and
	 * position move together in one write, so nothing should be seen; only at rest.
	 */
	refix(by?: number): void {
		const first = this.#base - this.#before;
		const last = Math.max(this.#top(this.#keys.length) + this.#after, first + this.#view);
		const move = by ?? (first + this.#view > 0 ? -(first + this.#view) : last < 0 ? -last : 0);
		if (move === 0) return;
		const at = Math.round(this.#at + move);
		this.#base += at - this.#at;
		this.#below += at - this.#at;
		this.#range(at);
		this.#place();
		this.#write(at);
	}

	// ---- Heights and places

	#offset(index: number): number {
		if (this.#stale < index) {
			for (let i = this.#stale; i < index; i++) this.#offsets[i + 1] = this.#offsets[i]! + this.#heights.get(this.#keys[i]!)!;
			this.#stale = index;
		}
		return this.#offsets[index]!;
	}

	#top(index: number): number {
		return this.#base + this.#offset(index);
	}

	/** The row at place `y`. */
	#rowAt(y: number): number {
		this.#offset(this.#keys.length);
		let low = 0;
		let high = this.#keys.length - 1;
		while (low < high) {
			const middle = (low + high + 1) >> 1;
			if (this.#base + this.#offsets[middle]! <= y) low = middle;
			else high = middle - 1;
		}
		return Math.max(low, 0);
	}

	/** The first row in view. */
	#held(): string | undefined {
		return this.#keys[this.#rowAt(this.#at - this.#view)];
	}

	/** Takes new heights: rows above the one being read move up or down, else those below it. */
	#grow(changes: readonly (readonly [key: string, height: number])[], measured: boolean): void {
		// A row he has just scrolled up into settles late (a long message folds, a path becomes a chip): what he sees of it is
		// its lower end, so that stays. The chat's last row grows at its lower end.
		const top = this.#at - this.#view;
		const first = this.#rowAt(top);
		const late = this.#rising && performance.now() - this.#movedAt < LATE_CHANGE_MS && first < this.#keys.length - 1 && this.#top(first) < top;
		const kept = this.#kept !== undefined && performance.now() < this.#kept.until ? this.#index.get(this.#kept.key) : undefined;
		const read = kept ?? (late ? first + 1 : first);
		for (const [key, height] of changes) {
			const index = this.#index.get(key);
			if (measured) this.#measured.add(key);
			if (index === undefined) continue;
			const by = height - this.#heights.get(key)!;
			if (by === 0) continue;
			this.#heights.set(key, height);
			this.#stale = Math.min(this.#stale, index);
			if (index < read) this.#base -= by;
		}
		this.#follow();
	}

	/** While the list follows its end, the end stays where it is; a chat shorter than the view stands at the view's top. */
	#follow(): void {
		if (!this.following) return;
		const total = this.#offset(this.#keys.length);
		const short = this.#before + total + this.#after <= this.#view;
		this.#base = short ? this.#below - this.#view + this.#before : this.#below - this.#after - total;
	}

	/** Whether a scroll goes on, or a finger is down. */
	#moving(): boolean {
		return this.#pressed || this.#quiet < QUIET_FRAMES || performance.now() - this.#movedAt <= REST_MS;
	}

	/** Whether the browser may still be scrolling: its glide ends later than the last move a page can see. */
	#gliding(): boolean {
		return this.#moving() || (!this.#ended && performance.now() - this.#movedAt < END_MS);
	}

	/** The scroller's range: from the first row's top to the last one's bottom, at least a view, whatever the position. */
	#range(at = this.#at): void {
		const first = this.#base - this.#before;
		// A glide that counts from the top would carry the reader along with the room above: it waits for rest.
		const gliding = this.#leaps && this.#gliding();
		const waits = gliding && at === this.#at && this.#above !== 0;
		// Nor can it grow then: room for the rows a page brings in the middle of a throw is there before.
		const spare = this.#leaps && !gliding && this.#options.more?.() === true ? SPARE * this.#view : 0;
		const above = waits ? this.#above : Math.max(this.#view, Math.ceil(-first) + spare);
		const below = Math.max(0, Math.ceil(Math.max(this.#top(this.#keys.length) + this.#after, first + this.#view)));
		if (this.free) {
			if (above !== this.#above) this.room.style.blockSize = `${above}px`;
			if (below !== this.#below) this.rest.style.blockSize = `${below}px`;
		} else if (above !== this.#above || below !== this.#below) {
			const grew = above - this.#above;
			this.room.style.blockSize = `${above + below}px`;
			if (grew !== 0 && at === this.#at) this.#write(at, above);
		}
		if (below !== this.#below) this.#ends.add(this.#below);
		this.#above = above;
		this.#below = below;
	}

	/**
	 * A throw down onto an answer that grows lands where the end was as it began, or a little later. Who stops exactly there
	 * wanted the end.
	 */
	#landed(): void {
		if (this.#ends.size === 0) return;
		const there = !this.following && !this.#rising && this.#glide === undefined;
		const old = there && [...this.#ends].some((end) => Math.abs(end - this.#at) <= 1);
		this.#ends.clear();
		if (old) this.glideToEnd(CATCH_UP_MS);
	}

	/** Puts the drawn rows where they belong. */
	#place(): void {
		// Rows that only move together (a followed answer grows) keep their own places: their box moves, by the row being read.
		const read = this.#drawn.get(this.#held() ?? "");
		if (read !== undefined) this.#shift = this.#top(this.#index.get(read.key)!) - read.top;
		const moved = this.#shift - Math.round(this.#over);
		const shift = this.free ? `calc(100% + ${moved}px)` : `${this.#above + moved}px`;
		if (this.#shifted !== shift) this.rows.style.top = this.#shifted = shift;
		for (const row of this.#drawn.values()) {
			const top = this.#top(this.#index.get(row.key)!) - this.#shift;
			if (row.top === top) continue;
			row.top = top;
			row.element.style.top = `${top}px`;
		}
	}

	/** Writes the view's lower edge: only where no hand is on the list. */
	#write(at: number, above = this.#above): void {
		this.counts.writes++;
		this.scroller.scrollTop = this.free ? at : above + at - this.#view;
		this.#at = at;
		this.#lastAt = at;
	}

	#read(): number {
		return this.free ? this.scroller.scrollTop : this.scroller.scrollTop - this.#above + this.#view;
	}

	// ---- Drawing

	/** Draws the rows from place `top` to `bottom` that aren't, all together, and measures them. */
	#draw(top: number, bottom: number): void {
		const count = this.#keys.length;
		if (count === 0) return;
		let from = this.#rowAt(top);
		let to = this.#rowAt(bottom) + 1;
		if (this.#from < this.#to) {
			if (from > this.#to || to < this.#from) this.#dropRange(this.#from, this.#to);
			else {
				from = Math.min(from, this.#from);
				to = Math.max(to, this.#to);
			}
		}
		if (this.#from === this.#to) this.#from = this.#to = from;
		const indices: number[] = [];
		for (let i = from; i < this.#from; i++) indices.push(i);
		for (let i = Math.max(this.#to, from); i < to; i++) indices.push(i);
		if (indices.length === 0) return;
		const jumped = this.#from === this.#to;
		const first = this.#from;
		const keys = indices.map((index) => this.#keys[index]!);
		const fresh = keys.filter((key) => !this.#strays.has(key));
		const debug = (globalThis as { cost?: object[] }).cost !== undefined;
		const start = performance.now();
		if (debug) this.room.getBoundingClientRect();
		const began = performance.now();
		const known = fresh.every((key) => this.#drawer.ready?.(key) !== false);
		const made = new Map(this.#drawer.draw(fresh, this.#aside).map((element, n) => [fresh[n]!, element]));
		const filled = performance.now();
		const flushed = performance.now();
		const placesBefore = this.rows.childElementCount;
		// Upward from the first drawn row, then downward from the last: each next to one that is there.
		const before = indices.filter((index) => jumped || index < first).reverse();
		const order = jumped ? indices : [...before, ...indices.filter((index) => index >= first)];
		for (const index of order) {
			const key = this.#keys[index]!;
			const element = made.get(key);
			if (element === undefined) {
				this.#strays.delete(key);
				continue;
			}
			const top = this.#top(index) - this.#shift;
			element.dataset.rowKey = key;
			element.style.top = `${top}px`;
			this.#slot(index).append(element);
			this.#drawn.set(key, { key, element, top });
		}
		this.#from = from;
		this.#to = to;
		this.counts.drawn += fresh.length;
		const changes = keys.map((key) => [key, this.#drawn.get(key)!.element.getBoundingClientRect().height] as const);
		let weight = 0;
		for (const [key, element] of made) {
			const count = element.querySelectorAll("*").length;
			this.#weights.set(key, count);
			weight += count;
		}
		this.#weight += weight;
		const took = performance.now() - began;
		if (known && weight > 40) this.#rate += (Math.min(0.2, took / weight) - this.#rate) * 0.1;
		(globalThis as { cost?: object[] }).cost?.push({
			keys: fresh,
			rows: fresh.length,
			react: filled - began,
			layout: performance.now() - flushed,
			before: began - start,
			inAside: flushed - filled,
			placed: `${placesBefore}>${this.rows.childElementCount}${jumped ? " jumped" : ""} ${indices[0]! < first ? "up" : "down"}`,
			px: changes.reduce((sum, [, height]) => sum + height, 0),
			elements: weight,
		});
		// Rows come above or below the drawn ones, which stay where they are.
		for (const [n, [key, height]] of changes.entries()) {
			const index = indices[n]!;
			const by = height - this.#heights.get(key)!;
			this.#learn(key, height);
			if (made.has(key)) this.#observer.observe(made.get(key)!);
			if (by === 0) continue;
			this.#heights.set(key, height);
			this.#stale = Math.min(this.#stale, index);
			if (!jumped && index < first) this.#base -= by;
		}
		this.#follow();
	}

	/**
	 * An empty place for row `index`, next to its neighbour's, in the chat's order. Most places are there before the rows
	 * and stay after them, as WebKit looks at the style of each one after a place put in (Prose's `* + *` matches any).
	 */
	#slot(index: number): HTMLElement {
		const beside = (at: number) => this.#drawn.get(this.#keys[at] ?? "")?.element.parentElement ?? undefined;
		const after = beside(index - 1);
		const next = after === undefined ? beside(index + 1) : undefined;
		if (after === undefined && next === undefined) {
			if (this.#strays.size > 0) return this.#among(index);
			const count = this.rows.childElementCount;
			return this.rows.children[this.following ? count - PLACES_AFTER : count >> 1] as HTMLElement;
		}
		const from = (after ?? next)!;
		const near = after !== undefined ? from.nextElementSibling : from.previousElementSibling;
		if (near?.childElementCount === 0) return near as HTMLElement;
		const made = places(MORE_PLACES);
		if (after !== undefined) from.after(...made);
		else from.before(...made);
		// As many go at the other end, where no row is.
		for (let count = this.rows.childElementCount; count > PLACES; count--) {
			const last = after !== undefined ? this.rows.firstElementChild : this.rows.lastElementChild;
			if (last === null || last.childElementCount > 0) break;
			last.remove();
		}
		return after !== undefined ? made[0]! : made.at(-1)!;
	}

	/** A place for row `index`, which has no neighbour in the page, in order among the pinned ones. */
	#among(index: number): HTMLElement {
		const [slot] = places(1);
		const rows = [...this.rows.children].filter((each) => each.childElementCount > 0);
		const next = rows.find((each) => (this.#index.get((each.firstElementChild as HTMLElement).dataset.rowKey!) ?? -1) > index);
		if (next === undefined) this.rows.append(slot!);
		else next.before(slot!);
		return slot!;
	}

	#take(row: Drawn): void {
		this.#drawn.delete(row.key);
		this.#strays.delete(row.key);
		this.#observer.unobserve(row.element);
		row.element.remove();
		this.#weight -= this.#weights.get(row.key) ?? 0;
		this.counts.dropped++;
		this.#drawer.drop(row.key);
	}

	#dropRange(from: number, to: number): void {
		const pinned = this.#drawer.pinned?.();
		for (let index = from; index < to; index++) {
			const row = this.#drawn.get(this.#keys[index]!)!;
			if (pinned?.has(row.key) === true) this.#strays.add(row.key);
			else this.#take(row);
		}
		if (from === this.#from) this.#from = to;
		else this.#to = from;
		if (this.#from >= this.#to) this.#from = this.#to = 0;
	}

	/** After the keys changed: the drawn rows still in one piece around the reader stay. */
	#settleDrawn(): void {
		const indices = [...this.#drawn.keys()]
			.filter((key) => !this.#strays.has(key))
			.map((key) => this.#index.get(key)!)
			.sort((a, b) => a - b);
		if (indices.length === 0) {
			this.#from = this.#to = 0;
			return;
		}
		let from = indices[0]!;
		let to = from + 1;
		for (const index of indices.slice(1)) {
			if (index === to) to++;
			else {
				// A row came between drawn ones: the longer side stays, the rest is drawn again.
				if (to - from >= indices.length / 2) break;
				from = index;
				to = index + 1;
			}
		}
		for (const [key, row] of [...this.#drawn]) {
			const index = this.#index.get(key)!;
			if ((index < from || index >= to) && !this.#strays.has(key)) this.#take(row);
			else if (index >= from && index < to) this.#strays.delete(key);
		}
		this.#from = from;
		this.#to = to;
	}

	/** Draws what the view at `at` shows and the scroll reaches next, then more ahead for `spend` ms. Whether any is left. */
	#band(at: number, speed: number, spend: number): boolean {
		const view = this.#view;
		const until = performance.now() + spend;
		// What is drawn now is seen later: a throw has gone on by then, and rows it leaves behind aren't worth their time.
		// A held wheel moves nothing by itself.
		const late = this.#options.wheel === "held" ? 0 : this.#pace + LATE_MS;
		const ends = [at + speed * late * 0.5, at + speed * late * 1.5].map((each) => Math.max(this.start, Math.min(this.#below, each)));
		const top = Math.min(...ends) - view - NEAR * view;
		const bottom = Math.max(...ends) + NEAR * view;
		for (let pass = 0; pass < 6; pass++) {
			const before = this.counts.drawn;
			this.#draw(top, bottom);
			if (this.counts.drawn === before) break;
		}
		if (spend === Number.POSITIVE_INFINITY) return false;
		const moving = speed !== 0;
		const upTo = at - view - (moving && speed > 0 ? BEHIND : AHEAD) * view;
		const downTo = at + (moving && speed < 0 ? BEHIND : AHEAD) * view;
		while (performance.now() < until) {
			const top = this.#top(this.#from);
			const bottom = this.#top(this.#to);
			const wantsUp = this.#from > 0 && top > upTo;
			const wantsDown = this.#to < this.#keys.length && bottom < downTo;
			if (!wantsUp && !wantsDown) return false;
			// Ahead first, then the nearer side.
			const goesUp = wantsUp && (!wantsDown || speed < 0 || (speed === 0 && at - view - top < bottom - at));
			// As many rows as fit in what is left of the frame, by what they have weighed.
			let left = until - performance.now();
			let index = goesUp ? this.#from - 1 : this.#to;
			let count = 0;
			for (; index >= 0 && index < this.#keys.length; index += goesUp ? -1 : 1) {
				left -= this.#costOf(index);
				if (left < 0) break;
				count++;
			}
			if (count === 0) {
				const away = goesUp ? at - view - top : bottom - at;
				if (moving && away > Math.abs(speed) * URGENT_MS) return true;
				count = 1;
			}
			if (goesUp) this.#draw(this.#top(Math.max(0, this.#from - count)), bottom - 1);
			else this.#draw(top, this.#top(Math.min(this.#keys.length, this.#to + count)) - 1);
		}
		return true;
	}

	#costOf(index: number): number {
		const key = this.#keys[index]!;
		const weight = this.#weights.get(key) ?? this.#heights.get(key)! * THICK;
		return 0.5 + weight * this.#rate * (this.#drawer.ready?.(key) === false ? FRESH : 1);
	}

	#learn(key: string, height: number): void {
		if (this.#measured.has(key)) return;
		this.#measured.add(key);
		this.#drawer.measured?.(key, height);
	}

	/** Fills and measures rows further on, out of the page, until `until`. Whether any are left. */
	#prepare(until: number): boolean {
		const [up, down] = this.#options.prepare ?? [0, 0];
		const ready = (index: number) => {
			const key = this.#keys[index]!;
			return this.#drawn.has(key) || (this.#measured.has(key) && this.#drawer.ready?.(key) !== false);
		};
		let above = this.#from - 1;
		let below = this.#to;
		const next = () => {
			const topmost = this.#at - this.#view - up * this.#view;
			while (above >= 0 && this.#top(above + 1) > topmost && ready(above)) above--;
			if (above >= 0 && this.#top(above + 1) > topmost) return above;
			const lowest = this.#at + down * this.#view;
			while (below < this.#keys.length && this.#top(below) < lowest && ready(below)) below++;
			return below < this.#keys.length && this.#top(below) < lowest ? below : undefined;
		};
		const found: [string, number][] = [];
		let index = next();
		for (; index !== undefined && performance.now() < until; index = next()) {
			const key = this.#keys[index]!;
			const [element] = this.#drawer.draw([key], this.#aside);
			const { height } = element!.getBoundingClientRect();
			element!.remove();
			this.#drawer.drop(key);
			this.#weights.set(key, element!.querySelectorAll("*").length);
			this.#learn(key, height);
			found.push([key, height]);
			this.#grow([[key, height]], true);
		}
		(globalThis as { work?: unknown[] }).work?.push(["prepare", performance.now() - until + SPEND_RESTING_MS, found.length]);
		if (found.length > 0) {
			this.#range();
			this.#place();
		}
		return index !== undefined;
	}

	/** Lets go of rows far from the view, and of those no longer pinned. */
	#trim(at: number): void {
		if (this.#strays.size > 0) {
			const pinned = this.#drawer.pinned?.();
			for (const key of [...this.#strays]) if (pinned?.has(key) !== true) this.#take(this.#drawn.get(key)!);
		}
		const kept = (this.#options.kept ?? (this.#weight > LIGHT || this.#to - this.#from > MOST_ROWS ? KEPT : KEPT_LIGHT)) * this.#view;
		const top = at - this.#view - kept;
		const bottom = at + kept;
		let from = this.#from;
		while (from < this.#to && this.#top(from + 1) < top) from++;
		if (from > this.#from) this.#dropRange(this.#from, from);
		let to = this.#to;
		while (to > this.#from && this.#top(to - 1) > bottom) to--;
		if (to < this.#to) this.#dropRange(to, this.#to);
	}

	#step(): void {
		if (this.#stopped || this.#view === 0) return;
		this.counts.steps++;
		const now = performance.now();
		if (now - this.#steppedAt < 50) this.#quiet++;
		else this.#quiet = Math.min(this.#quiet, QUIET_FRAMES - 2);
		const resting = !this.#moving();
		if (resting) this.speed = 0;
		const took = now - this.#steppedAt;
		this.#steppedAt = now;
		if (took < 500 && !resting) this.#pace += (took - this.#pace) * 0.3;
		const more = this.#band(this.#at, this.speed, resting ? SPEND_RESTING_MS : SPEND_MOVING_MS);
		this.#trim(this.#at);
		this.#range();
		this.#place();
		if (resting && !this.#gliding()) this.#landed();
		const waits = resting && !more && this.#prepare(now + SPEND_RESTING_MS);
		if (more || !resting || waits || this.#gliding() || this.#ends.size > 0) this.#wake();
		this.#options.stepped?.(this);
	}

	#wake(): void {
		if (this.#frame !== 0 || this.#stopped) return;
		this.#frame = requestAnimationFrame(() => {
			this.#frame = 0;
			const began = performance.now();
			this.#glideOn();
			this.#takeWheel();
			const taken = performance.now();
			this.#step();
			(globalThis as { work?: unknown[] }).work?.push(["wheel", taken - began], ["step", performance.now() - taken]);
		});
	}

	// ---- The reader

	#onScrollEnd = (): void => {
		this.#ended = true;
		this.#wake();
	};

	#onScroll = (): void => {
		this.#ended = false;
		const at = this.#read();
		const taken = Math.abs(at - this.#at) > 1;
		if (taken) this.#options.moved?.();
		this.#moved(at);
		if (taken) this.#leaveGlide();
		this.#step();
	};

	#moved(at: number): void {
		const now = performance.now();
		if (at !== this.#at) {
			this.#kept = undefined;
			this.#rising = at < this.#at;
			const past = now - this.#lastTime;
			if (past > 4) {
				this.speed = past > REST_MS ? 0 : (at - this.#lastAt) / past;
				this.#lastAt = at;
				this.#lastTime = now;
			}
			this.#movedAt = now;
			this.#quiet = -1;
		}
		this.#at = at;
		this.following = at >= this.#below - AT_END;
	}

	#onTouch = (event: TouchEvent): void => {
		this.#pressed = event.touches.length > 0;
		if (!this.#pressed) this.#wake();
	};

	#onWheel = (event: WheelEvent): void => {
		// A pinch, or a turn the browser scrolls by itself already.
		if (event.ctrlKey || !event.cancelable) return;
		const inside = this.scroller.contains(event.target as Node | null);
		const gap = event.timeStamp - this.#gesture.at;
		if (gap > GESTURE_MS) {
			this.#gesture.held = false;
			if (!inside) return;
			this.#gesture.held = Math.abs(event.deltaY) >= Math.abs(event.deltaX) && !scrollsItself(event, this.scroller);
			this.#notched = Math.abs(event.deltaY) >= 4;
		} else if (gap < 30) this.#notched = false;
		this.#gesture.at = event.timeStamp;
		if (!this.#gesture.held) return;
		event.preventDefault();
		this.#options.moved?.();
		this.#leaveGlide();
		// What came up under the pointer (a tooltip) gets none of it.
		if (!inside) event.stopPropagation();
		if (this.#pending === 0) this.#exact = Math.abs(this.#exact - this.#at) < 1 ? this.#exact : this.#at;
		this.#pending += event.deltaMode === 1 ? event.deltaY * 16 : event.deltaMode === 2 ? event.deltaY * this.#view : event.deltaY;
		this.#wake();
	};

	/** The wheel's way since the last frame: the rows there are drawn first, then the position is written. */
	#takeWheel(): void {
		if (this.#glide !== undefined || (this.#pending === 0 && this.#over === 0)) return;
		const by = this.#notched && Math.abs(this.#pending) > 1 ? this.#pending * 0.35 : this.#pending;
		this.#pending -= by;
		const now = performance.now();
		const past = now - this.#lastTime;
		// Rows came in past the end he was pulling at: he goes on from where the rows stand.
		if (this.#over < 0 ? this.#exact > this.start + 1 : this.#over > 0 && this.#exact < this.#below - 1) {
			this.#exact += this.#over;
			this.#over = 0;
		}
		const aim = Math.max(this.start, Math.min(this.#below, this.#exact + by));
		this.#pull(this.#exact + by - aim);
		if (aim !== this.#exact) {
			this.speed = past > REST_MS ? 0 : (aim - this.#at) / Math.max(past, 8);
			this.following = aim >= this.#below - AT_END;
			this.#exact = aim;
			this.#kept = undefined;
			this.#rising = aim < this.#at;
			this.#at = Math.round(aim);
			this.#movedAt = now;
			this.#quiet = -1;
			this.#lastTime = now;
			this.#band(this.#at, 0, 0);
			this.#range();
			// Heights found while drawing may have moved the edges in.
			const at = Math.max(this.start, Math.min(this.#below, this.#at));
			this.#place();
			this.#write(at);
		} else this.#place();
		if (this.#pending !== 0 || this.#over !== 0) this.#wake();
	}

	/** Pulls the rows past an end by `by` more, the less the further they are, and always lets them back a little. */
	#pull(by: number): void {
		const room = Math.max(0, 1 - Math.abs(this.#over) / OVER);
		const out = Math.max(-OVER * room, Math.min(OVER * room, by * PULL * room));
		this.#over = (this.#over + out) * BACK;
		if (Math.abs(this.#over) < 0.5) this.#over = 0;
	}

	#resized(entries: readonly ResizeObserverEntry[]): void {
		const changes: (readonly [string, number])[] = [];
		for (const entry of entries) {
			if (entry.target === this.scroller) {
				this.#resizedView();
				continue;
			}
			const key = (entry.target as HTMLElement).dataset.rowKey!;
			const box = entry.borderBoxSize[0]!;
			if (this.#drawn.get(key)?.element === entry.target && Math.abs(box.blockSize - this.#heights.get(key)!) > 0.01) changes.push([key, box.blockSize]);
		}
		if (changes.length === 0) return;
		this.#grow(changes, true);
		this.#range();
		this.#place();
		this.#wake();
	}

	#resizedView(): void {
		const view = this.scroller.clientHeight;
		const width = this.scroller.clientWidth;
		if (view === this.#view && width === this.#width) return;
		// The view's lower edge stays (a keyboard, a growing composer); the end stays the end.
		const before = this.#view;
		this.#view = view;
		if (width !== this.#width) {
			this.#width = width;
			for (const key of [...this.#measured]) if (!this.#drawn.has(key)) this.#measured.delete(key);
		}
		if (view === 0) return;
		this.#follow();
		this.#range();
		// Shown again after it was hidden, the browser may have forgotten the position.
		if (!this.free || (before === 0 && this.#read() !== this.#at)) this.#write(this.#at);
		this.#step();
	}
}

/** Empty places for rows. */
function places(count: number): HTMLElement[] {
	return Array.from({ length: count }, () => document.createElement("div"));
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

/** Whether a scroller standing on its end scrolls on into what hangs past it (WebKit does, the others don't). */
export function reachesPastItsStart(): boolean {
	const scroller = document.createElement("div");
	scroller.style.cssText = "position:absolute;visibility:hidden;display:flex;flex-direction:column-reverse;overflow:scroll;height:10px;width:50px";
	scroller.innerHTML = '<div style="flex:none;height:20px;position:relative"><div style="position:absolute;top:100%;height:30px;width:1px"></div></div>';
	document.body.append(scroller);
	scroller.scrollTop = 1000;
	const past = scroller.scrollTop > 0;
	scroller.remove();
	return past;
}
