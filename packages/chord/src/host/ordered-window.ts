// A list's window on an ordered source (ERNDL-1317; design §11 "Lists over an ordered source"): the source's rows from
// the start of its order through the list's end (a position: its end row's values of the order), or all of them while
// it has none. A change of the source reaches it as the source's splices of the rows before (read once at the source,
// `ascendingSplices`); the window walks them only as far as the new sorted rows can still reach it, clips each to
// itself (rows taken out before its length, rows put in at or before its end), a row of a key taken out and put back
// becomes its own diff, and its rows are one flat copy (D70); a change that is no splices takes the rows through the
// end from the new value. `more` reads the source's current rows at the call: no load, no queue. Over a source of the
// owner's values (`project`, ERNDL-1381) the window's rows are the projections of the values it shows: a value is
// projected when it enters the window (a first value, a change, a `more`), and besides only to compare it with the end
// (the first value past the end of a splice at the window's last row, the probes of a search through a kept end).
// When its source's input changes (`self.ordered(over, attach)`, ERNDL-1399) it starts again as a first page of the
// new input, its list moving it to that read.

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
import type { WindowPages } from "../store/window.ts";
import { spliced } from "../store/window-rows.ts";
import { chordMetrics } from "../telemetry.ts";
import { type SpliceKeys, spliceOps } from "./list-ops.ts";
import type { OrderedRead } from "./list-requests.ts";
import type { OrderedRowsValue, OrderedSource, Projection, RowsListener, SourceSplice } from "./ordered-source.ts";

/** Where a window opens: a first page, or through an end its list kept (`undefined`: it showed every row). */
export type OrderedFrom = { readonly kind: "first" } | { readonly kind: "end"; readonly end: OrderedEnd | undefined };

/**
 * How a window's rows changed (each inside a batch): taken whole (its first value, a value after a failure, a change
 * that is no splices), or by `ops` from the rows before.
 */
export type OrderedChange = { readonly kind: "whole" } | { readonly kind: "ops"; readonly ops: Op[] };

/**
 * Why a window has no current rows: its source failed (the source reports it, once), or a row of its own could not be
 * made (a `project` that threw: its list reports it, as a SQL list's mapping that throws).
 */
export type WindowFailure =
	| { readonly kind: "source"; readonly error: unknown }
	| { readonly kind: "row"; readonly error: unknown };

/** Who a window tells: its list. */
export interface OrderedWindowOwner {
	shown(window: OrderedWindow, change: OrderedChange): void;
	failed(window: OrderedWindow, failure: WindowFailure): void;
	retired(window: OrderedWindow): void;
	/** Its source's input changed: the list starts it again for the new read (`OrderedWindow.restart`). */
	restarted(window: OrderedWindow): void;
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
	/** The context its list reads under: its work is counted there. */
	readonly context: Context;
	readonly #pages: WindowPages;
	readonly #owner: OrderedWindowOwner;
	/** The member's order and key. */
	readonly #data: OrderedData;
	readonly #keys: RowKeys;
	/** How its source's values become its rows (`undefined`: they are its rows). */
	readonly #project: Projection | undefined;
	/** What it reads: the provider, the member, its order and the source's input (what its end is a position of). */
	#read: OrderedRead;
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
		pages: WindowPages,
		from: OrderedFrom,
		asked: number,
		owner: OrderedWindowOwner,
		context: Context,
	) {
		this.source = source;
		this.#read = read;
		this.#pages = pages;
		this.#firstPage = from.kind === "first";
		this.#end = from.kind === "end" ? from.end : undefined;
		this.#asked = asked;
		this.#owner = owner;
		this.#data = read.order;
		this.#keys = new RowKeys(read.order);
		this.#project = source.project;
		this.context = context;
	}

	/** What it reads now (`OrderedRead`). */
	get read(): OrderedRead {
		return this.#read;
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

	/**
	 * Whether it waits for its first value (it opened, or started again for a new input) and has not failed: a `more`
	 * now is one of the pages that value shows.
	 */
	get opening(): boolean {
		return this.#rows === undefined && !this.#failed && !this.#retired;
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
		let ops: Op[];
		try {
			ops = this.#extend();
		} catch (error) {
			if (!(error instanceof Unprojected)) throw error;
			// Its rows unchanged; it fails as below, the request kept for the value that heals it (a failed list's `more`).
			this.#asked++;
			this.#rowFailed(error);
			return;
		}
		this.#took++;
		if (ops.length > 0) this.#owner.shown(this, { kind: "ops", ops });
	}

	sourceChanged(rows: OrderedRowsValue, splices: readonly SourceSplice[] | undefined): void {
		const before = this.#rows;
		let ops: Op[] | undefined;
		try {
			ops = splices === undefined || before === undefined || this.#failed ? undefined : this.#follow(rows, splices);
			if (ops === undefined) this.#whole(rows);
		} catch (error) {
			if (!(error instanceof Unprojected)) throw error;
			// A `project` threw (the owner's code, as a SQL list's mapping that throws on a loaded row): nothing of the
			// window changed; its list fails with its last rows (and reports it once per failure episode), and the next
			// value heals it, taken whole.
			this.#rowFailed(error);
			return;
		}
		this.#failed = false;
		if (ops === undefined) this.#owner.shown(this, { kind: "whole" });
		else if (ops.length > 0) this.#owner.shown(this, { kind: "ops", ops });
	}

	sourceFailed(error: unknown): void {
		this.#failed = true;
		this.#owner.failed(this, { kind: "source", error });
	}

	/** A `project` threw (`Unprojected`): it fails as for its source, its own failure (the next value heals it). */
	#rowFailed(thrown: Unprojected): void {
		this.#failed = true;
		this.#owner.failed(this, { kind: "row", error: thrown.error });
	}

	sourceRetired(): void {
		this.#retired = true;
		this.#owner.retired(this);
	}

	sourceRestarted(): void {
		this.#owner.restarted(this);
	}

	/**
	 * Starts again as a window opening on a first page of `read` (its source's new input), with `asked` requests: no
	 * rows, no end, no failure; its list keeps its value until the first value of the new input.
	 */
	restart(read: OrderedRead, asked: number): void {
		this.#read = read;
		this.#rows = undefined;
		this.#firstPage = true;
		this.#end = undefined;
		this.#moreAfter = false;
		this.#asked = asked;
		this.#took = 0;
		this.#failed = false;
	}

	/**
	 * Its rows taken from `rows` whole: a first page when it opens on one, else the rows through its end; then the pages of
	 * the requests kept meanwhile, all served, the rows one slice (D70: one copy, whatever the number of pages).
	 */
	#whole(rows: OrderedRowsValue): void {
		const asked = this.#asked;
		let count: number;
		// Whether the end moves: a first page, and each page after it, moves it `first` rows on, or lets it go when none
		// follows; a kept end with no page asked stays.
		let moves: boolean;
		if (this.#firstPage) {
			count = pageRows(this.#pages, 1 + asked, rows.length);
			moves = true;
		} else {
			count = this.#through(rows);
			moves = asked > 0 && this.#end !== undefined;
			if (moves) count = Math.min(count + pageRows(this.#pages, asked, rows.length), rows.length);
		}
		// Projected before anything changes: a `project` that throws leaves the window as it was.
		const shown = this.#rowsOf(rows, 0, count);
		this.#firstPage = false;
		if (moves) this.#end = count < rows.length ? endOf(this.#data, fields(shown[count - 1])) : undefined;
		this.#took += asked;
		this.#asked = 0;
		this.#set(shown, rows.length);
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
	 * The splices that reach the window, clipped to it: in each, the rows taken out before its length and the rows put in
	 * at or before its end (a sorted run: its front), at its place in the window (a splice behind its rows puts its rows
	 * in at its length: every row between went out). The new rows are sorted, so the walk stops at the first row past
	 * the end that stays: an unchanged row behind the window's rows and every splice taken out before it, or a row put
	 * in past the end once no splice can take a window row out any more. Each splice reaching it costs a comparison per
	 * row it puts in, and one for the first past the end (each projected first, over a source of the owner's values).
	 * Correct for any splices in ascending order; bounded by the
	 * splices that reach it and at most two more (one at its length, the first past it) because the source reads
	 * touching splices as one (`ascendingSplices`): an unchanged row stands between two splices, so the walk stops at
	 * the first behind the window's rows.
	 */
	#clipped(before: readonly JsonValue[], splices: readonly SourceSplice[]): WindowSplice[] {
		const length = before.length;
		const end = this.#end;
		const reached: WindowSplice[] = [];
		// How far the rows before are taken out without a gap from the window's rows on: a splice at or before it is
		// not behind an unchanged row past the end.
		let reach = length;
		// Whether a row put in is past the end: no row put in after it reaches the window (the rows are sorted).
		let past = false;
		for (const { at, removed, inserted } of splices) {
			if (at > reach || (past && at >= length)) break;
			reach = Math.max(reach, at + removed);
			const taken = Math.max(Math.min(at + removed, length) - at, 0);
			let rowsIn: readonly JsonValue[];
			if (past) rowsIn = NO_ROWS;
			else if (end === undefined) rowsIn = this.#rowsIn(inserted);
			else {
				const fit = this.#fitting(inserted, end);
				rowsIn = fit.rows;
				past = fit.past;
			}
			if (taken === 0 && rowsIn.length === 0) continue;
			reached.push({ at: Math.min(at, length), removed: { length: taken }, inserted: rowsIn, before });
		}
		return reached;
	}

	/**
	 * The rows of `values` (sorted) at or before `end`, and whether one is past it: the values themselves (no copy when
	 * all are in: ops take them as given), or their projections, the first past the end projected to compare it.
	 */
	#fitting(
		values: readonly unknown[],
		end: OrderedEnd,
	): { readonly rows: readonly JsonValue[]; readonly past: boolean } {
		const project = this.#project;
		if (project === undefined) {
			const rows = asRows(values);
			let put = 0;
			while (put < rows.length && compareToEnd(this.#data, fields(rows[put]), end) <= 0) put++;
			return { rows: put === rows.length ? rows : rows.slice(0, put), past: put < rows.length };
		}
		const rows: JsonValue[] = [];
		for (const value of values) {
			const row = this.#projected(project, value);
			if (compareToEnd(this.#data, fields(row), end) > 0) return { rows, past: true };
			rows.push(row);
		}
		return { rows, past: false };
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
		const count = Math.min(before.length + pageRows(this.#pages, 1, rows.length), rows.length);
		const behind = this.#rowsOf(rows, before.length, count);
		// With rows behind the new end, `first` rows came: the last of them is the end.
		this.#end = count < rows.length ? endOf(this.#data, fields(behind[behind.length - 1])) : undefined;
		if (count === before.length) return [];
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
		const project = this.#project;
		while (low < high) {
			const middle = (low + high) >>> 1;
			const row = project === undefined ? asRows(rows)[middle] : this.#projected(project, rows[middle]);
			if (compareToEnd(this.#data, fields(row), end) <= 0) low = middle + 1;
			else high = middle;
		}
		return low;
	}

	/** The rows of the source's values `from` to `to`: a slice of them, or (`project`) their projections. */
	#rowsOf(values: readonly unknown[], from: number, to: number): JsonValue[] {
		const project = this.#project;
		if (project === undefined) return asRows(values).slice(from, to);
		const projected = chordMetrics(this.context.telemetry.metrics).counter("chord.ordered.projected");
		const rows = new Array<JsonValue>(to - from);
		for (let at = from; at < to; at++) {
			// Counted as it is made: one that throws counts, as the ones before it.
			projected.add(1);
			rows[at - from] = projectedBy(project, values[at]);
		}
		return rows;
	}

	/** The rows of the values a splice puts in: as given (no copy: ops take them as given), or their projections. */
	#rowsIn(values: readonly unknown[]): readonly JsonValue[] {
		return this.#project === undefined ? asRows(values) : this.#rowsOf(values, 0, values.length);
	}

	/** `value` projected to its row (counted: `chord.ordered.projected`). */
	#projected(project: Projection, value: unknown): JsonValue {
		chordMetrics(this.context.telemetry.metrics).counter("chord.ordered.projected").add(1);
		return projectedBy(project, value);
	}
}

/** What a `project` threw, carried out of the window's work (told apart from Chord's own throws), never further. */
class Unprojected {
	readonly error: unknown;

	constructor(error: unknown) {
		this.error = error;
	}
}

/** `value`'s row by `project` (the owner's code): what it throws comes out as `Unprojected`. */
function projectedBy(project: Projection, value: unknown): JsonValue {
	try {
		return project(value);
	} catch (error) {
		throw new Unprojected(error);
	}
}

/** No rows: what a splice past the end puts in. */
const NO_ROWS: readonly JsonValue[] = [];

/** A plain source's values: the member's rows themselves (only a source over the owner's values projects them). */
function asRows(values: readonly unknown[]): readonly JsonValue[] {
	return values as readonly JsonValue[];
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

/** The rows `count` pages take of a source of `total` rows: every row for a whole list. */
function pageRows(pages: WindowPages, count: number, total: number): number {
	return pages.kind === "whole" ? total : Math.min(pages.first * count, total);
}
