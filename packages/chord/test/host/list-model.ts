// A reference model of what a list promises (decision "A list is its query's rows through one end", ERNDL-1177): the
// list is the query's rows from the start of its order through one end, or all of them while it has none. Trivially
// correct: every transition is computed from the true order after the commit.

/** A row as the model orders it: `position` is its place in the query's order. */
export type ModelRow = { readonly id: string };

/** Orders two rows as the query does: negative when `a` comes first; never 0 for two rows (a total order). */
export type Compare<R> = (a: R, b: R) => number;

export class ListModel<R extends ModelRow> {
	readonly first: number;
	readonly #compare: Compare<R>;
	/** What the list shows. */
	rows: readonly R[] = [];
	/** The last row the list's range takes, as it was when the end was set; `undefined`: the whole order. */
	end: R | undefined;

	constructor(first: number, compare: Compare<R>) {
		this.first = first;
		this.#compare = compare;
	}

	get moreAfter(): boolean {
		return this.end !== undefined;
	}

	/** A first page: the list opens, or its arguments or order changed. `truth`: the query's rows in order. */
	open(truth: readonly R[]): void {
		this.rows = truth.slice(0, this.first);
		this.end = truth.length > this.first ? this.rows.at(-1) : undefined;
	}

	/** A commit, or a restart from the end: the rows through `end` (every row that arrived in front of it included). */
	commit(truth: readonly R[]): void {
		this.rows = this.#through(truth);
	}

	/** `more`: the next `first` rows behind `end`; the end moves to the last of them, or goes when none is left. */
	more(truth: readonly R[]): void {
		const end = this.end;
		if (end === undefined) return;
		const behind = truth.filter((row) => this.#compare(row, end) > 0);
		const taken = behind.slice(0, this.first);
		this.rows = [...this.#through(truth), ...taken];
		this.end = behind.length > this.first ? taken.at(-1) : undefined;
	}

	/** The model as a list that shows `rows` would be (a differential test goes on after a mismatch). */
	resync(rows: readonly R[], moreAfter: boolean): void {
		this.rows = rows;
		this.end = moreAfter ? rows.at(-1) : undefined;
	}

	#through(truth: readonly R[]): readonly R[] {
		const end = this.end;
		return end === undefined ? truth : truth.filter((row) => this.#compare(row, end) <= 0);
	}
}
