// Read plans (slice 14 §3.2, §3.3, §5): a query compiled for the tables it reads right now. The plan resolves each
// column set to the table bound to it, checks every column and match the query uses against that table (a trust
// boundary: conditions arrive as data, and a publisher's reload changes its table), lists the tables the read depends
// on with the columns that matter, and renders its statements: the rows of a range, a count, and the probe.

import { ChordError } from "../data/index.ts";
import { invalid } from "../data/internal.ts";
import type { SqliteValue } from "../sqlite/index.ts";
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
import { toSqlite, versionColumn } from "./rows.ts";
import { type ConditionSql, type Order, quote, type Statement, whereSql } from "./sql.ts";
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
 * before it runs instead. In the statement's text: SQLite runs a bound `LIMIT ?` there about 10 µs slower (measured on
 * slice-14's sidebar conditions: 11 against 0.9 µs a lookup).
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
const UNBOUNDED: Range = { limit: 0 };
const NO_PARAMS: readonly SqliteValue[] = [];
const NO_EQUALITIES: readonly (readonly [string, readonly SqliteValue[]])[] = [];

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
 * `ShapeSlot`; a plan keeps of its own only the query and the condition's parameters.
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
		const where = condition === undefined ? undefined : whereSql(condition, params, conditionSql(sides, bindings));
		// A list of exactly its parameters (the one they were pushed to has room for 16 more).
		this.#params = params.length === 0 ? NO_PARAMS : params.slice();
		const made = new PlanShape(table, order, uses, sides, joined?.set.name, select, from, where);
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

	/** The rows of `range` in the plan's order. */
	select(range: Range): Statement {
		const shape = this.#shape;
		const sql = shape.text("select", range, NO_COLUMNS, (filter) => {
			const direction = shape.order.direction === "asc" ? "ASC" : "DESC";
			const sorting = shape.order.columns.map((name) => `${shape.sides.sql(name)} ${direction}`).join(", ");
			return `SELECT ${shape.select} FROM ${shape.from}${filter} ORDER BY ${sorting} LIMIT ?`;
		});
		return { sql, params: [...this.#bound(range), range.limit] };
	}

	/** `count(*)` of the rows matching the condition. */
	count(): Statement {
		const from = this.#shape.from;
		const render = (filter: string): string => `SELECT count(*) AS count FROM ${from}${filter}`;
		return { sql: this.#shape.text("count", UNBOUNDED, NO_COLUMNS, render), params: this.#bound(UNBOUNDED) };
	}

	/**
	 * The probe (slice 14 §3.3): whether a row of `range` has `values` in the own columns `columns`. One row or none.
	 */
	probe(range: Range, columns: readonly string[], values: readonly SqliteValue[]): Statement {
		const from = this.#shape.from;
		const sql = this.#shape.text("probe", range, columns, (filter) => {
			const limited = columns.map((name) => `${OWN}.${quote(name)} = ?`).join(" AND ");
			return `SELECT 1 AS found FROM ${from}${filter}${filter === "" ? " WHERE " : " AND "}${limited} LIMIT 1`;
		});
		return { sql, params: [...this.#bound(range), ...values] };
	}

	/**
	 * At most `PAIRED_ROWS` rows within `bounds` that have `values` in the own columns `columns`, in no order: what a
	 * written row pairs with after its write (a list's window follows its writes by them and places them itself; the
	 * probe asks only whether one exists).
	 */
	paired(bounds: Bounds, columns: readonly string[], values: readonly SqliteValue[]): Statement {
		const shape = this.#shape;
		const sql = shape.text("paired", bounds, columns, (filter) => {
			const limited = columns.map((name) => `${OWN}.${quote(name)} = ?`).join(" AND ");
			const where = `${filter}${filter === "" ? " WHERE " : " AND "}${limited}`;
			return `SELECT ${shape.select} FROM ${shape.from}${where} LIMIT ${PAIRED_ROWS}`;
		});
		return { sql, params: [...this.#bound(bounds), ...values] };
	}

	/** The parameters of a statement's filter, in the order `filter` renders them: the condition's, then the bounds'. */
	#bound(range: Bounds): SqliteValue[] {
		return [...this.#params, ...(range.after ?? NO_COLUMNS), ...(range.through ?? NO_COLUMNS)];
	}
}

const NO_TEXTS: readonly Rendered[] = [];

/**
 * How many statement texts besides the first a shape finds by comparing fields; past them a map by text key. A scan
 * of 8 costs about what building the key does (measured with probes of 4 to 4,960 shapes, \`read-plan.test.ts\`).
 */
const SCANNED = 8;

/**
 * What the plans of one named query share when their products are equal (`sameAs`): the uses, the order, the select
 * list, the tables read and the condition's text, and the statement texts rendered from them. Only strings are
 * cached: nothing of a read, its parameters or its bindings.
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
	) {
		this.table = table;
		this.order = order;
		this.uses = uses;
		this.sides = sides;
		this.partner = partner;
		this.select = select;
		this.from = from;
		this.where = where;
	}

	/**
	 * Whether `other` renders the same statements and gives the same skip test: every product equal, field by field
	 * (the texts by value, the uses in order).
	 */
	sameAs(other: PlanShape): boolean {
		return (
			this.table === other.table &&
			this.partner === other.partner &&
			this.from === other.from &&
			this.select === other.select &&
			this.where === other.where &&
			this.order.direction === other.order.direction &&
			sameList(this.order.columns, other.order.columns) &&
			this.uses.length === other.uses.length &&
			this.uses.every((use, at) => sameUse(use, other.uses[at]!))
		);
	}

	/**
	 * The text of one of its statements, rendered once per shape (which bounds the range has and how long, which
	 * columns a probe is limited by): a probe runs per written key and read, so only its parameters are built per call.
	 */
	text(kind: string, range: Bounds, columns: readonly string[], render: (filter: string) => string): string {
		// Found field by field among the first few, not by a text key built per call (a probe runs per written key and
		// read); past them by a text key in a map: a plan of hundreds of probe shapes would scan them all per probe.
		const after = range.after?.length ?? -1;
		const through = range.through?.length ?? -1;
		const first = this.#first;
		if (first !== undefined && renders(first, kind, after, through, columns)) return first.text;
		const texts = this.#texts ?? NO_TEXTS;
		for (const each of texts) if (renders(each, kind, after, through, columns)) return each.text;
		const key = texts.length < SCANNED ? undefined : `${kind}|${after}|${through}|${columns.join(",")}`;
		const found = key === undefined ? undefined : this.#byKey?.get(key);
		if (found !== undefined) return found;
		const text = render(this.#filter(range));
		if (key !== undefined) {
			this.#byKey ??= new Map();
			this.#byKey.set(key, text);
			return text;
		}
		const rendered = { kind, after, through, columns: columns.slice(), text };
		if (first === undefined) this.#first = rendered;
		else if (this.#texts === undefined) this.#texts = [rendered];
		else this.#texts.push(rendered);
		return text;
	}

	/** ` WHERE …` of the condition and the range's bounds (row-value comparisons over the leading order columns). */
	#filter(range: Bounds): string {
		const conditions: string[] = this.where === undefined ? [] : [this.where];
		const asc = this.order.direction === "asc";
		const bound = (position: Position, operator: string): void => {
			const columns = this.order.columns.slice(0, position.length).map(this.sides.sql).join(", ");
			conditions.push(`(${columns}) ${operator} (${position.map(() => "?").join(", ")})`);
		};
		if (range.after !== undefined) bound(range.after, asc ? ">" : "<");
		if (range.through !== undefined) bound(range.through, asc ? "<=" : ">=");
		return conditions.length === 0 ? "" : ` WHERE ${conditions.join(" AND ")}`;
	}
}

/** A statement's text with what it was rendered for: its kind, its bounds' lengths (-1: none), a probe's columns. */
type Rendered = {
	readonly kind: string;
	readonly after: number;
	readonly through: number;
	readonly columns: readonly string[];
	readonly text: string;
};

function renders(
	rendered: Rendered,
	kind: string,
	after: number,
	through: number,
	columns: readonly string[],
): boolean {
	return (
		rendered.kind === kind &&
		rendered.after === after &&
		rendered.through === through &&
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

/** How the condition's columns and `exists` render: own and partner columns by alias, an `exists` as a subquery. */
function conditionSql(sides: Sides, bindings: Bindings): ConditionSql {
	const column = sides.sql;
	return { column, exists: (node, params) => existsSql(node, params, column, 0, bindings) };
}

function existsSql(
	node: ExistsNode,
	params: SqliteValue[],
	outer: (name: string) => string,
	depth: number,
	bindings: Bindings,
): string {
	const [set, pairs, inner] = node;
	const alias = `e${depth}`;
	const column = (name: string): string => `${alias}.${quote(name)}`;
	const matched = pairs.map(([name, enclosing]) => `${column(name)} = ${outer(enclosing)}`);
	const render: ConditionSql = {
		column,
		exists: (nested, into) => existsSql(nested, into, column, depth + 1, bindings),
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
	// A stored format (`WhereNode`): told apart by its operator's key.
	const term =
		"eq" in node
			? { name: node.eq[0], values: [node.eq[1]] }
			: "inArray" in node
				? { name: node.inArray[0], values: node.inArray[1] }
				: undefined;
	if (term === undefined || sides.isPartner(term.name) || into.has(term.name)) return;
	// As SQLite binds them: a node's strings are checked, not normalized (a lone surrogate binds as U+FFFD).
	into.set(
		term.name,
		term.values.map((each) => toSqlite(typeof each === "string" ? each.toWellFormed() : each)),
	);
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
