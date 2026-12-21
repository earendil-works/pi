// The plan check's tools (testing.md rule 6), shared by the plugins' plans tests: a SQLite database in memory that
// records the reads of the stores it is asked about, and the plans SQLite makes of them.

import assert from "node:assert/strict";
import { DatabaseSync, type SQLInputValue } from "node:sqlite";
import { type Context, BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";

/**
 * A read whose statements are recorded: a query's page, a write that looks rows up. Only what it reads after `begin`
 * counts, when it calls it (a next page's read, after the first page that gave its bookmark).
 */
export type Read = (begin: () => void) => Promise<unknown>;

/**
 * A recording database: the statements read since `reads.clear()`, every one read (`ever`), every execution in order
 * (`runs`: a test empties it to count one phase's physical reads; `reads` keeps a statement once), and their plans.
 */
export type Recorded = {
	readonly database: DatabaseSync;
	readonly reads: Set<string>;
	readonly ever: Set<string>;
	readonly runs: string[];
	/** A statement of the test's own, not recorded (a count it waits on). */
	unrecorded(sql: string): ReturnType<DatabaseSync["prepare"]>;
	/** The steps of the plan SQLite makes of statement `sql`. */
	plan(sql: string): string[];
	/** The plans of the statements `read` reads (at least one), each statement's steps on its own. */
	plansOf(read: Read): Promise<string[][]>;
};

/** A SQLite database in memory recording the reads whose text matches `stores` (Chord's table names). */
export function recorded(stores: RegExp): Recorded {
	const database = new DatabaseSync(":memory:");
	const prepare = database.prepare.bind(database);
	const reads = new Set<string>();
	const ever = new Set<string>();
	const runs: string[] = [];
	database.prepare = (sql) => {
		const statement = prepare(sql);
		// A read is a `SELECT`, or one with its lists in CTEs first (Chord's arms over a list: `WITH … SELECT`).
		if (!/^(SELECT|WITH) /.test(sql) || !stores.test(sql)) return statement;
		const all = statement.all.bind(statement);
		const get = statement.get.bind(statement);
		const iterate = statement.iterate.bind(statement);
		const ran = () => {
			reads.add(sql);
			ever.add(sql);
			runs.push(sql);
		};
		// Chord passes positional parameters only.
		const listed = (...parameters: SQLInputValue[]) => {
			ran();
			return all(...parameters);
		};
		const iterated = (...parameters: SQLInputValue[]) => {
			ran();
			return iterate(...parameters);
		};
		const one = (...parameters: SQLInputValue[]) => {
			ran();
			return get(...parameters);
		};
		return Object.assign(statement, { all: listed, get: one, iterate: iterated });
	};
	const plan = (sql: string) =>
		prepare(`EXPLAIN QUERY PLAN ${sql}`)
			.all(
				...sql
					.split("?")
					.slice(1)
					.map(() => 0),
			)
			.map((step) => String(step.detail));
	return {
		database,
		reads,
		ever,
		runs,
		unrecorded: prepare,
		plan,
		plansOf: async (read) => {
			reads.clear();
			await read(() => reads.clear());
			if (reads.size === 0) throw new Error("plans: the read read nothing recorded");
			return [...reads].map(plan);
		},
	};
}

/** A named query the plan check pages through. */
type Paged<A> = { page(args: A, n: number, ctx: Context, o?: { after: string }): Promise<{ next?: string }> };

/** A named query's first page (of one row). */
export function first<A>(query: Paged<A>, args: A): Read[] {
	return [() => query.page(args, 1, context)];
}

/**
 * A named query's first page (of one row) and the page after it, read on its own after the first gave its bookmark:
 * the query must have a second row (the test seeds one).
 */
export function pages<A>(query: Paged<A>, args: A): Read[] {
	return [
		() => query.page(args, 1, context),
		async (begin) => {
			const { next } = await query.page(args, 1, context);
			if (next === undefined) throw new Error("plans: no second page: seed a second row");
			begin();
			return query.page(args, 1, context, { after: next });
		},
	];
}

/** `text` with every regular expression character escaped. */
export function escaped(text: string): string {
	return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/**
 * Asserts that each case's reads, one at a time, read their own table (alias `t`) in every statement by the index named
 * (a search, or an ordered walk of it: `SCAN t USING INDEX`) or by the key (`undefined`: a search of the key), never
 * sort in a temporary B-tree, and find a joined row (alias `p`) by its key.
 */
export async function assertPlans(
	{ plansOf }: Recorded,
	cases: readonly (readonly [string, readonly Read[], string | undefined])[],
): Promise<void> {
	for (const [name, reads, expected] of cases) {
		const index =
			expected === undefined
				? /^SEARCH t USING PRIMARY KEY /
				: new RegExp(`^(SEARCH|SCAN) t USING (COVERING )?INDEX ${escaped(expected)}( |$)`);
		for (const read of reads) {
			const plans = await plansOf(read).catch((error: Error) => {
				throw new Error(`${name}: ${error.message}`);
			});
			for (const plan of plans) {
				const shown = `${name}: ${plan.join(" | ")}`;
				const own = plan.filter((step) => /^(SEARCH|SCAN) t( |$)/.test(step));
				assert.ok(own.length > 0, shown);
				for (const step of own) assert.match(step, index, shown);
				assert.ok(!plan.some((step) => step.includes("TEMP B-TREE")), shown);
				// A joined set (a link's or a grant's thing, a membership's group) is found by its key.
				for (const step of plan.filter((each) => /^(SEARCH|SCAN) p /.test(each))) {
					assert.match(step, /^SEARCH p USING PRIMARY KEY /, shown);
				}
			}
		}
	}
}
