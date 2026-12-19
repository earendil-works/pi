// The list's rows by their anchors (`plain-list.tsx`): each row's anchor in order, and the index of the row an anchor
// names, by the row's own anchor or by an alias only one row carries (a streaming answer's key once committed; two
// answers sharing a timestamp share it, and then it names neither). Built once per rows array, one pass.

/** The rows' anchors in order, and each anchor's (and each unambiguous alias's) index. */
export class RowIndex {
	readonly anchors: readonly string[];
	readonly #at = new Map<string, number>();
	/** Each alias's row; `undefined` for one more than one row carries. */
	readonly #aliases = new Map<string, number | undefined>();

	/** The index of `rows`, by `anchorOf` and `aliasOf`. */
	constructor(
		rows: readonly { readonly key: string }[],
		anchorOf: (at: number) => string,
		aliasOf: (at: number) => string | undefined,
	) {
		const anchors: string[] = [];
		for (let at = 0; at < rows.length; at++) {
			const anchor = anchorOf(at);
			anchors.push(anchor);
			this.#at.set(anchor, at);
			const alias = aliasOf(at);
			if (alias !== undefined) this.#aliases.set(alias, this.#aliases.has(alias) ? undefined : at);
		}
		this.anchors = anchors;
	}

	/** The index of the row `key` names: its anchor, or an alias only that row carries. */
	of(key: string): number | undefined {
		return this.#at.get(key) ?? this.#aliases.get(key);
	}
}
