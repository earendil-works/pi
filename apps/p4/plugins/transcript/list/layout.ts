// The list's layout (pure, no DOM): each row's height and offset from the top, in a `Float64Array`.
// Built again when the rows change (one pass), kept when only heights change (the offsets after the row update in
// place); the rows overlapping a band of pixels are found by binary search. It tells measured heights from estimates,
// so the estimator learns from a row's first measurement only (`virtual-list.tsx`).

/** Where each row sits: its key, height and offset; the total height. */
export class Layout {
	readonly keys: readonly string[];
	readonly #heights: Float64Array;
	/** `#offsets[i]` is row i's top; `#offsets[length]` the total height. */
	readonly #offsets: Float64Array;
	/** 1 where a row's height was measured, 0 where it is an estimate. */
	readonly #measured: Uint8Array;
	readonly #index = new Map<string, number>();
	readonly #aliases = new Map<string, number | undefined>();
	/** The first row whose offset is stale (heights changed before it); `length + 1` when none is. */
	#stale: number;

	/** The layout of rows `keys`, with measured heights kept by primary key or a unique alias. */
	constructor(
		keys: readonly string[],
		measured: ReadonlyMap<string, number>,
		estimate: (index: number) => number,
		aliasAt?: (index: number) => string | undefined,
		/** Older anchors that locate the row but do not predict its height. */
		formerAt?: (index: number) => string | undefined,
	) {
		this.keys = keys;
		this.#heights = new Float64Array(keys.length);
		this.#offsets = new Float64Array(keys.length + 1);
		this.#measured = new Uint8Array(keys.length);
		for (let i = 0; i < keys.length; i++) {
			this.#index.set(keys[i]!, i);
			this.#alias(aliasAt?.(i), i);
			this.#alias(formerAt?.(i), i);
		}
		for (let i = 0; i < keys.length; i++) {
			const alias = aliasAt?.(i);
			const kept =
				measured.get(keys[i]!) ??
				(alias !== undefined && this.indexOf(alias) === i ? measured.get(alias) : undefined);
			if (kept === undefined) this.#heights[i] = estimate(i);
			else {
				this.#heights[i] = kept;
				this.#measured[i] = 1;
			}
			this.#offsets[i + 1] = this.#offsets[i]! + this.#heights[i]!;
		}
		this.#stale = keys.length + 1;
	}

	#alias(key: string | undefined, index: number): void {
		if (key !== undefined) this.#aliases.set(key, this.#aliases.has(key) ? undefined : index);
	}

	get length(): number {
		return this.keys.length;
	}

	/** The rows' total height. */
	get total(): number {
		this.#refresh();
		return this.#offsets[this.keys.length]!;
	}

	/** Row `key`'s index, by its current key or a unique alias. */
	indexOf(key: string): number | undefined {
		return this.#index.get(key) ?? this.#aliases.get(key);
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

	/** Whether row `index`'s height was measured (else it is an estimate). */
	isMeasured(index: number): boolean {
		return this.#measured[index] === 1;
	}

	/** Row `index` measured `height` high; whether that changed the layout (its height, or an estimate measured). */
	setHeight(index: number, height: number): boolean {
		const before = this.#heights[index]!;
		const estimated = this.#measured[index] === 0;
		this.#measured[index] = 1;
		if (before === height) return estimated;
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

	#refresh(): void {
		if (this.#stale > this.keys.length) return;
		for (let i = this.#stale; i <= this.keys.length; i++)
			this.#offsets[i] = this.#offsets[i - 1]! + this.#heights[i - 1]!;
		this.#stale = this.keys.length + 1;
	}
}
