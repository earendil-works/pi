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
	 * The elements of rows `keys`, each filled whole, in `aside` of the list's; the list places them in the page. `soon`: they
	 * show in this frame or one of the next.
	 */
	draw(keys: readonly string[], aside: HTMLElement, soon: boolean): readonly HTMLElement[];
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
	/** Whether the room above changes at once also in a glide, or waits for rest. Left out: at once on a Mac only. */
	readonly range?: "live" | "rest";
	/** Whether older rows are left to load. */
	readonly more?: () => boolean;
	/** How far rows stay in the page past the view, in views. */
	readonly kept?: number;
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
/** Rows further ahead are drawn in pieces of this many views. */
const AT_ONCE = 0.3;
/** A frame drawn now is seen about this long after, on top of what the last frames took. */
const LATE_MS = 20;
/** What a frame may spend on rows further ahead: while scrolling, and at rest. */
const SPEND_MOVING_MS = 5;
const SPEND_RESTING_MS = 8;
/** No scroll for this long is rest. */
const REST_MS = 150;
/** Within this many pixels of the end the list follows it. */
const AT_END = 2;

/** Empty places for rows kept at each side of the drawn ones, and made at a time. */
const PLACES = 32;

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
	/** Its glides count from the top, so a room above that changes during one moves the reader (WebKit but on a Mac). */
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
	/** A finger is on the list. */
	#pressed = false;
	/** What a frame took lately, in ms. */
	#pace = 16;
	#steppedAt = 0;
	#frame = 0;
	#timer: ReturnType<typeof setTimeout> | 0 = 0;
	/** The wheel's way not yet taken, and the exact place it has led to (the browser rounds). */
	#pending = 0;
	#exact = 0;
	#gesture: { at: number; held: boolean } = { at: -1e9, held: false };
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
		const mac = navigator.platform === "MacIntel" && navigator.maxTouchPoints === 0;
		this.#leaps = this.free && options.wheel !== "held" && (options.range ?? (mac ? "live" : "rest")) === "rest";
		scroller.style.overflowAnchor = "none";
		if (this.free) Object.assign(scroller.style, { display: "flex", flexDirection: "column-reverse" });
		Object.assign(this.room.style, { position: "relative", flex: "none", inlineSize: "100%" });
		Object.assign(this.rest.style, { position: "absolute", top: "100%", insetInlineStart: "0", inlineSize: "1px", visibility: "hidden", pointerEvents: "none" });
		Object.assign(this.rows.style, { position: "absolute", insetInline: "0", blockSize: "0" });
		Object.assign(this.#aside.style, { position: "absolute", top: "0", insetInline: "0", blockSize: "0", overflow: "clip", visibility: "hidden", contain: "layout style" });
		this.#aside.inert = true;
		this.room.append(this.rest, this.#aside, this.rows);
		scroller.append(this.room);
		this.#observer = new ResizeObserver((entries) => this.#resized(entries));
		this.#observer.observe(scroller);
		this.#view = scroller.clientHeight;
		this.#width = scroller.clientWidth;
		scroller.addEventListener("scroll", this.#onScroll, { passive: true });
		if (options.wheel === "held") scroller.addEventListener("wheel", this.#onWheel, { passive: false });
		for (const kind of ["touchstart", "touchend", "touchcancel"] as const) scroller.addEventListener(kind, this.#onTouch, { passive: true });
	}

	stop(): void {
		this.#stopped = true;
		cancelAnimationFrame(this.#frame);
		clearTimeout(this.#timer);
		this.#observer.disconnect();
		this.scroller.removeEventListener("scroll", this.#onScroll);
		this.scroller.removeEventListener("wheel", this.#onWheel);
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

	/** The reader's place: a row and how far its top is below the view's. */
	place(): { key: string; offset: number; following: boolean } | undefined {
		const key = this.#held();
		if (key === undefined) return undefined;
		return { key, offset: this.#top(this.#index.get(key)!) - (this.#at - this.#view), following: this.following };
	}

	/** Puts row `key` `offset` pixels below the view's top, or the list at its end. At rest only: it may write. */
	put(place: { key: string; offset: number; following?: boolean } | "end"): void {
		this.#pending = 0;
		const top = this.#at - this.#view;
		const atEnd = place === "end" || place.following === true || !this.#index.has(place.key);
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
		const read = this.#rowAt(this.#at - this.#view);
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
		return this.#pressed || performance.now() - this.#movedAt <= REST_MS;
	}

	/** The scroller's range: from the first row's top to the last one's bottom, at least a view, whatever the position. */
	#range(at = this.#at): void {
		const first = this.#base - this.#before;
		// A glide that counts from the top would carry the reader along with the room above: it waits for rest.
		const waits = this.#leaps && at === this.#at && this.#above !== 0 && this.#moving();
		// Nor can it grow then: room for the rows a page brings in the middle of a throw is there before.
		const spare = this.#leaps && !this.#moving() && this.#options.more?.() === true ? SPARE * this.#view : 0;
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
		this.#above = above;
		this.#below = below;
	}

	/** Puts the drawn rows where they belong. */
	#place(): void {
		// Rows that only move together (a followed answer grows) keep their own places: their box moves, by the row being read.
		const read = this.#drawn.get(this.#held() ?? "");
		if (read !== undefined) this.#shift = this.#top(this.#index.get(read.key)!) - read.top;
		const shift = this.free ? `calc(100% + ${this.#shift}px)` : `${this.#above + this.#shift}px`;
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
	#draw(top: number, bottom: number, soon = false): void {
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
		const began = performance.now();
		const made = new Map(this.#drawer.draw(fresh, this.#aside, soon).map((element, n) => [fresh[n]!, element]));
		const filled = performance.now();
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
		const cost = (globalThis as { cost?: object[] }).cost;
		if (cost !== undefined)
			cost.push({
				keys: fresh,
				rows: fresh.length,
				react: filled - began,
				layout: performance.now() - filled,
				px: changes.reduce((sum, [, height]) => sum + height, 0),
				elements: [...made.values()].reduce((sum, element) => sum + element.querySelectorAll("*").length, 0),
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
	 * An empty place for row `index`, in the chat's order among the rows in the page. The places are there before the rows
	 * and stay after them: a row put between two others has WebKit style the next one anew, whole, for any rule with a
	 * `+` or `~` that looks at every element.
	 */
	#slot(index: number): HTMLElement {
		const beside = (at: number) => this.#drawn.get(this.#keys[at] ?? "")?.element.parentElement ?? undefined;
		let after = beside(index - 1);
		let next = after === undefined ? beside(index + 1) : undefined;
		if (after === undefined && next === undefined)
			// Far from the drawn rows: after the last pinned one before it.
			for (const key of this.#strays) {
				const at = this.#index.get(key)!;
				const slot = this.#drawn.get(key)!.element.parentElement!;
				if (at < index && (after === undefined || (after.compareDocumentPosition(slot) & 4) !== 0)) after = slot;
				if (at > index && (next === undefined || (next.compareDocumentPosition(slot) & 2) !== 0)) next = slot;
			}
		if (after === undefined && next === undefined) {
			if (this.rows.childElementCount === 0) this.rows.append(...places());
			return this.rows.children[this.rows.childElementCount >> 1] as HTMLElement;
		}
		const down = after !== undefined;
		const near = (down ? after!.nextElementSibling : next!.previousElementSibling) as HTMLElement | null;
		let slot = near !== null && near.childElementCount === 0 ? near : undefined;
		if (slot === undefined) {
			const made = places();
			if (down) after!.after(...made);
			else next!.before(...made);
			slot = down ? made[0]! : made.at(-1)!;
		}
		// More places while the outermost is still empty: it is the one styled anew for them.
		if (down && slot.nextElementSibling === null) slot.after(...places());
		if (!down && slot.previousElementSibling === null) slot.before(...places());
		return slot;
	}

	#take(row: Drawn): void {
		this.#drawn.delete(row.key);
		this.#strays.delete(row.key);
		this.#observer.unobserve(row.element);
		row.element.remove();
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
			this.#draw(top, bottom, true);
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
			if (wantsUp && (!wantsDown || speed < 0 || (speed === 0 && at - view - top < bottom - at))) this.#draw(top - AT_ONCE * view, bottom - 1);
			else this.#draw(top, bottom + AT_ONCE * view);
		}
		return true;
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
			const [element] = this.#drawer.draw([key], this.#aside, false);
			const { height } = element!.getBoundingClientRect();
			element!.remove();
			this.#drawer.drop(key);
			this.#learn(key, height);
			found.push([key, height]);
			this.#grow([[key, height]], true);
		}
		if (found.length > 0) {
			this.#range();
			this.#place();
		}
		return index !== undefined;
	}

	/** Takes away places no row is in, but for some next to one. */
	#tidy(): void {
		const slots = [...this.rows.children];
		let empty = PLACES;
		const far = (slot: Element) => (slot.childElementCount > 0 ? (empty = 0) : ++empty) > PLACES;
		const forward = slots.map(far);
		empty = PLACES;
		const gone = slots.filter((slot, at) => forward[at]! && slot.childElementCount === 0);
		const back = new Set<Element>();
		for (const slot of slots.reverse()) if (far(slot)) back.add(slot);
		for (const slot of gone) if (back.has(slot)) slot.remove();
	}

	/** Lets go of rows far from the view, and of those no longer pinned. */
	#trim(at: number): void {
		if (this.#strays.size > 0) {
			const pinned = this.#drawer.pinned?.();
			for (const key of [...this.#strays]) if (pinned?.has(key) !== true) this.#take(this.#drawn.get(key)!);
		}
		const kept = (this.#options.kept ?? KEPT) * this.#view;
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
		const resting = now - this.#movedAt > REST_MS;
		if (resting) this.speed = 0;
		const took = now - this.#steppedAt;
		this.#steppedAt = now;
		if (took < 500 && !resting) this.#pace += (took - this.#pace) * 0.3;
		const more = this.#band(this.#at, this.speed, resting ? SPEND_RESTING_MS : SPEND_MOVING_MS);
		this.#trim(this.#at);
		this.#range();
		this.#place();
		const waits = resting && !more && this.#prepare(now + SPEND_RESTING_MS);
		if (resting && this.rows.childElementCount > this.#drawn.size + 8 * PLACES) this.#tidy();
		if (more || !resting || waits) this.#wake();
		this.#options.stepped?.(this);
	}

	#wake(): void {
		if (this.#frame !== 0 || this.#stopped) return;
		this.#frame = requestAnimationFrame(() => {
			this.#frame = 0;
			this.#takeWheel();
			this.#step();
		});
	}

	// ---- The reader

	#onScroll = (): void => {
		const at = this.#read();
		this.#moved(at);
		this.#step();
	};

	#moved(at: number): void {
		const now = performance.now();
		if (at !== this.#at) {
			const past = now - this.#lastTime;
			if (past > 4) {
				this.speed = past > REST_MS ? 0 : (at - this.#lastAt) / past;
				this.#lastAt = at;
				this.#lastTime = now;
			}
			this.#movedAt = now;
		}
		this.#at = at;
		this.following = at >= this.#below - AT_END;
	}

	#onTouch = (event: TouchEvent): void => {
		this.#pressed = event.touches.length > 0;
		if (!this.#pressed) this.#wake();
	};

	#onWheel = (event: WheelEvent): void => {
		if (event.ctrlKey || !event.cancelable) return;
		const fresh = event.timeStamp - this.#gesture.at > 100;
		this.#gesture.at = event.timeStamp;
		if (fresh) this.#gesture.held = Math.abs(event.deltaY) >= Math.abs(event.deltaX) && !scrollsItself(event, this.scroller);
		if (!this.#gesture.held) return;
		event.preventDefault();
		if (this.#pending === 0) this.#exact = Math.abs(this.#exact - this.#at) < 1 ? this.#exact : this.#at;
		this.#pending += event.deltaMode === 1 ? event.deltaY * 16 : event.deltaMode === 2 ? event.deltaY * this.#view : event.deltaY;
		this.#wake();
	};

	/** The wheel's way since the last frame: the rows there are drawn first, then the position is written. */
	#takeWheel(): void {
		if (this.#pending === 0) return;
		const by = this.#pending;
		this.#pending = 0;
		const now = performance.now();
		const past = now - this.#lastTime;
		const aim = Math.max(this.start, Math.min(this.#below, this.#exact + by));
		this.speed = past > REST_MS ? 0 : (aim - this.#at) / Math.max(past, 8);
		if (aim === this.#exact) return;
		this.following = aim >= this.#below - AT_END;
		this.#exact = aim;
		this.#at = Math.round(aim);
		this.#movedAt = now;
		this.#lastTime = now;
		this.#band(this.#at, 0, 0);
		this.#range();
		this.#place();
		// Heights found while drawing may have moved the edges in.
		const at = Math.max(this.start, Math.min(this.#below, this.#at));
		this.#write(at);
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
		if (before === 0) this.#at = this.free ? this.#read() : 0;
		this.#follow();
		this.#range();
		if (!this.free) this.#write(this.#at);
		this.#step();
	}
}

/** Empty places for rows. */
function places(): HTMLElement[] {
	return Array.from({ length: PLACES }, () => document.createElement("div"));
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
