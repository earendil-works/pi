// A list's window (decision "A list is its query's rows through one end", ERNDL-1177): the rows of a query's order
// from its start through one end position, or all of them while it has none. Its first run reads a first page; a
// later run the rows through the end (no limit: every row a commit brought into the range is in), and `first` rows
// behind it per `more` asked since. A commit follows its written rows instead of running: the query's own statement
// restricted to the rows each written row pairs with, applied to the rows the window has. A read of this kind is
// registered as any other (`read.ts`); this file is what it reads.

import type { SqliteValue } from "../sqlite/index.ts";
import type { chordMetrics } from "../telemetry.ts";
import { compareScalar } from "./evaluate.ts";
import type { ReadExecutor, ReadResult } from "./read.ts";
import {
	identity,
	identityOf,
	type Position,
	type Range,
	type ReadPlan,
	type StoredRead,
	type Use,
} from "./read-plan.ts";
import type { Scalar } from "./rows.ts";
import type { Change } from "./skip.ts";

/**
 * Where a window stands after a run: its end (`undefined`: the whole order) and how many `more` requests the run had
 * taken (a run takes the ones asked since).
 */
export type WindowState = { readonly end: Position | undefined; readonly mores: number };

/**
 * Where a window opens: a first page, or from the end a list kept (`undefined`: it showed the whole order); either with
 * the `more` requests its list had asked of the same read and no window took yet (`asked`: its first run takes them).
 */
export type WindowFrom =
	| { readonly kind: "first"; readonly asked: number }
	| { readonly kind: "end"; readonly end: Position | undefined; readonly asked: number };

/** A window's read: `first` rows per page; its first run reads a first page, or through the end it opens `from`. */
export type WindowKind = { readonly kind: "window"; readonly first: number; readonly from: WindowFrom };

/** The rows a window's run leaves it with, and where it stands. */
export type WindowRun = { readonly rows: readonly StoredRead[]; readonly state: WindowState };

/** All rows: SQLite's `LIMIT -1`. */
const ALL = -1;

/**
 * One run of a window on `reader`: a first page (`before` undefined) and `first` rows more per `more` asked of it,
 * else the rows through `before`'s end and `first` rows behind it per `more` asked since (`mores`); one row more as
 * the witness that the order goes on.
 */
export async function runWindow(
	plan: ReadPlan,
	first: number,
	before: WindowState | undefined,
	mores: number,
	reader: ReadExecutor,
	metrics: ReturnType<typeof chordMetrics>,
): Promise<WindowRun> {
	if (before === undefined) {
		// A first page, and the pages asked of it before it ran (a `more` asked of a window still opening).
		const pages = (mores + 1) * first;
		const rows = await select(plan, { limit: pages + 1 }, reader, metrics);
		if (rows.length <= pages) return { rows, state: { end: undefined, mores } };
		rows.length = pages;
		return { rows, state: { end: positionOf(plan, rows.at(-1)!), mores } };
	}
	const range = before.end === undefined ? { limit: ALL } : { through: before.end, limit: ALL };
	return loadBehind(
		plan,
		first,
		{ rows: await select(plan, range, reader, metrics), state: before },
		mores,
		reader,
		metrics,
	);
}

/**
 * `at`, the rows a window has through its end at the state `reader` reads, and `first` rows behind its end per `more`
 * asked since (`mores`): only the rows behind are read (a load beside no commit, its rows still the database's).
 */
export async function loadBehind(
	plan: ReadPlan,
	first: number,
	at: WindowRun,
	mores: number,
	reader: ReadExecutor,
	metrics: ReturnType<typeof chordMetrics>,
): Promise<WindowRun> {
	const { rows, state } = at;
	const asked = (mores - state.mores) * first;
	if (asked === 0 || state.end === undefined) return { rows, state: { end: state.end, mores } };
	const behind = await select(plan, { after: state.end, limit: asked + 1 }, reader, metrics);
	if (behind.length <= asked) return { rows: [...rows, ...behind], state: { end: undefined, mores } };
	behind.length = asked;
	return { rows: [...rows, ...behind], state: { end: positionOf(plan, behind.at(-1)!), mores } };
}

/** The rows of `range` of the plan's statement, counted. */
async function select(
	plan: ReadPlan,
	range: Range,
	reader: ReadExecutor,
	metrics: ReturnType<typeof chordMetrics>,
): Promise<StoredRead[]> {
	const { sql, params } = plan.select(range);
	const stored = await reader.all<StoredRead>(sql, ...params);
	metrics.counter("chord.query.rows").add(stored.length);
	return stored;
}

/**
 * How many rows one written row may pair with, and how many written rows one step asks about at least: past either
 * the window runs. A long window asks about more (an eighth of its rows): a keyed statement costs about what five
 * rows of a run do (`benchmarks.md`: a probe 4 µs, a run 0.85 µs per row), and a run reads every row it has.
 */
const FOLLOWED = 8;
const FOLLOWED_PER_STEP = 8;

/**
 * The window after a step's `changes`, from what it has (`latest`: its group's latest run, else its adopted one,
 * standing at `state`) and the rows each written row pairs with now, read by key through its end: no row nobody wrote
 * is read. The rows the written ones paired with leave and the rows read enter, in one pass over the window however
 * many rows were written, and in none when it holds none of them and none enters. `undefined`: no change can have
 * changed it; `"run"`: a change names no row (a bulk write), pairs with unknown rows, or is one of too many: the
 * window runs instead.
 */
export async function followWindow(
	plan: ReadPlan,
	changes: readonly Change[],
	latest: ReadResult,
	state: WindowState,
	step: ReadExecutor,
	metrics: ReturnType<typeof chordMetrics>,
): Promise<WindowRun | "run" | undefined> {
	const { end } = state;
	const range: Range = end === undefined ? { limit: FOLLOWED + 1 } : { through: end, limit: FOLLOWED + 1 };
	const written = writtenRows(plan, changes);
	if (written === "run") return "run";
	const { keys, paired } = latest.kept;
	const most = Math.max(FOLLOWED_PER_STEP, latest.rows.length >> 3);
	// What leaves, by the use and pair values of its written row, and what enters, by its key.
	const leaving = new Map<Use, Set<unknown>>();
	const entering = new Map<unknown, StoredRead>();
	let asked = 0;
	for (const { use, values, id, change } of written.values()) {
		const fetched = use.role === "own" ? keys : paired.get(use);
		const held = fetched?.has(id) === true;
		const leaves = change.kind === "delete" || (change.kind === "update" && !assigns(change.assigned, use.enters));
		// Not among its rows, and it cannot enter them by leaving or by a change of no deciding column.
		if (!held && use.role !== "exists" && leaves) continue;
		// An own or a joined row that was deleted pairs with no row any more.
		if (use.role === "exists" || change.kind !== "delete") {
			if (!use.keyed || asked++ === most) return "run";
			metrics.counter("chord.query.probes").add(1);
			// Checked by `writtenRows`: it names a row and pairs with own rows.
			const { sql, params } = plan.paired(range, use.pairs!, values);
			const read = await step.all<StoredRead>(sql, ...params);
			metrics.counter("chord.query.rows").add(read.length);
			if (read.length > FOLLOWED) return "run";
			for (const row of read) entering.set(identity(plan.query.table.key, row), row);
		}
		// Only a row the window holds leaves it (a write beside it costs its keyed read, no pass over the rows).
		if (!held) continue;
		const ids = leaving.get(use);
		if (ids === undefined) leaving.set(use, new Set([id]));
		else ids.add(id);
	}
	if (leaving.size === 0 && entering.size === 0) return undefined;
	const rows = merged(plan, latest.rows, leaving, entering);
	return rows === undefined ? undefined : { rows, state };
}

/** A written row as a window follows it: the use of its table, what it pairs by, and its write. */
type Written = { readonly use: Use; readonly values: SqliteValue[]; readonly id: unknown; readonly change: Change };

/**
 * The rows `changes` wrote, by the use they are of and what they pair by: one written twice is asked about once, as a
 * put (what its writes left is what the database says). `"run"` when one names no row or pairs unstably.
 */
function writtenRows(plan: ReadPlan, changes: readonly Change[]): Map<string, Written> | "run" {
	const written = new Map<string, Written>();
	for (const change of changes) {
		for (let at = 0; at < plan.uses.length; at++) {
			const use = plan.uses[at]!;
			if (use.table !== change.table) continue;
			// An `update` that assigns none of the columns the window depends on in that table.
			if (change.kind !== "put" && change.kind !== "delete" && !assigns(change.assigned, use.depends)) continue;
			if (change.kind === "bulk" || !use.stable || use.pairs === undefined) return "run";
			const values = use.pairedBy.map((name) => change.key[name]!);
			const id = identityOf(values);
			const key = `${at}:${typeof id}:${String(id)}`;
			const earlier = written.get(key);
			written.set(key, {
				use,
				values,
				id,
				change: earlier === undefined ? change : { ...change, kind: "put", assigned: undefined },
			});
		}
	}
	return written;
}

/**
 * `rows` without the ones a written row paired with (`leaving`) or that read again (`entering`, by key), and with the
 * read ones in their places: one pass over `rows`. `undefined` when nothing changed.
 */
function merged(
	plan: ReadPlan,
	rows: readonly StoredRead[],
	leaving: ReadonlyMap<Use, ReadonlySet<unknown>>,
	entering: ReadonlyMap<unknown, StoredRead>,
): StoredRead[] | undefined {
	const key = plan.query.table.key;
	const kept = rows.filter((row) => {
		if (entering.size > 0 && entering.has(identity(key, row))) return false;
		// Checked by `writtenRows`: a written row's use pairs with own rows.
		for (const [use, ids] of leaving) if (ids.has(identity(use.pairs!, row))) return false;
		return true;
	});
	if (entering.size === 0 && kept.length === rows.length) return undefined;
	const added = [...entering.values()].sort((a, b) => compareRows(plan, a, b));
	const result: StoredRead[] = new Array(kept.length + added.length);
	let [at, from, next] = [0, 0, 0];
	while (from < kept.length || next < added.length) {
		const take = next === added.length || (from < kept.length && compareRows(plan, kept[from]!, added[next]!) <= 0);
		result[at++] = take ? kept[from++]! : added[next++]!;
	}
	return result;
}

/** The position of `row` in the plan's order. */
function positionOf(plan: ReadPlan, row: StoredRead): Position {
	return plan.order.columns.map((name) => row[name]!);
}

/** How `a` and `b` compare in the plan's order: negative when `a` comes first. */
function compareRows(plan: ReadPlan, a: StoredRead, b: StoredRead): number {
	const { columns, direction } = plan.order;
	for (const name of columns) {
		// Order columns are non-`opt` `str` or `int` ones (checked when the query was built).
		const order = compareScalar(a[name] as Scalar, b[name] as Scalar);
		if (order !== 0) return direction === "asc" ? order : -order;
	}
	return 0;
}

/** Whether a write that assigned `assigned` (`undefined`: every column) may have assigned one of `columns`. */
function assigns(assigned: readonly string[] | undefined, columns: ReadonlySet<string>): boolean {
	if (assigned === undefined) return true;
	for (let at = 0; at < assigned.length; at++) if (columns.has(assigned[at]!)) return true;
	return false;
}
