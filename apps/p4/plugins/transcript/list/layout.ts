// The list's layout (pure, no DOM): each row's height, measured or estimated, and its offset from the top, in a
// `Float64Array`; which rows overlap a band of pixels by binary search. Built again when the rows change (a commit, a
// page: one pass), kept when only heights change (a measurement updates the offsets after the row, in place).

/** Where each row sits: its key, height and offset; the total height. */
export class Layout {
	readonly keys: readonly string[];
	readonly #heights: Float64Array;
	/** `#offsets[i]` is row i's top; `#offsets[length]` the total height. */
	readonly #offsets: Float64Array;
	readonly #index = new Map<string, number>();
	/** The first row whose offset is stale (heights changed before it); `length + 1` when none is. */
	#stale: number;

	/** The layout of rows `keys`, each `heightOf(key, i)` high. */
	constructor(keys: readonly string[], heightOf: (key: string, index: number) => number) {
		this.keys = keys;
		this.#heights = new Float64Array(keys.length);
		this.#offsets = new Float64Array(keys.length + 1);
		for (let i = 0; i < keys.length; i++) {
			this.#heights[i] = heightOf(keys[i]!, i);
			this.#offsets[i + 1] = this.#offsets[i]! + this.#heights[i]!;
			this.#index.set(keys[i]!, i);
		}
		this.#stale = keys.length + 1;
	}

	get length(): number {
		return this.keys.length;
	}

	/** The rows' total height. */
	get total(): number {
		this.#refresh();
		return this.#offsets[this.keys.length]!;
	}

	/** Row `key`'s index, or `undefined`. */
	indexOf(key: string): number | undefined {
		return this.#index.get(key);
	}

	/** Row `index`'s top. */
	offset(index: number): number {
		this.#refresh();
		return this.#offsets[index]!;
	}

	/** Row `index`'s height. */
	height(index: number): number {
		return this.#heights[index]!;
	}

	/** Sets row `index`'s height; whether it changed. */
	setHeight(index: number, height: number): boolean {
		if (this.#heights[index] === height) return false;
		this.#heights[index] = height;
		this.#stale = Math.min(this.#stale, index + 1);
		return true;
	}

	/** The index of the row at pixel `y` (the last row for `y` past the end, 0 before the start). */
	rowAt(y: number): number {
		this.#refresh();
		let low = 0;
		let high = this.keys.length - 1;
		while (low < high) {
			const middle = (low + high + 1) >> 1;
			if (this.#offsets[middle]! <= y) low = middle;
			else high = middle - 1;
		}
		return Math.max(low, 0);
	}

	/** The rows overlapping pixels `top` to `bottom`: `[first, end)`. */
	range(top: number, bottom: number): readonly [number, number] {
		if (this.keys.length === 0) return [0, 0];
		return [this.rowAt(top), Math.min(this.rowAt(bottom) + 1, this.keys.length)];
	}

	/**
	 * The height of this layout's rows that `other` only lost (by key): 0 when a row also arrived in `other`, as rows
	 * then were replaced, not removed.
	 */
	heightRemoved(other: Layout): number {
		let height = 0;
		let left = 0;
		for (let i = 0; i < this.keys.length; i++) {
			if (other.indexOf(this.keys[i]!) !== undefined) continue;
			height += this.#heights[i]!;
			left++;
		}
		return other.length === this.keys.length - left ? height : 0;
	}

	#refresh(): void {
		if (this.#stale > this.keys.length) return;
		for (let i = this.#stale; i <= this.keys.length; i++)
			this.#offsets[i] = this.#offsets[i - 1]! + this.#heights[i - 1]!;
		this.#stale = this.keys.length + 1;
	}
}
