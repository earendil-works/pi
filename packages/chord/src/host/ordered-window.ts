// A list's window on an ordered source (ERNDL-1317; design §11 "Lists over an ordered source"): the source's rows from
// the start of its order through the list's end (a position: its end row's values of the order), or all of them while
// it has none. A change of the source reaches it as the source's splices of the rows before (read once at the source,
// `splicesOf`); the window walks them only until the first one past its rows, clips each to itself (rows taken out
// before its length, rows put in at or before its end), a row of a key taken out and put back becomes its own diff,
// and its rows are one flat copy (D70); a change that is no splices takes the rows through the end from the new value.
// `more` reads the source's current rows at the call: no load, no queue.

import type { Context } from "../context/index.ts";
import {
	compareToEnd,
	endOf,
	keyOf,
	type OrderedData,
	type OrderedEnd,
	type RowFields,
	sameKey,
} from "../contracts/internal.ts";
import type { Op } from "../delta/index.ts";
import type { JsonValue } from "../json.ts";
import { spliced } from "../store/window-rows.ts";
import { chordMetrics } from "../telemetry.ts";
import { type SpliceKeys, spliceOps } from "./list-ops.ts";
import type { OrderedRead } from "./list-requests.ts";
import type { OrderedRowsValue, OrderedSource, RowsListener, SourceSplice } from "./ordered-source.ts";

/** Where a window opens: a first page, or through an end its list kept (`undefined`: it showed every row). */
export type OrderedFrom = { readonly kind: "first" } | { readonly kind: "end"; readonly end: OrderedEnd | undefined };

/**
 * How a window's rows changed (each inside a batch): taken whole (its first value, a value after a failure, a change
 * that is no splices), or by `ops` from the rows before.
 */
export type OrderedChange = { readonly kind: "whole" } | { readonly kind: "ops"; readonly ops: Op[] };

/** Who a window tells: its list. */
export interface OrderedWindowOwner {
	shown(window: OrderedWindow, change: OrderedChange): void;
	failed(window: OrderedWindow, error: unknown): void;
	retired(window: OrderedWindow): void;
}

/** A splice of a window's rows: at `at` of `before` (its rows before), `removed.length` taken out, `inserted` put in. */
type WindowSplice = {
	readonly at: number;
	readonly removed: { readonly length: number };
	readonly inserted: readonly JsonValue[];
	readonly before: readonly JsonValue[];
};

/** A list's window on one ordered source. */
export class OrderedWindow implements RowsListener {
	readonly source: OrderedSource;
	/** What it reads: the provider object, the member and its order (what its end is a position of). */
	readonly read: OrderedRead;
	/** The context its list reads under: its work is counted there. */
	readonly context: Context;
	readonly #first: number;
	readonly #owner: OrderedWindowOwner;
	/** The member's order and key. */
	readonly #data: OrderedData;
	readonly #keys: RowKeys;
	/** Whether it opens on a first page (no kept end); taken once it has rows. */
	#firstPage: boolean;
	/** Its rows: the source's from its start through its end; `undefined` before its first value. */
	#rows: JsonValue[] | undefined;
	/** Its end: a kept end from the start (also before its first value), else set by its first page and `more`. */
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
		read: OrderedRead,
		first: number,
		from: OrderedFrom,
		asked: number,
		owner: OrderedWindowOwner,
		context: Context,
	) {
		this.source = source;
		this.read = read;
		this.#first = first;
		this.#firstPage = from.kind === "first";
		this.#end = from.kind === "end" ? from.end : undefined;
		this.#asked = asked;
		this.#owner = owner;
		this.#data = read.order;
		this.#keys = new RowKeys(read.order);
		this.context = context;
	}

	/** Its rows; `undefined` before its first value. */
	get rows(): JsonValue[] | undefined {
		return this.#rows;
	}

	/**
	 * Its end, where its list would open again: `undefined` while it shows every row. Opened through a kept end, it is
	 * that end from the start, before its first value too.
	 */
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

	sourceChanged(rows: OrderedRowsValue, splices: readonly SourceSplice[] | undefined): void {
		const before = this.#rows;
		const ops =
			splices === undefined || before === undefined || this.#failed ? undefined : this.#follow(rows, splices);
		this.#failed = false;
		if (ops === undefined) {
			this.#whole(rows);
			this.#owner.shown(this, { kind: "whole" });
		} else if (ops.length > 0) {
			this.#owner.shown(this, { kind: "ops", ops });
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
	 * Its rows taken from `rows` whole: a first page when it opens on one, else the rows through its end; then the pages of
	 * the requests kept meanwhile, all served, the rows one slice (D70: one copy, whatever the number of pages).
	 */
	#whole(rows: OrderedRowsValue): void {
		let count: number;
		if (this.#firstPage) {
			this.#firstPage = false;
			count = Math.min(this.#first, rows.length);
			this.#end = count < rows.length ? endOf(this.#data, fields(rows[count - 1])) : undefined;
		} else {
			count = this.#through(rows);
		}
		const asked = this.#asked;
		if (asked > 0 && this.#end !== undefined) {
			// Each page moves the end `first` rows on, or lets it go when none follows.
			count = Math.min(count + asked * this.#first, rows.length);
			this.#end = count < rows.length ? endOf(this.#data, fields(rows[count - 1])) : undefined;
		}
		this.#took += asked;
		this.#asked = 0;
		this.#set(rows.slice(0, count), rows.length);
	}

	/**
	 * Its rows changed by `splices` (of the rows before, in ascending order): clipped to the window, the window's rows
	 * one flat copy when one reached it; the ops of its list's value (none when no splice reached it and `moreAfter`
	 * stays).
	 */
	#follow(rows: OrderedRowsValue, splices: readonly SourceSplice[]): Op[] {
		const before = this.#rows!;
		const reached = this.#clipped(before, splices);
		let length = before.length;
		for (const splice of reached) length += splice.inserted.length - splice.removed.length;
		const moreAfter = length < rows.length;
		const ops: Op[] = [];
		if (reached.length > 0) this.#splice(before, reached, ops);
		if (moreAfter !== this.#moreAfter) ops.push(["s", ["moreAfter"], moreAfter]);
		this.#moreAfter = moreAfter;
		return ops;
	}

	/**
	 * The splices that reach the window, clipped to it: walked until the first past its rows (the splices ascend, so
	 * every later one is past them too); in each, the rows taken out before its length and the rows put in at or before
	 * its end (a sorted run: its front).
	 */
	#clipped(before: readonly JsonValue[], splices: readonly SourceSplice[]): WindowSplice[] {
		const length = before.length;
		const end = this.#end;
		const reached: WindowSplice[] = [];
		for (const { at, removed, inserted } of splices) {
			if (at > length) break;
			const taken = Math.min(at + removed, length) - at;
			let put = inserted.length;
			if (end !== undefined) {
				put = 0;
				while (put < inserted.length && compareToEnd(this.#data, fields(inserted[put]), end) <= 0) put++;
			}
			if (taken === 0 && put === 0) continue;
			const rowsIn = put === inserted.length ? inserted : inserted.slice(0, put);
			reached.push({ at, removed: { length: taken }, inserted: rowsIn, before });
		}
		return reached;
	}

	/** Applies `reached` to the window's rows (one flat copy) and appends their ops to `ops`. */
	#splice(before: readonly JsonValue[], reached: readonly WindowSplice[], ops: Op[]): void {
		let shift = 0;
		for (const splice of reached) {
			// Ops are immutable by convention: an op takes the source's rows as they are, no copy.
			const put = splice.inserted as JsonValue[];
			spliceOps(splice, this.#keys, before, put, splice.at + shift, ops);
			shift += put.length - splice.removed.length;
		}
		const after = spliced(before, reached, (index) => reached[index]!.inserted);
		chordMetrics(this.context.telemetry.metrics).counter("chord.ordered.rows_copied").add(after.length);
		this.#rows = after;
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
		this.#end = count < rows.length ? endOf(this.#data, fields(rows[count - 1])) : undefined;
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
	#through(rows: OrderedRowsValue): number {
		const end = this.#end;
		if (end === undefined) return rows.length;
		let low = 0;
		let high = rows.length;
		while (low < high) {
			const middle = (low + high) >>> 1;
			if (compareToEnd(this.#data, fields(rows[middle]), end) <= 0) low = middle + 1;
			else high = middle;
		}
		return low;
	}
}

/** A row of an ordered member as its order reads it: an object (the member's row is an `obj(...)`, its fields checked). */
function fields(row: JsonValue | undefined): RowFields {
	return row as RowFields;
}

/** How a window's splices tell rows apart: by the member's key, compared field by field where a pair is compared. */
class RowKeys implements SpliceKeys<WindowSplice> {
	readonly #data: OrderedData;

	constructor(data: OrderedData) {
		this.#data = data;
	}

	removed(splice: WindowSplice, at: number): unknown {
		return keyOf(this.#data, fields(splice.before[splice.at + at]));
	}

	inserted(splice: WindowSplice, at: number): unknown {
		return keyOf(this.#data, fields(splice.inserted[at]));
	}

	sameKey(splice: WindowSplice): boolean {
		return sameKey(this.#data, fields(splice.before[splice.at]), fields(splice.inserted[0]));
	}
}
