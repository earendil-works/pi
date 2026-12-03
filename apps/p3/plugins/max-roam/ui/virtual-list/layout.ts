// Where a virtual list's rows are: each row's height as measured, or an estimate until it has been, and from those
// the offset of every row from the list's start. Plain arithmetic, without the DOM.

/** The height (px) a row is taken to have before any row has been measured. */
const FIRST_ESTIMATE = 96;
/** The estimate follows the mean of the measured heights once that differs from it by more than this share. */
const ESTIMATE_DRIFT = 0.1;
/** Heights that differ by less than this (px) are the same: sub-pixel noise is not a change. */
const SAME = 0.5;

export class Layout {
	/** The rows' keys, in order. */
	keys: readonly string[] = [];
	#index = new Map<string, number>();
	readonly #heights: Map<string, number>;
	/** Sum and count of the measured heights, for their mean. */
	#sum = 0;
	#count = 0;
	#estimate = FIRST_ESTIMATE;
	/** Offsets of the rows' starts; one more than the rows: the last is the total height. */
	#offsets = new Float64Array(1);

	/**
	 * `heights`: the heights by key, when they are kept outside the layout (to outlive it): those in it are taken as
	 * measured, and it is written as rows are measured.
	 */
	constructor(heights: Map<string, number> = new Map()) {
		this.#heights = heights;
		for (const height of heights.values()) this.#sum += height;
		this.#count = heights.size;
		if (this.#count) this.#estimate = this.#sum / this.#count;
	}

	/** Sets the rows. Their measured heights stay with their keys. */
	setKeys(keys: readonly string[]): void {
		if (keys === this.keys) return;
		this.keys = keys;
		this.#index = new Map(keys.map((key, index) => [key, index]));
		// Heights of rows long gone are dropped once they outnumber the rows.
		if (this.#heights.size > 2 * keys.length + 200)
			for (const [key, height] of this.#heights)
				if (!this.#index.has(key)) {
					this.#heights.delete(key);
					this.#sum -= height;
					this.#count--;
				}
		this.rebuild();
	}

	/** Records a row's measured height. Whether it changed: then `rebuild` is due. */
	measure(key: string, height: number): boolean {
		const before = this.#heights.get(key);
		if (before !== undefined && Math.abs(before - height) < SAME) return false;
		this.#sum += height - (before ?? 0);
		if (before === undefined) this.#count++;
		this.#heights.set(key, height);
		return true;
	}

	/** Computes the offsets anew from the heights. */
	rebuild(): void {
		const mean = this.#count ? this.#sum / this.#count : FIRST_ESTIMATE;
		// Not at every measurement: a new estimate moves every row not measured yet.
		if (Math.abs(mean - this.#estimate) > this.#estimate * ESTIMATE_DRIFT) this.#estimate = mean;
		const offsets = new Float64Array(this.keys.length + 1);
		let offset = 0;
		for (let index = 0; index < this.keys.length; index++) {
			offsets[index] = offset;
			offset += this.#heights.get(this.keys[index]!) ?? this.#estimate;
		}
		offsets[this.keys.length] = offset;
		this.#offsets = offsets;
	}

	/** The height of all rows. */
	get total(): number {
		return this.#offsets[this.keys.length] ?? 0;
	}

	/** Where row `index` starts; with the number of rows, where the last one ends. */
	offset(index: number): number {
		return this.#offsets[Math.min(Math.max(index, 0), this.keys.length)] ?? 0;
	}

	/** A row's index by its key, or undefined when it is not (or no longer) a row. */
	indexOf(key: string): number | undefined {
		return this.#index.get(key);
	}

	/** The row at `offset` from the list's start: the last one starting at or before it. */
	at(offset: number): number {
		let low = 0;
		let high = this.keys.length - 1;
		while (low < high) {
			const middle = (low + high + 1) >> 1;
			if ((this.#offsets[middle] ?? 0) <= offset) low = middle;
			else high = middle - 1;
		}
		return Math.max(low, 0);
	}
}
