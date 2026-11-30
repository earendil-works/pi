// A list's window on an ordered source (ERNDL-1317; design §11 "Lists over an ordered source"): the source's rows from
// the start of its order through the list's end (a position: its end row's values of the order), or all of them while
// it has none. A change of the source reaches it as the source's ops; top-level splices in ascending order are clipped
// to the window (rows taken out before its length, rows put in at or before its end), a row of a key taken out and put
// back becomes its own diff, and the window's rows are one flat copy (D70); any other op takes the rows through the
// end from the new value. `more` reads the source's current value at the call: no load, no queue.

import type { Context } from "../context/index.ts";
import { compareToEnd, endOf, keyOf, type OrderedData, type OrderedEnd } from "../contracts/internal.ts";
import type { Op } from "../delta/index.ts";
import type { JsonValue } from "../json.ts";
import { spliced } from "../store/window-rows.ts";
import { chordMetrics } from "../telemetry.ts";
import { type SpliceKeys, spliceOps } from "./list-ops.ts";
import type { OrderedSource, RowsListener } from "./ordered-source.ts";

/** Where a window opens: a first page, or through an end its list kept. */
export type OrderedFrom = { readonly kind: "first" } | { readonly kind: "end"; readonly end: OrderedEnd | undefined };

/**
 * How a window's rows changed (each inside a batch): taken whole (its first value, a value after a failure, a change
 * the window does not follow by splices), or by `ops` from the rows before.
 */
export type OrderedChange = { readonly kind: "whole" } | { readonly kind: "ops"; readonly ops: Op[] };

/** Who a window tells: its list. */
export interface OrderedWindowOwner {
	shown(window: OrderedWindow, change: OrderedChange): void;
	failed(window: OrderedWindow, error: unknown): void;
	retired(window: OrderedWindow): void;
}

/** A list's window on one ordered source. */
export class OrderedWindow implements RowsListener {
	readonly source: OrderedSource;
	/** The context its list reads under: its work is counted there. */
	readonly context: Context;
	readonly #data: OrderedData;
	readonly #first: number;
	readonly #owner: OrderedWindowOwner;
	readonly #keys: SpliceKeys<WindowSplice>;
	/** Where it opens, until it has rows. */
	readonly #from: OrderedFrom;
	/** Its rows: the source's from its start through its end; `undefined` before its first value. */
	#rows: JsonValue[] | undefined;
	#end: OrderedEnd | undefined;
	/** Whether the source has rows behind its rows (exact). */
	#moreAfter = false;
	/** Requests asked while it could not extend (before its rows, while failed): pages read when it has rows. */
	#asked: number;
	/** The requests it served since it opened, those it opened with included. */
	#took = 0;
	#failed = false;
	#retired = false;

	constructor(
		source: OrderedSource,
		data: OrderedData,
		first: number,
		from: OrderedFrom,
		asked: number,
		owner: OrderedWindowOwner,
		context: Context,
	) {
		this.source = source;
		this.#data = data;
		this.#first = first;
		this.#from = from;
		this.#asked = asked;
		this.#owner = owner;
		this.#keys = new RowKeys(data);
		this.context = context;
	}

	/** Its rows; `undefined` before its first value. */
	get rows(): JsonValue[] | undefined {
		return this.#rows;
	}

	/** Its end, where its list would open again: `undefined` while it shows every row. */
	get end(): OrderedEnd | undefined {
		return this.#end;
	}

	/** Whether rows follow its rows in the source now. */
	get moreAfter(): boolean {
		return this.#moreAfter;
	}

	/** Whether it has rows and its source is not failed: a `more` is read at once. */
	get current(): boolean {
		return this.#rows !== undefined && !this.#failed;
	}

	/** Whether its source's attempt ended: it reads nothing more. */
	get retired(): boolean {
		return this.#retired;
	}

	/** How many requests it served since it opened. */
	get took(): number {
		return this.#took;
	}

	/** Opens on its source, inside a batch: rows it has now are its first value (told to its list). */
	open(): void {
		const start = this.source.open(this);
		switch (start.kind) {
			case "rows":
				this.sourceChanged(start.rows, undefined);
				return;
			case "failed":
				this.sourceFailed(start.error);
				return;
			case "retired":
				this.sourceRetired();
				return;
			case "none":
				return;
		}
	}

	/** Closes it: its source lets go of it. */
	close(): void {
		this.source.close(this);
	}

	/**
	 * One request for `first` rows more: read now from the source's current rows when it can, inside a batch (told to
	 * its list); else kept for its next value.
	 */
	ask(): void {
		if (!this.current) {
			this.#asked++;
			return;
		}
		const ops = this.#extend();
		this.#took++;
		if (ops.length > 0) this.#owner.shown(this, { kind: "ops", ops });
	}

	sourceChanged(rows: readonly JsonValue[], ops: readonly Op[] | undefined): void {
		const change =
			ops === undefined || this.#rows === undefined || this.#failed ? undefined : this.#spliced(rows, ops);
		this.#failed = false;
		if (change === undefined) {
			this.#whole(rows);
			this.#owner.shown(this, { kind: "whole" });
		} else if (change.length > 0) {
			this.#owner.shown(this, { kind: "ops", ops: change });
		}
	}

	sourceFailed(error: unknown): void {
		this.#failed = true;
		this.#owner.failed(this, error);
	}

	sourceRetired(): void {
		this.#retired = true;
		this.#owner.retired(this);
	}

	/**
	 * Its rows taken from `rows` whole: through its end (or a first page when it opens on one), then a page per request
	 * kept meanwhile.
	 */
	#whole(rows: readonly JsonValue[]): void {
		let count: number;
		if (this.#rows === undefined && this.#from.kind === "first") {
			count = Math.min(this.#first, rows.length);
			this.#end = count < rows.length ? endOf(this.#data, rows[count - 1]! as RowFields) : undefined;
		} else {
			if (this.#rows === undefined) this.#end = (this.#from as Extract<OrderedFrom, { kind: "end" }>).end;
			count = this.#through(rows);
		}
		this.#set(rows.slice(0, count), rows.length);
		for (; this.#asked > 0; this.#asked--) {
			this.#extend();
			this.#took++;
		}
	}

	/**
	 * Its rows changed by `ops`, when they are top-level splices of the rows before in ascending order: each clipped to
	 * the window, the window's rows one flat copy when one reached it; the ops of its list's value (none when no splice
	 * reached it and `moreAfter` stays). `undefined` for any other ops: its rows are taken whole.
	 */
	#spliced(rows: readonly JsonValue[], ops: readonly Op[]): Op[] | undefined {
		const before = this.#rows!;
		const length = before.length;
		const end = this.#end;
		const splices: WindowSplice[] = [];
		let shift = 0;
		let next = 0;
		for (const op of ops) {
			if (op[0] !== "p" || op[1].length !== 0) return undefined;
			const [, , atNow, removed, inserted] = op;
			// Where it is in the rows before: the earlier splices' rows put in and taken out shift it.
			const at = atNow - shift;
			if (at < next) return undefined;
			next = at + removed;
			shift += inserted.length - removed;
			if (at > length) continue;
			const taken = Math.min(at + removed, length) - at;
			let put = inserted.length;
			if (end !== undefined) {
				// A sorted run: the rows put in at or before the end are its front.
				put = 0;
				while (put < inserted.length && compareToEnd(this.#data, inserted[put]! as RowFields, end) <= 0) put++;
			}
			if (taken === 0 && put === 0) continue;
			const rowsIn = put === inserted.length ? inserted : inserted.slice(0, put);
			splices.push({ at, removed: { length: taken }, inserted: rowsIn, before });
		}
		const moreAfter = (splices.length === 0 ? length : this.#lengthAfter(splices, length)) < rows.length;
		const listOps: Op[] = [];
		if (splices.length > 0) {
			let listShift = 0;
			for (const splice of splices) {
				const put = splice.inserted as JsonValue[];
				spliceOps(splice, this.#keys, before, put, splice.at + listShift, listOps);
				listShift += put.length - splice.removed.length;
			}
			const after = spliced(before, splices, (index) => splices[index]!.inserted);
			chordMetrics(this.context.telemetry.metrics).counter("chord.ordered.rows_copied").add(after.length);
			this.#rows = after;
		}
		if (moreAfter !== this.#moreAfter) listOps.push(["s", ["moreAfter"], moreAfter]);
		this.#moreAfter = moreAfter;
		return listOps;
	}

	/** The window's length after `splices`. */
	#lengthAfter(splices: readonly WindowSplice[], length: number): number {
		let after = length;
		for (const splice of splices) after += splice.inserted.length - splice.removed.length;
		return after;
	}

	/**
	 * `first` rows more behind the end from the source's current rows, the end moved to the last of them or gone when
	 * none follows: the ops of its list's value (none when nothing came: only the end went).
	 */
	#extend(): Op[] {
		const rows = this.source.rows!;
		const before = this.#rows!;
		if (this.#end === undefined) return [];
		const count = Math.min(before.length + this.#first, rows.length);
		this.#end = count < rows.length ? endOf(this.#data, rows[count - 1]! as RowFields) : undefined;
		if (count === before.length) return [];
		const behind = rows.slice(before.length, count);
		const ops: Op[] = [["p", ["rows"], before.length, 0, behind]];
		this.#set(before.concat(behind), rows.length);
		// It had rows behind it: now it may have none.
		if (count === rows.length) ops.push(["s", ["moreAfter"], false]);
		return ops;
	}

	/** Takes `rows` as its rows, of a source of `length` rows. */
	#set(rows: JsonValue[], length: number): void {
		chordMetrics(this.context.telemetry.metrics).counter("chord.ordered.rows_copied").add(rows.length);
		this.#rows = rows;
		this.#moreAfter = rows.length < length;
	}

	/** How many of `rows` are at or before its end (all without one): a binary search. */
	#through(rows: readonly JsonValue[]): number {
		const end = this.#end;
		if (end === undefined) return rows.length;
		let low = 0;
		let high = rows.length;
		while (low < high) {
			const middle = (low + high) >>> 1;
			if (compareToEnd(this.#data, rows[middle]! as RowFields, end) <= 0) low = middle + 1;
			else high = middle;
		}
		return low;
	}
}

/** A row as the order reads it (the member's declaration checked its fields). */
type RowFields = { readonly [field: string]: unknown };

/** A splice of a window's rows: at `at` of `before` (the rows before), `removed.length` taken out, `inserted` put in. */
type WindowSplice = {
	readonly at: number;
	readonly removed: { readonly length: number };
	readonly inserted: readonly JsonValue[];
	readonly before: readonly JsonValue[];
};

/** How a window's splices tell rows apart: by the member's key. */
class RowKeys implements SpliceKeys<WindowSplice> {
	readonly #data: OrderedData;

	constructor(data: OrderedData) {
		this.#data = data;
	}

	removed(splice: WindowSplice, at: number): unknown {
		return keyOf(this.#data, splice.before[splice.at + at]! as RowFields);
	}

	inserted(splice: WindowSplice, at: number): unknown {
		return keyOf(this.#data, splice.inserted[at]! as RowFields);
	}
}
