// The rows' identity cache (the performance rule): an unchanged row stays the same object, so its memoized component
// skips. Keys not seen in a pass are dropped at its end, so the cache holds what the transcript holds.

/** Rows by key, each with the inputs it was built from. */
export class RowCache<R> {
	#rows = new Map<string, { readonly inputs: readonly unknown[]; readonly row: R }>();
	#seen = new Map<string, { readonly inputs: readonly unknown[]; readonly row: R }>();

	/** The row of `key` built from `inputs`: the kept one when every input is the same, else `build()`'s. */
	row(key: string, inputs: readonly unknown[], build: () => R): R {
		const kept = this.#rows.get(key) ?? this.#seen.get(key);
		const row =
			kept !== undefined &&
			kept.inputs.length === inputs.length &&
			kept.inputs.every((input, i) => input === inputs[i])
				? kept.row
				: build();
		this.#seen.set(key, row === kept?.row ? kept : { inputs, row });
		return row;
	}

	/** Ends a pass: keeps only the rows it asked for. */
	sweep(): void {
		this.#rows = this.#seen;
		this.#seen = new Map();
	}
}
