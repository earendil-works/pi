// A list's window (decision "A list is its query's rows through one end", ERNDL-1177): the rows of a query's order
// from its start through one end position, or all of them while it has none. Its first run reads a first page; a
// later run the rows through the end (no limit: every row a commit brought into the range is in), and `first` rows
// behind it per `more` asked since. A commit follows its written rows instead of running: the query's own statement
// restricted to the rows each written row pairs with, applied to the rows the window has. A read of this kind is
// registered as any other (`read.ts`); this file is what it reads.

import type { SqliteValue } from "../sqlite/index.ts";
import type { chordMetrics } from "../telemetry.ts";
import { compareScalar } from "./evaluate.ts";
import { identityOf, type ReadExecutor } from "./read.ts";
import type { Position, Range, ReadPlan, StoredRead, Use } from "./read-plan.ts";
import type { Scalar } from "./rows.ts";
import type { Change } from "./skip.ts";

/**
 * Where a window stands after a run: its end (`undefined`: the whole order) and how many `more` requests the run had
 * taken (a run takes the ones asked since).
 */
export type WindowState = { readonly end: Position | undefined; readonly mores: number };

/**
 * A window's read: `first` rows per page; `from` the end a list kept across its object's attempts (its first run
 * reads through it), or a first page.
 */
export type WindowKind = {
	readonly kind: "window";
	readonly first: number;
	readonly from: { readonly end: Position | undefined } | undefined;
};

/** The rows a window's run leaves it with, and where it stands. */
export type WindowRun = { readonly rows: readonly StoredRead[]; readonly state: WindowState };

/** What a window knows when it follows a step's writes: the rows it has, their keys, where it stands. */
export type WindowAt = {
	readonly rows: readonly StoredRead[];
	readonly keys: ReadonlySet<unknown>;
	readonly paired: ReadonlyMap<Use, ReadonlySet<unknown>>;
	readonly state: WindowState;
};

/** All rows: SQLite's `LIMIT -1`. */
const ALL = -1;

/**
 * One run of a window on `reader`: a first page (`before` undefined), else the rows through `before`'s end and
 * `first` rows behind it per `more` asked since (`mores`), one more each as the witness that the order goes on.
 */
export async function runWindow(
	plan: ReadPlan,
	what: WindowKind,
	before: WindowState | undefined,
	mores: number,
	reader: ReadExecutor,
	metrics: ReturnType<typeof chordMetrics>,
): Promise<WindowRun> {
	const { first } = what;
	const select = async (range: Range): Promise<StoredRead[]> => {
		const { sql, params } = plan.select(range);
		const stored = await reader.all<StoredRead>(sql, ...params);
		metrics.counter("chord.query.rows").add(stored.length);
		return stored;
	};
	if (before === undefined) {
		const rows = await select({ limit: first + 1 });
		if (rows.length <= first) return { rows, state: { end: undefined, mores } };
		rows.length = first;
		return { rows, state: { end: positionOf(plan, rows.at(-1)!), mores } };
	}
	const rows = await select(before.end === undefined ? { limit: ALL } : { through: before.end, limit: ALL });
	const asked = (mores - before.mores) * first;
	if (asked === 0 || before.end === undefined) return { rows, state: { end: before.end, mores } };
	const behind = await select({ after: before.end, limit: asked + 1 });
	if (behind.length <= asked) return { rows: [...rows, ...behind], state: { end: undefined, mores } };
	behind.length = asked;
	return { rows: [...rows, ...behind], state: { end: positionOf(plan, behind.at(-1)!), mores } };
}

/** How many rows one written row may pair with, and how many written rows one step asks about: past either it runs. */
const FOLLOWED = 8;
const FOLLOWED_PER_STEP = 8;
const NO_ROWS: readonly StoredRead[] = [];

/**
 * The window after a step's `changes`, from what it has (`at`: its group's latest run, else its adopted one) and the
 * rows each written row pairs with now, read by key through its end: no row nobody wrote is read. `undefined`: no
 * change can have changed it; `"run"`: a change names no row (a bulk write), pairs with unknown rows, or is one of too
 * many: the window runs instead.
 */
export async function followWindow(
	plan: ReadPlan,
	changes: readonly Change[],
	at: WindowAt,
	step: ReadExecutor,
	metrics: ReturnType<typeof chordMetrics>,
): Promise<WindowRun | "run" | undefined> {
	const { end } = at.state;
	const range: Range = end === undefined ? { limit: FOLLOWED + 1 } : { through: end, limit: FOLLOWED + 1 };
	const written = writtenRows(plan, changes);
	if (written === "run") return "run";
	let rows: StoredRead[] | undefined;
	let asked = 0;
	for (const { use, values, id, change } of written.values()) {
		// Checked by `writtenRows`: it names a row and pairs with own rows.
		const pairs = use.pairs!;
		const fetched = use.role === "own" ? at.keys : at.paired.get(use);
		// Once a row entered in this step the kept keys no longer say what the window holds.
		const held = fetched?.has(id) === true || rows !== undefined;
		const leaves = change.kind === "delete" || (change.kind === "update" && !assigns(change.assigned, use.enters));
		// Not among its rows, and it cannot enter them by leaving or by a change of no deciding column.
		if (!held && use.role !== "exists" && leaves) continue;
		let entering: readonly StoredRead[] = NO_ROWS;
		// An own or a joined row that was deleted pairs with no row any more.
		if (use.role === "exists" || change.kind !== "delete") {
			if (!use.keyed || asked++ === FOLLOWED_PER_STEP) return "run";
			metrics.counter("chord.query.probes").add(1);
			const { sql, params } = plan.paired(range, pairs, values);
			entering = await step.all<StoredRead>(sql, ...params);
			metrics.counter("chord.query.rows").add(entering.length);
			if (entering.length > FOLLOWED) return "run";
		}
		const current: readonly StoredRead[] = rows ?? at.rows;
		const kept = current.filter((row) => !pairs.every((name, index) => row[name] === values[index]));
		if (entering.length === 0 && kept.length === current.length) continue;
		for (const row of entering) kept.splice(placeOf(plan, kept, row), 0, row);
		rows = kept;
	}
	return rows === undefined ? undefined : { rows, state: at.state };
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

/** The position of `row` in the plan's order. */
function positionOf(plan: ReadPlan, row: StoredRead): Position {
	return plan.order.columns.map((name) => row[name]!);
}

/** Where `row` belongs among `rows` (in the plan's order): the index of the first row behind it. */
function placeOf(plan: ReadPlan, rows: readonly StoredRead[], row: StoredRead): number {
	const { columns, direction } = plan.order;
	const behind = (other: StoredRead): boolean => {
		for (const name of columns) {
			// Order columns are non-`opt` `str` or `int` ones (checked when the query was built).
			const order = compareScalar(other[name] as Scalar, row[name] as Scalar);
			if (order !== 0) return direction === "asc" ? order > 0 : order < 0;
		}
		return false;
	};
	let [low, high] = [0, rows.length];
	while (low < high) {
		const middle = (low + high) >> 1;
		if (behind(rows[middle]!)) high = middle;
		else low = middle + 1;
	}
	return low;
}

/** Whether a write that assigned `assigned` (`undefined`: every column) may have assigned one of `columns`. */
function assigns(assigned: readonly string[] | undefined, columns: ReadonlySet<string>): boolean {
	if (assigned === undefined) return true;
	for (let at = 0; at < assigned.length; at++) if (columns.has(assigned[at]!)) return true;
	return false;
}
