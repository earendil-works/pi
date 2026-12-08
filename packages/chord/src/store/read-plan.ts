// Read plans (slice 14 §3.2, §3.3, §5): a query compiled for the tables it reads right now. The plan resolves each
// column set to the table bound to it, checks every column and match the query uses against that table (a trust
// boundary: conditions arrive as data, and a publisher's reload changes its table), lists the tables the read depends
// on with the columns that matter, and renders its statements: the rows of a range, a count, and the probe.

import { ChordError } from "../data/index.ts";
import { invalid } from "../data/internal.ts";
import { BOUND_LIMIT, type SqliteValue } from "../sqlite/index.ts";
import { indexPath, sameColumn } from "./column-set.ts";
import type { Column } from "./columns.ts";
import {
	checkMatch,
	checkNode,
	checkPair,
	columnsOf,
	type ExistsNode,
	existsIn,
	partnerName,
	type WhereNode,
} from "./expression.ts";
import type { Joined, Query } from "./query.ts";
import { type Scalar, versionColumn } from "./rows.ts";
import {
	type ConditionSql,
	inlineList,
	LIST_VALUES,
	type ListTerm,
	listJson,
	listValue,
	type Order,
	quote,
	type Statement,
	whereSql,
} from "./sql.ts";
import type { TableDefinition } from "./table.ts";

/** The table a column set is bound to: its SQL name and the definition its owner declared. */
export type Bound = { readonly table: string; readonly definition: TableDefinition };

/** The store's bindings of column sets, by set name. */
export type Bindings = { get(set: string): Bound | undefined };

/** What a read hands its mapping: columns of the own table, and of the joined set. */
export type Projection = { readonly reads?: readonly string[]; readonly partnerReads?: readonly string[] };

/**
 * One use of a table by a read (a table may be used more than once): its role, the columns of it the read depends
 * on, and the own columns a written row of it pairs with (what the probe is limited by).
 */
export type Use = {
	readonly role: "own" | "joined" | "exists";
	/** The table's SQL name. */
	readonly table: string;
	/** The columns of the table a change of which may change the read's result. */
	readonly depends: ReadonlySet<string>;
	/** The columns a change of which may bring a row into the result that was not in it (not the mapped ones). */
	readonly enters: ReadonlySet<string>;
	/** The table's columns a written row is identified by: the key, or an `exists`' matched columns. */
	readonly pairedBy: readonly string[];
	/** The own columns equal to `pairedBy` (`undefined`: none, the pairing goes through another side). */
	readonly pairs: readonly string[] | undefined;
	/** Whether an equality on `pairs` is keyed in the own table: only then the probe is used. */
	readonly keyed: boolean;
	/** Whether `pairedBy` are key columns of the table: a row then pairs with the same own rows before and after. */
	readonly stable: boolean;
};

/** A position in a read's order: the values of its first order columns (all of them, or a leading part). */
export type Position = readonly SqliteValue[];

/** The rows a statement asks for: after `after`, through `through` (inclusive), at most `limit`. */
export type Range = { readonly after?: Position; readonly through?: Position; readonly limit: number };

/** Where the rows of a range lie, without their number: after `after`, through `through` (inclusive). */
export type Bounds = Pick<Range, "after" | "through">;

/**
 * How many rows `paired` returns at most: one more than a list's window takes from one written row (`store/window.ts`)
 * before it runs instead. A constant of the statement, so in its text (as the probe's `LIMIT 1`).
 */
export const PAIRED_ROWS = 9;

/** A stored row as the backend returns it: own columns by name, the partner's as `<set>:<column>`. */
export type StoredRead = { readonly [column: string]: SqliteValue };

/**
 * The identity of `row` in `columns`, for a set or a map of rows of one read: the value itself for one column (most
 * keys: no text is built per row), `identityOf` the values for several.
 */
export function identity(
	columns: readonly string[],
	row: { readonly [column: string]: SqliteValue | undefined },
): unknown {
	return columns.length === 1 ? row[columns[0]!] : JSON.stringify(columns.map((name) => row[name]));
}

/** The identity of `values`, as `identity` gives it for a row holding them. */
export function identityOf(values: readonly SqliteValue[]): unknown {
	return values.length === 1 ? values[0] : JSON.stringify(values);
}

const OWN = "t";
const PARTNER = "p";
const NO_COLUMNS: readonly never[] = [];
const NO_PARAMS: readonly SqliteValue[] = [];
const NO_EQUALITIES: readonly (readonly [string, readonly SqliteValue[]])[] = [];

/**
 * A bound as a statement writes it, one number: its position's length times `WIDE`, plus the mask of the positions
 * below `MASKED` its row value keeps (bit `i` the `i`-th order column). Positions from `MASKED` on are always kept:
 * the row value of an order however wide is exact, only a column the condition fixes past them stays in it. `ABSENT`:
 * no bound.
 */
type Written = number;
const MASKED = 30;
const WIDE = 2 ** MASKED;
const ABSENT = -1;

/**
 * The arms of a `select` continuing within a listed lead column `c` (one bit each): the bound's own key past it
 * (`c = ?p` and the rest of the row value), the listed keys strictly between the bounds, the through key up to it, or
 * both bounds within one key. `NO_ARMS`: a plain statement.
 */
type ArmsCode = number;
const NO_ARMS = 0;
const AFTER_KEY = 1;
const KEYS_BETWEEN = 2;
const THROUGH_KEY = 4;
const SAME_KEY = 8;

/** How a plan's bounds are written (`PlanShape`'s fields of the same names). */
type Seek = {
	readonly fixedIn: readonly number[];
	readonly lead: number;
	readonly rest: string | undefined;
	readonly lists: number;
};

/**
 * What a list-led plan's arms bind: each list's JSON, once (`l0` the lead's), and the rest of the condition's values.
 */
type ArmsBinding = { readonly lists: readonly SqliteValue[]; readonly rest: readonly SqliteValue[] };

/** A count's bounds layout: it has none. */
const NO_FIXED: readonly number[] = [];

/**
 * The last shape the plans of one named query shared (one slot per `OwnQuery`): two reads of the query whose
 * arguments differ only in the condition's values compile to equal shapes, and the second takes the first's. The
 * shape is held weakly: it lives exactly while a plan holds it.
 */
export type ShapeSlot = { last: WeakRef<PlanShape> | undefined };

/**
 * A query compiled against the store's bindings. Its statements select the columns the mapping gets, the own key,
 * the matched own columns and the order columns, so a run can keep the keys the skip test needs. What depends on the
 * query's structure alone (uses, select list, statement texts: about 1 KiB) is its shape, shared through a
 * `ShapeSlot`; a plan keeps of its own only the query and the condition's parameters (and, when its order leads with a
 * listed column, the list's and the rest of the condition's, which its arms bind).
 */
export class ReadPlan {
	readonly query: Query;
	/**
	 * The own columns its condition fixes in its top-level `and` terms, in their order, each with the values a row of
	 * its result may have there: an `eq`'s value, an `inArray`'s list (the first term of a column counts). As stored:
	 * a boolean as 0 or 1, an address as its key. The commit index files the read under them (slice 15 §3) at every
	 * registration, so they are made once, with the plan: a list of entries of exactly their number (a map of one
	 * costs 240 B, this 120 B).
	 */
	readonly equalities: readonly (readonly [string, readonly SqliteValue[]])[];
	readonly #shape: PlanShape;
	/** The condition's parameters, kept for the plan's life: a list of exactly them. */
	readonly #params: readonly SqliteValue[];
	/** A plan whose order leads with a listed column (`PlanShape.lead`): what its arms bind. */
	readonly #armsBinding: ArmsBinding | undefined;

	/**
	 * `shape`: what the plan is read as. A count depends on its condition and match columns only (slice 14 §3.3).
	 * `slot`: where the plans of its named query share their shape, taken only once the whole query was checked.
	 */
	constructor(
		query: Query,
		table: string,
		projection: Projection,
		shape: "rows" | "count",
		bindings: Bindings,
		slot?: ShapeSlot,
	) {
		const { joined, condition } = query;
		this.query = query;
		const order = query.order;
		const sides = sidesOf(joined);
		const partner = joined === undefined ? undefined : boundPartner(joined, bindings);
		checkExpected(query.expected, bindings);
		// A count reads no rows: nothing is mapped and nothing ordered.
		const counted = shape === "count";
		const reads = counted ? NO_COLUMNS : (projection.reads ?? query.table.columns.map(({ name }) => name));
		const partnerReads = counted ? NO_COLUMNS : (projection.partnerReads ?? [...(joined?.set.byName.keys() ?? [])]);
		const used = [...(condition === undefined ? [] : columnsOf(condition)), ...(counted ? [] : order.columns)];
		const fixed = equalitiesOf(condition, sides);
		this.equalities = fixed.size === 0 ? NO_EQUALITIES : entriesOf(fixed);
		const what = `${query.table.name}: exists`;
		const tested = condition === undefined ? [] : existsUses(condition, (name) => query.column(name), bindings, what);
		const own = ownUse(
			query,
			table,
			used.filter((name) => !sides.isPartner(name)),
			reads,
		);
		const joinedUses = partner === undefined ? [] : [joinedUse(query, partner, used, partnerReads, fixed, sides)];
		const uses = [own, ...joinedUses, ...tested.map((use) => pairedWithOwn(use, query, fixed, sides))];
		const select = selectList(query, uses, reads, partnerReads, counted ? NO_COLUMNS : order.columns, sides);
		const from = fromClause(table, joined, partner);
		const params: SqliteValue[] = [];
		const layout = new BoundsLayout(counted, condition, order.columns, this.equalities, sides);
		const where =
			condition === undefined ? undefined : whereSql(condition, params, conditionSql(sides, bindings, layout.list));
		// A list of exactly its parameters (the one they were pushed to has room for 16 more).
		this.#params = params.length === 0 ? NO_PARAMS : params.slice();
		const { seek, binding } = layout.arms(condition, sides, bindings);
		this.#armsBinding = binding;
		const made = new PlanShape(table, order, uses, sides, joined?.set.name, select, from, where, seek);
		// Every check above passed: only now may the query's last shape be taken, or this one become it.
		const last = slot?.last?.deref();
		if (last?.sameAs(made)) this.#shape = last;
		else {
			this.#shape = made;
			if (slot !== undefined) slot.last = new WeakRef(made);
		}
	}

	/** The own table's SQL name. */
	get table(): string {
		return this.#shape.table;
	}

	get order(): Order {
		return this.#shape.order;
	}

	get uses(): readonly Use[] {
		return this.#shape.uses;
	}

	/**
	 * The rows of `range` in the plan's order; the limit is bound (`BOUND_LIMIT`): one text for every limit. A bound
	 * within a listed lead column reads in arms (`PlanShape.armsText`).
	 */
	select(range: Range): Statement {
		const shape = this.#shape;
		const after = this.#written(range.after);
		const through = this.#written(range.through);
		const arms = this.#arms(range, after, through);
		if (arms !== NO_ARMS) {
			const sql = shape.text("select", after, through, arms, NO_COLUMNS, () => shape.armsText(after, through, arms));
			return { sql, params: this.#armsParams(range, after, through, arms) };
		}
		const sql = shape.text("select", after, through, NO_ARMS, NO_COLUMNS, () => {
			const direction = shape.order.direction === "asc" ? "ASC" : "DESC";
			const sorting = shape.order.columns.map((name) => `${shape.sides.sql(name)} ${direction}`).join(", ");
			return `SELECT ${shape.select} FROM ${shape.from}${shape.filter(after, through)} ORDER BY ${sorting} ${BOUND_LIMIT}`;
		});
		return { sql, params: [...this.#bound(range, after, through), range.limit] };
	}

	/** `count(*)` of the rows matching the condition. */
	count(): Statement {
		const shape = this.#shape;
		const render = (): string => `SELECT count(*) AS count FROM ${shape.from}${shape.filter(ABSENT, ABSENT)}`;
		return { sql: shape.text("count", ABSENT, ABSENT, NO_ARMS, NO_COLUMNS, render), params: this.#params.slice() };
	}

	/**
	 * The probe (slice 14 §3.3): whether a row of `range` has `values` in the own columns `columns`. One row or none.
	 */
	probe(range: Range, columns: readonly string[], values: readonly SqliteValue[]): Statement {
		const shape = this.#shape;
		const after = this.#written(range.after);
		const through = this.#written(range.through);
		const sql = shape.text("probe", after, through, NO_ARMS, columns, () => {
			const filter = shape.filter(after, through);
			const limited = columns.map((name) => `${OWN}.${quote(name)} = ?`).join(" AND ");
			return `SELECT 1 AS found FROM ${shape.from}${filter}${filter === "" ? " WHERE " : " AND "}${limited} LIMIT 1`;
		});
		return { sql, params: [...this.#bound(range, after, through), ...values] };
	}

	/**
	 * At most `PAIRED_ROWS` rows within `bounds` that have `values` in the own columns `columns`, in no order: what a
	 * written row pairs with after its write (a list's window follows its writes by them and places them itself; the
	 * probe asks only whether one exists).
	 */
	paired(bounds: Bounds, columns: readonly string[], values: readonly SqliteValue[]): Statement {
		const shape = this.#shape;
		const after = this.#written(bounds.after);
		const through = this.#written(bounds.through);
		const sql = shape.text("paired", after, through, NO_ARMS, columns, () => {
			const filter = shape.filter(after, through);
			const limited = columns.map((name) => `${OWN}.${quote(name)} = ?`).join(" AND ");
			const where = `${filter}${filter === "" ? " WHERE " : " AND "}${limited}`;
			return `SELECT ${shape.select} FROM ${shape.from}${where} LIMIT ${PAIRED_ROWS}`;
		});
		return { sql, params: [...this.#bound(bounds, after, through), ...values] };
	}

	/**
	 * `position` as the statement writes it (`Written`): every position kept but those the condition fixes to the
	 * value the position holds there. Over every row of the result such a column equals the bound's value, so
	 * leaving it out compares the same, and lets SQLite seek to the bound within the fixed key (with it, SQLite looks
	 * the key up and tests the row value row by row). A position from another `where` (rule 17) that differs there
	 * keeps it.
	 */
	#written(position: Position | undefined): Written {
		if (position === undefined) return ABSENT;
		const fixedIn = this.#shape.fixedIn;
		let kept = 0;
		for (let at = 0; at < Math.min(position.length, MASKED); at++) {
			const entry = fixedIn[at]!;
			const values = entry < 0 ? undefined : this.equalities[entry]![1];
			if (values === undefined || values.length !== 1 || values[0] !== position[at]) kept |= 1 << at;
		}
		return position.length * WIDE + kept;
	}

	/**
	 * The parameters of a statement's filter, in the order `PlanShape.filter` renders them: the bounds' kept values
	 * (after, then through), then the condition's.
	 */
	#bound(range: Bounds, after: Written, through: Written): SqliteValue[] {
		const params: SqliteValue[] = [];
		pushKept(params, range.after, after, 0);
		pushKept(params, range.through, through, 0);
		for (const param of this.#params) params.push(param);
		return params;
	}

	/**
	 * Which arms a `select` reads (`ArmsCode`; `NO_ARMS`: one plain statement). Arms only when the plan's order leads
	 * with a listed column and every bound the range has continues within it (its first kept position is the lead); a
	 * bound value's own key is read only when the list names it (a position from another `where` may name another).
	 */
	#arms(range: Range, after: Written, through: Written): ArmsCode {
		const lead = this.#shape.lead;
		if (lead < 0) return NO_ARMS;
		const fromAfter = after !== ABSENT;
		// A `through` keeping nothing takes every row: no bound to continue within.
		const toThrough = limits(through);
		// An `after` keeping nothing matches nothing: a plain statement says so.
		if (!(fromAfter || toThrough) || (fromAfter && firstKept(after) !== lead)) return NO_ARMS;
		if (toThrough && firstKept(through) !== lead) return NO_ARMS;
		const listed = this.equalities[this.#shape.fixedIn[lead]!]![1];
		// As the list holds them and SQLite binds them (a position from another `where` is a trust boundary).
		const p = fromAfter ? boundText(range.after![lead]!) : undefined;
		const q = toThrough ? boundText(range.through![lead]!) : undefined;
		// `after` ending at the lead column takes none of its key's rows.
		const pastKey = fromAfter && keptFrom(after, lead + 1);
		if (fromAfter && toThrough && p === q) return pastKey && listed.includes(p!) ? SAME_KEY : NO_ARMS;
		let arms = KEYS_BETWEEN;
		if (pastKey && listed.includes(p!)) arms |= AFTER_KEY;
		if (toThrough && listed.includes(q!)) arms |= THROUGH_KEY;
		return arms;
	}

	/**
	 * The parameters of a `select`'s arms, in the order `PlanShape.armsText` renders them: the lists, each once; then
	 * each arm's (its key, the rest of its bounds' values, the other bound's lead value, the rest of the condition's);
	 * then the limit.
	 */
	#armsParams(range: Range, after: Written, through: Written, arms: ArmsCode): SqliteValue[] {
		const lead = this.#shape.lead;
		const { lists, rest } = this.#armsBinding!;
		const params = [...lists];
		const p = range.after?.[lead];
		const q = range.through?.[lead];
		const toThrough = limits(through);
		if (arms & SAME_KEY) {
			params.push(p!);
			pushKept(params, range.after, after, lead + 1);
			pushKept(params, range.through, through, lead + 1);
			params.push(...rest);
		}
		if (arms & AFTER_KEY) {
			params.push(p!);
			pushKept(params, range.after, after, lead + 1);
			if (toThrough) params.push(q!);
			params.push(...rest);
		}
		if (arms & KEYS_BETWEEN) {
			if (after !== ABSENT) params.push(p!);
			if (toThrough) params.push(q!);
			params.push(...rest);
		}
		if (arms & THROUGH_KEY) {
			params.push(q!);
			pushKept(params, range.through, through, lead + 1);
			if (after !== ABSENT) params.push(p!);
			params.push(...rest);
		}
		params.push(range.limit);
		return params;
	}
}

/** `value` as SQLite binds it: a string's lone surrogate as U+FFFD (`listValue` makes a list's so). */
function boundText(value: SqliteValue): SqliteValue {
	return typeof value === "string" ? value.toWellFormed() : value;
}

/** Pushes the values of `position` at the positions `written` keeps from `from` on. */
function pushKept(params: SqliteValue[], position: Position | undefined, written: Written, from: number): void {
	if (position === undefined) return;
	for (let at = from; at < position.length; at++) if (keeps(written, at)) params.push(position[at]!);
}

/** Whether `written` is a bound keeping a column: one that limits the rows (a `through` keeping none takes all). */
function limits(written: Written): boolean {
	return written !== ABSENT && firstKept(written) >= 0;
}

/** Whether `written` keeps position `at`. */
function keeps(written: Written, at: number): boolean {
	return at >= MASKED || ((written % WIDE) & (1 << at)) !== 0;
}

/** The first position `written` keeps; -1 for none. */
function firstKept(written: Written): number {
	const mask = written % WIDE;
	if (mask !== 0) return 31 - Math.clz32(mask & -mask);
	return Math.floor(written / WIDE) > MASKED ? MASKED : -1;
}

/** Whether `written` keeps a position from `from` on. */
function keptFrom(written: Written, from: number): boolean {
	return Math.floor(written / WIDE) > MASKED || (written % WIDE) >> from !== 0;
}

const NO_TEXTS: readonly Rendered[] = [];

/**
 * How many statement texts besides the first a shape finds by comparing fields; past them a map by text key. A scan
 * of 8 costs about what building the key does (measured with probes of 4 to 4,960 shapes, \`read-plan.test.ts\`).
 */
const SCANNED = 8;

/**
 * What the plans of one named query share when their products are equal (`sameAs`): the uses, the order, the select
 * list, the tables read and the condition's text, how a bound is written (the order columns the condition fixes, the
 * listed lead and the condition's text without its list), and the statement texts rendered from them. Only strings
 * and structure are cached: nothing of a read, its parameters or its bindings.
 */
class PlanShape {
	readonly table: string;
	readonly order: Order;
	readonly uses: readonly Use[];
	readonly sides: Sides;
	/** The joined set's name, which its columns are named and rendered by; `undefined` without a join. */
	readonly partner: string | undefined;
	readonly select: string;
	readonly from: string;
	/** The condition's text; `undefined` without a condition. */
	readonly where: string | undefined;
	/** Per order column, the index of the `equalities` entry fixing it, -1 for none (as the condition's text says). */
	readonly fixedIn: readonly number[];
	/**
	 * The first order column the condition does not fix to one value, when a list fixes it (a top-level `inArray`):
	 * a bound continuing within it reads in arms. -1 for none.
	 */
	readonly lead: number;
	/**
	 * With a `lead`, the condition's text without its list term, each list term read from its CTE
	 * (`BoundsLayout.arms`).
	 */
	readonly rest: string | undefined;
	/** With a `lead`, how many list CTEs the arms declare: one per list term, the lead's (`l0`), then the rest's. */
	readonly lists: number;
	/** The statement rendered first (a read's one `select`, mostly), and the others, by what they were rendered for. */
	#first: Rendered | undefined;
	#texts: Rendered[] | undefined;
	/** The texts past the first `SCANNED` others, by a text key of what they were rendered for. */
	#byKey: Map<string, string> | undefined;

	constructor(
		table: string,
		order: Order,
		uses: readonly Use[],
		sides: Sides,
		partner: string | undefined,
		select: string,
		from: string,
		where: string | undefined,
		seek: Seek,
	) {
		this.table = table;
		this.order = order;
		this.uses = uses;
		this.sides = sides;
		this.partner = partner;
		this.select = select;
		this.from = from;
		this.where = where;
		this.fixedIn = seek.fixedIn;
		this.lead = seek.lead;
		this.rest = seek.rest;
		this.lists = seek.lists;
	}

	/**
	 * Whether `other` renders the same statements and gives the same skip test: every product it renders from equal,
	 * field by field (the texts by value, the uses in order): the condition's text, the bounds' layout (`fixedIn`: a
	 * count has none), the listed lead (lists of one value and of several have one text), the arms' rest and lists.
	 */
	sameAs(other: PlanShape): boolean {
		return (
			this.table === other.table &&
			this.partner === other.partner &&
			this.from === other.from &&
			this.select === other.select &&
			this.where === other.where &&
			this.lead === other.lead &&
			this.rest === other.rest &&
			this.lists === other.lists &&
			this.fixedIn.length === other.fixedIn.length &&
			this.fixedIn.every((entry, at) => entry === other.fixedIn[at]) &&
			this.order.direction === other.order.direction &&
			sameList(this.order.columns, other.order.columns) &&
			this.uses.length === other.uses.length &&
			this.uses.every((use, at) => sameUse(use, other.uses[at]!))
		);
	}

	/**
	 * The text of one of its statements, rendered once per shape (how its bounds are written, its arms, which columns
	 * a probe is limited by): a probe runs per written key and read, so only its parameters are built per call.
	 */
	text(
		kind: string,
		after: Written,
		through: Written,
		arms: ArmsCode,
		columns: readonly string[],
		render: () => string,
	): string {
		// Found field by field among the first few, not by a text key built per call (a probe runs per written key and
		// read); past them by a text key in a map: a plan of hundreds of probe shapes would scan them all per probe.
		const first = this.#first;
		if (first !== undefined && renders(first, kind, after, through, arms, columns)) return first.text;
		const texts = this.#texts ?? NO_TEXTS;
		for (const each of texts) if (renders(each, kind, after, through, arms, columns)) return each.text;
		const key = texts.length < SCANNED ? undefined : `${kind}|${after}|${through}|${arms}|${columns.join(",")}`;
		const found = key === undefined ? undefined : this.#byKey?.get(key);
		if (found !== undefined) return found;
		const text = render();
		if (key !== undefined) {
			this.#byKey ??= new Map();
			this.#byKey.set(key, text);
			return text;
		}
		const rendered = { kind, after, through, arms, columns: columns.slice(), text };
		if (first === undefined) this.#first = rendered;
		else if (this.#texts === undefined) this.#texts = [rendered];
		else this.#texts.push(rendered);
		return text;
	}

	/**
	 * ` WHERE …` of the bounds (row values over their kept positions) and then the condition. The bounds come first:
	 * SQLite takes the first usable range term of an index column as its range, so a cursor wins over the condition's
	 * own range on the same column (a `prefix`, a `gt`), which would leave the cursor a test row by row.
	 */
	filter(after: Written, through: Written): string {
		const asc = this.order.direction === "asc";
		const conditions: string[] = [];
		// An `after` keeping nothing lies past every row of the result (it ends within fixed columns); a `through`
		// keeping nothing takes all of them.
		if (after !== ABSENT) conditions.push(firstKept(after) < 0 ? "0" : this.#rowValue(after, asc ? ">" : "<", 0));
		if (limits(through)) conditions.push(this.#rowValue(through, asc ? "<=" : ">=", 0));
		if (this.where !== undefined) conditions.push(this.where);
		return conditions.length === 0 ? "" : ` WHERE ${conditions.join(" AND ")}`;
	}

	/**
	 * A `select` continuing within the listed lead column `c` as arms, one statement, `UNION ALL` under the order and
	 * the limit, SQLite reading the arms as the limit takes rows: the after key's rows past the cursor (`c = ?` and
	 * the rest of the row value), the listed keys strictly between the bounds (the list narrowed by them), the through
	 * key's rows up to the end. Each arm has the condition without its list term (`rest`). Every list term is bound
	 * and parsed once, in its own materialized CTE the arms read (`l0` the lead's). In one statement with the list as
	 * the condition writes it, SQLite looks each listed key up from the first and tests the cursor row by row: every
	 * page read every row before the cursor again.
	 */
	armsText(after: Written, through: Written, arms: ArmsCode): string {
		const asc = this.order.direction === "asc";
		const column = this.sides.sql(this.order.columns[this.lead]!);
		const toThrough = limits(through);
		const from = this.lead + 1;
		const key = (bounds: readonly (readonly [Written, string])[]): string[] => [
			`${column} = ?`,
			...bounds
				.filter(([written]) => keptFrom(written, from))
				.map(([written, op]) => this.#rowValue(written, op, from)),
		];
		const narrowed: string[] = [];
		if (after !== ABSENT) narrowed.push(`value ${asc ? ">" : "<"} ?`);
		if (toThrough) narrowed.push(`value ${asc ? "<" : ">"} ?`);
		const fromAfter: readonly [Written, string] = [after, asc ? ">" : "<"];
		const toEnd: readonly [Written, string] = [through, asc ? "<=" : ">="];
		const parts: string[][] = [];
		// A key arm keeps to the other bound too (its key may lie past it: an `after` beyond the `through`).
		if (arms & SAME_KEY) parts.push(key([fromAfter, toEnd]));
		if (arms & AFTER_KEY) parts.push([...key([fromAfter]), ...(toThrough ? [`${column} ${asc ? "<" : ">"} ?`] : [])]);
		if (arms & KEYS_BETWEEN) parts.push([`${column} IN (SELECT value FROM l0 WHERE ${narrowed.join(" AND ")})`]);
		if (arms & THROUGH_KEY) {
			parts.push([...key([toEnd]), ...(after !== ABSENT ? [`${column} ${asc ? ">" : "<"} ?`] : [])]);
		}
		const rest = this.rest === undefined ? "" : ` AND ${this.rest}`;
		const selects = parts.map(
			(terms) => `SELECT ${this.select} FROM ${this.from} WHERE ${terms.join(" AND ")}${rest}`,
		);
		const lists = Array.from({ length: this.lists }, (_, at) => `l${at}(value) AS MATERIALIZED (${LIST_VALUES})`);
		const direction = asc ? "ASC" : "DESC";
		// Over the arms' columns by the names the select list gives them (an order column's own name).
		const sorting = this.order.columns.map((name) => `${quote(name)} ${direction}`).join(", ");
		return `WITH ${lists.join(", ")} SELECT * FROM (${selects.join(" UNION ALL ")}) ORDER BY ${sorting} ${BOUND_LIMIT}`;
	}

	/** `(columns) op (?, …)` over the order columns at the positions `written` keeps from `from` on. */
	#rowValue(written: Written, op: string, from: number): string {
		const columns: string[] = [];
		const length = Math.floor(written / WIDE);
		for (let at = from; at < length; at++)
			if (keeps(written, at)) columns.push(this.sides.sql(this.order.columns[at]!));
		return `(${columns.join(", ")}) ${op} (${columns.map(() => "?").join(", ")})`;
	}
}

/**
 * A statement's text with what it was rendered for: its kind, how its bounds are written, its arms, a probe's columns.
 */
type Rendered = {
	readonly kind: string;
	readonly after: Written;
	readonly through: Written;
	readonly arms: ArmsCode;
	readonly columns: readonly string[];
	readonly text: string;
};

function renders(
	rendered: Rendered,
	kind: string,
	after: Written,
	through: Written,
	arms: ArmsCode,
	columns: readonly string[],
): boolean {
	return (
		rendered.kind === kind &&
		rendered.after === after &&
		rendered.through === through &&
		rendered.arms === arms &&
		sameList(rendered.columns, columns)
	);
}

/** Whether two uses are the same, field by field (their column sets by members). */
function sameUse(a: Use, b: Use): boolean {
	return (
		a.role === b.role &&
		a.table === b.table &&
		a.keyed === b.keyed &&
		a.stable === b.stable &&
		sameList(a.pairedBy, b.pairedBy) &&
		(a.pairs === undefined ? b.pairs === undefined : b.pairs !== undefined && sameList(a.pairs, b.pairs)) &&
		sameSet(a.depends, b.depends) &&
		sameSet(a.enters, b.enters)
	);
}

function sameList(a: readonly string[], b: readonly string[]): boolean {
	return a.length === b.length && a.every((name, at) => name === b[at]);
}

function sameSet(a: ReadonlySet<string>, b: ReadonlySet<string>): boolean {
	if (a.size !== b.size) return false;
	for (const name of a) if (!b.has(name)) return false;
	return true;
}

/**
 * How the condition's columns, `exists` and lists render: own and partner columns by alias, an `exists` as a
 * subquery, a list by `list` (its own lists too).
 */
function conditionSql(sides: Sides, bindings: Bindings, list: ConditionSql["list"]): ConditionSql {
	const column = sides.sql;
	return { column, exists: (node, params) => existsSql(node, params, column, 0, bindings, list), list };
}

function existsSql(
	node: ExistsNode,
	params: SqliteValue[],
	outer: (name: string) => string,
	depth: number,
	bindings: Bindings,
	list: ConditionSql["list"],
): string {
	const [set, pairs, inner] = node;
	const alias = `e${depth}`;
	const column = (name: string): string => `${alias}.${quote(name)}`;
	const matched = pairs.map(([name, enclosing]) => `${column(name)} = ${outer(enclosing)}`);
	const render: ConditionSql = {
		column,
		exists: (nested, into) => existsSql(nested, into, column, depth + 1, bindings, list),
		list,
	};
	if (inner !== null) matched.push(whereSql(inner, params, render));
	return `EXISTS (SELECT 1 FROM ${quote(served(bindings, set).table)} AS ${alias} WHERE ${matched.join(" AND ")})`;
}

/** The two sides of a query's column names: own columns as they are, a joined set's as `<set>:<column>`. */
type Sides = {
	isPartner(name: string): boolean;
	/** A partner column's name within its set. */
	strip(name: string): string;
	/** The column in the plan's SQL, by its side's alias. */
	sql(name: string): string;
};

function sidesOf(joined: Joined | undefined): Sides {
	return joined === undefined ? OWN_SIDES : sidesOfQuery(joined);
}

/** The sides of a query without a join (most queries): every column is the own table's; shared. */
const OWN_SIDES: Sides = sidesOfQuery(undefined);

function sidesOfQuery(joined: Joined | undefined): Sides {
	const prefix = joined === undefined ? undefined : partnerName(joined.set.name, "");
	const isPartner = (name: string): boolean => prefix !== undefined && name.startsWith(prefix);
	const strip = (name: string): string => name.slice(prefix?.length ?? 0);
	return {
		isPartner,
		strip,
		sql: (name) => (isPartner(name) ? `${PARTNER}.${quote(strip(name))}` : `${OWN}.${quote(name)}`),
	};
}

/**
 * The table bound to the joined set, checked: the read matches the set's whole key as the bound table has it now (a
 * key that gained a column would pair one row with several), or it is not what the read was written for.
 */
function boundPartner(joined: Joined, bindings: Bindings): Bound {
	const { name } = joined.set;
	const bound = served(bindings, name);
	const { key } = exposed(bound, name);
	const matched = joined.pairs.map(([column]) => column);
	if (key.length !== matched.length || !key.every((column) => matched.includes(column))) {
		const now = `its key is (${key.join(", ")})`;
		throw invalid(
			"args",
			`column set "${name}" is joined by (${matched.join(", ")}), ${now}: not what this read was written for`,
		);
	}
	return bound;
}

/** Checks the set columns a query's `exists` were written for against the tables bound to their sets. */
function checkExpected(expected: Query["expected"], bindings: Bindings): void {
	for (const [set, columns] of expected) {
		const { byName } = exposed(served(bindings, set), set);
		for (const [name, column] of columns) checkColumn(column, byName.get(name), set, name);
	}
}

/** The use of the query's own table: `used` are the own columns of its condition and order. */
function ownUse(query: Query, table: string, used: readonly string[], reads: readonly string[]): Use {
	const matched = query.joined?.pairs.map(([, name]) => name) ?? NO_COLUMNS;
	const enters = new Set([...used, ...matched]);
	const { key } = query.table;
	return {
		role: "own",
		table,
		depends: new Set([...enters, ...reads]),
		enters,
		pairedBy: key,
		pairs: key,
		keyed: true,
		stable: true,
	};
}

/**
 * The use of the joined set's table, checked: every partner column the read uses is, in the bound table, what the
 * read's set declares.
 */
function joinedUse(
	query: Query,
	partner: Bound,
	used: readonly string[],
	partnerReads: readonly string[],
	fixed: ReadonlyMap<string, unknown>,
	sides: Sides,
): Use {
	const { set, pairs } = query.joined!;
	const enters = new Set(used.filter(sides.isPartner).map(sides.strip));
	const depends = new Set([...enters, ...partnerReads, ...set.key]);
	const { byName } = exposed(partner, set.name);
	for (const name of depends) checkColumn(set.byName.get(name), byName.get(name), set.name, name);
	const matched = pairs.map(([, name]) => name);
	return {
		role: "joined",
		table: partner.table,
		depends,
		enters,
		pairedBy: set.key,
		pairs: matched,
		keyed: keyedBy(query.table, fixed, matched),
		stable: true,
	};
}

/**
 * The uses of the `exists` in `condition` (a condition of one side, whose columns `columnOf` knows), each checked
 * against the table bound to its set: the match rule, the matched columns' types, its inner condition's columns. An
 * outermost one's `pairs` are the enclosing columns it is matched to; one nested in another pairs with no own row.
 */
function existsUses(
	condition: WhereNode,
	columnOf: (name: string) => Column | undefined,
	bindings: Bindings,
	what: string,
): Use[] {
	return existsIn(condition).flatMap(([setName, pairs, inner]) => {
		const bound = served(bindings, setName);
		const set = exposed(bound, setName);
		const pairedBy = pairs.map(([name]) => name);
		checkMatch(set, pairedBy, `${what}(${setName})`);
		for (const [name, enclosing] of pairs) {
			const [column, outer] = [set.byName.get(name), columnOf(enclosing)];
			if (column === undefined || outer === undefined) {
				throw invalid("args", `${what}(${setName}): no column "${column === undefined ? name : enclosing}"`);
			}
			checkPair(setName, column, outer, `${what}(${setName})`);
		}
		if (inner !== null) checkNode(inner, set, `${what}(${setName})`);
		const depends = new Set([...pairedBy, ...(inner === null ? [] : columnsOf(inner))]);
		const use: Use = {
			role: "exists",
			table: bound.table,
			depends,
			enters: depends,
			pairedBy,
			pairs: pairs.map(([, enclosing]) => enclosing),
			keyed: false,
			stable: pairedBy.every((name) => bound.definition.key.includes(name)),
		};
		// One nested in this one is matched to this set's columns: it pairs with no own row.
		const within = inner === null ? [] : existsUses(inner, (name) => set.byName.get(name), bindings, what);
		return [use, ...within.map((nested): Use => ({ ...nested, pairs: undefined }))];
	});
}

/**
 * An `exists`' use with the own columns it pairs by: its enclosing columns when they are own ones; the join's own
 * columns when it is matched on the partner's key; none otherwise (the read runs then).
 */
function pairedWithOwn(use: Use, query: Query, fixed: ReadonlyMap<string, unknown>, sides: Sides): Use {
	const toOwn = (name: string): string | undefined =>
		sides.isPartner(name) ? query.joined!.pairs.find(([key]) => key === sides.strip(name))?.[1] : name;
	const mapped = use.pairs?.map(toOwn);
	const pairs = mapped?.every((name) => name !== undefined) ? (mapped as string[]) : undefined;
	return { ...use, pairs, keyed: pairs !== undefined && keyedBy(query.table, fixed, pairs) };
}

/**
 * The select list: what the mapping gets (`reads`, `partnerReads`, each `json(...)` column with its version), and
 * what the store keeps of a row: the own key, the own columns paired with other tables, the order columns.
 */
function selectList(
	query: Query,
	uses: readonly Use[],
	reads: readonly string[],
	partnerReads: readonly string[],
	order: readonly string[],
	sides: Sides,
): string {
	const own = query.table;
	const selected = new Set([...reads, ...own.key, ...order.filter((name) => !sides.isPartner(name))]);
	for (const use of uses) for (const name of use.pairs ?? NO_COLUMNS) selected.add(name);
	const versions = reads.filter((name) => own.byName.get(name)?.type === "json").map(versionColumn);
	const partner = new Set([...partnerReads, ...order.filter(sides.isPartner).map(sides.strip)]);
	const set = query.joined?.set.name ?? "";
	return [
		...[...selected, ...versions].map((name) => `${OWN}.${quote(name)} AS ${quote(name)}`),
		...[...partner].map((name) => `${PARTNER}.${quote(name)} AS ${quote(partnerName(set, name))}`),
	].join(", ");
}

/** The tables a statement reads from. `CROSS JOIN` keeps SQLite from reordering: a read is driven from its own table. */
function fromClause(table: string, joined: Joined | undefined, partner: Bound | undefined): string {
	// Joined: one flat string (a plan keeps it).
	if (joined === undefined || partner === undefined) return [quote(table), " AS ", OWN].join("");
	const on = joined.pairs.map(([key, name]) => `${PARTNER}.${quote(key)} = ${OWN}.${quote(name)}`).join(" AND ");
	return `${quote(table)} AS ${OWN} CROSS JOIN ${quote(partner.table)} AS ${PARTNER} ON ${on}`;
}

/** The binding of `set`; a read over a set nobody serves fails `unavailable` and runs again when one appears. */
function served(bindings: Bindings, set: string): Bound {
	const bound = bindings.get(set);
	if (bound !== undefined) return bound;
	throw new ChordError({ code: "unavailable", message: `column set "${set}" is not served` });
}

/** The column set `bound`'s table exposes: the one named `set` (a binding is made from `exposes`). */
function exposed(bound: Bound, set: string): NonNullable<TableDefinition["exposes"]> {
	const found = bound.definition.exposes;
	if (found?.name === set) return found;
	throw new ChordError({ code: "unavailable", message: `column set "${set}" is not served` });
}

/** Refuses a column of a set the read was written for that the bound table has not, or has differently. */
function checkColumn(expected: Column | undefined, found: Column | undefined, set: string, name: string): void {
	if (expected !== undefined && found !== undefined && sameColumn(expected, found)) return;
	throw invalid("args", `column "${name}" of column set "${set}" is not what this read was written for`);
}

/** The own `eq` and `inArray` terms of `condition`'s top-level `and`, in their order. */
function equalitiesOf(condition: WhereNode | undefined, sides: Sides): Map<string, readonly SqliteValue[]> {
	const fixed = new Map<string, readonly SqliteValue[]>();
	if (condition !== undefined) collectEqualities(condition, sides, fixed);
	return fixed;
}

/** The entries of `map` in its order, in a list of exactly their number. */
function entriesOf<K, V>(map: ReadonlyMap<K, V>): (readonly [K, V])[] {
	const entries = new Array<readonly [K, V]>(map.size);
	let at = 0;
	for (const entry of map) entries[at++] = entry;
	return entries;
}

/** The own `eq` and `inArray` terms of `node`'s top-level `and`, added to `into` (the first term of a column counts). */
function collectEqualities(node: WhereNode, sides: Sides, into: Map<string, readonly SqliteValue[]>): void {
	if ("and" in node) {
		for (const each of node.and) collectEqualities(each, sides, into);
		return;
	}
	const term = equalityTerm(node);
	if (term === undefined || sides.isPartner(term.name) || into.has(term.name)) return;
	// As SQLite compares them, and as a list's JSON holds them (`listValue`).
	into.set(term.name, term.values.map(listValue));
}

/** An `eq` or `inArray` term: its column and the values a row may have there. */
function equalityTerm(node: WhereNode): { readonly name: string; readonly values: readonly Scalar[] } | undefined {
	// A stored format (`WhereNode`): told apart by its operator's key.
	if ("eq" in node) return { name: node.eq[0], values: [node.eq[1]] };
	return "inArray" in node ? { name: node.inArray[0], values: node.inArray[1] } : undefined;
}

/**
 * The lead of a plan's order (`PlanShape.lead`): the first order column not fixed to one value, when a list of
 * several fixes it; -1 otherwise, also from `MASKED` on (such an order's bounds are written whole: exact, no arms).
 * `fixedIn` maps order columns to `equalities` entries.
 */
function leadOf(
	fixedIn: readonly number[],
	equalities: readonly (readonly [string, readonly SqliteValue[]])[],
): number {
	for (const [at, entry] of fixedIn.entries()) {
		const count = entry < 0 ? 0 : equalities[entry]![1].length;
		if (count === 1) continue;
		return count > 1 && at < MASKED ? at : -1;
	}
	return -1;
}

/**
 * A plan's bounds layout, made while its condition renders (`ReadPlan`'s constructor): the `equalities` entry fixing
 * each order column, the listed lead (`leadOf`), and with a lead the `list` hook keeping each list term's JSON, made
 * once: the arms bind the same values (`arms`). A count has none.
 */
class BoundsLayout {
	readonly fixedIn: readonly number[];
	readonly lead: number;
	/** How the condition renders its lists: plainly, or keeping their JSON for the arms. */
	readonly list: ConditionSql["list"];
	/**
	 * With a lead: its term (`firstEquality`, an `inArray`: several values fix the column), its list, and each list
	 * term's JSON as the condition rendered it (a term object binds the same values anywhere). Nothing without one.
	 */
	readonly #term:
		| { readonly node: WhereNode; readonly list: ListTerm; readonly encoded: Map<ListTerm, SqliteValue> }
		| undefined;

	constructor(
		counted: boolean,
		condition: WhereNode | undefined,
		columns: readonly string[],
		equalities: readonly (readonly [string, readonly SqliteValue[]])[],
		sides: Sides,
	) {
		this.fixedIn = counted ? NO_FIXED : columns.map((name) => equalities.findIndex(([column]) => column === name));
		this.lead = counted ? -1 : leadOf(this.fixedIn, equalities);
		// A lead is a list of the condition's: it has one.
		const node = this.lead < 0 ? undefined : firstEquality(condition!, columns[this.lead]!, sides);
		// A stored format (`WhereNode`): told apart by its operator's key.
		const leadTerm =
			node !== undefined && "inArray" in node
				? { node, list: node.inArray, encoded: new Map<ListTerm, SqliteValue>() }
				: undefined;
		this.#term = leadTerm;
		this.list =
			leadTerm === undefined
				? inlineList
				: (column, term, params) => {
						const json = listJson(term[1]);
						leadTerm.encoded.set(term, json);
						params.push(json);
						return `${column} IN (${LIST_VALUES})`;
					};
	}

	/**
	 * Once the condition rendered: the shape's `Seek` and, with a lead, what the arms read and bind. The condition
	 * without the lead's term, one CTE per list term in render order (`l0` the lead's, `l1`… the rest's as they
	 * render), each bound by its term's JSON. Only the condition's structure decides the text and the layout, never
	 * which values a list holds or whether two terms share one array.
	 */
	arms(
		condition: WhereNode | undefined,
		sides: Sides,
		bindings: Bindings,
	): { readonly seek: Seek; readonly binding: ArmsBinding | undefined } {
		const { fixedIn, lead } = this;
		const term = this.#term;
		if (term === undefined) return { seek: { fixedIn, lead, rest: undefined, lists: 0 }, binding: undefined };
		const lists = [term.encoded.get(term.list)!];
		const render = conditionSql(sides, bindings, (name, each) => {
			lists.push(term.encoded.get(each)!);
			return `${name} IN (SELECT value FROM l${lists.length - 1})`;
		});
		const params: SqliteValue[] = [];
		const without = withoutTerm(condition!, term.node);
		const rest = without === undefined ? undefined : whereSql(without, params, render);
		return {
			seek: { fixedIn, lead, rest, lists: lists.length },
			binding: { lists, rest: params.length === 0 ? NO_PARAMS : params },
		};
	}
}

/** The own `eq` or `inArray` term of `node`'s top-level `and` that `collectEqualities` counts for `column`. */
function firstEquality(node: WhereNode, column: string, sides: Sides): WhereNode | undefined {
	if ("and" in node) {
		for (const each of node.and) {
			const found = firstEquality(each, column, sides);
			if (found !== undefined) return found;
		}
		return undefined;
	}
	const name = equalityTerm(node)?.name;
	return name === column && !sides.isPartner(name) ? node : undefined;
}

/**
 * `node` without `term`, one of its top-level `and` terms, at its first place in render order (a node may stand twice);
 * `undefined` when nothing is left.
 */
function withoutTerm(node: WhereNode, term: WhereNode): WhereNode | undefined {
	let removed = false;
	const without = (each: WhereNode): WhereNode | undefined => {
		if (!removed && each === term) {
			removed = true;
			return undefined;
		}
		if (removed || !("and" in each)) return each;
		const kept = each.and.flatMap((child) => without(child) ?? []);
		return kept.length === 0 ? undefined : { and: kept };
	};
	return without(node);
}

/**
 * Whether an equality on `columns` is keyed in `table`: together with the `fixed` columns before them they are a
 * leading prefix of its key or of one of its indexes.
 */
function keyedBy(table: TableDefinition, fixed: ReadonlyMap<string, unknown>, columns: readonly string[]): boolean {
	const paths = [table.key, ...[...table.indexes.values()].map((index) => indexPath(index, table.key))];
	return paths.some((path) => {
		let covered = 0;
		for (const name of path) {
			if (columns.includes(name)) covered++;
			else if (!fixed.has(name)) break;
			if (covered === columns.length) return true;
		}
		return false;
	});
}
