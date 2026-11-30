// The plan check's tools (testing.md rule 5), shared by the plugins' plans tests: a SQLite database in memory that
// records the reads of the stores it is asked about, and the plans SQLite makes of them.

import assert from "node:assert/strict";
import { DatabaseSync, type SQLInputValue } from "node:sqlite";
import { type Context, BACKGROUND_CONTEXT as context } from "@earendil-works/p4/v1";

/** A read whose statements are recorded: a query's page, a write that looks rows up. */
export type Read = () => Promise<unknown>;

/** A recording database: the statements read since `reads.clear()`, every one read (`ever`), and their plans. */
export type Recorded = {
	readonly database: DatabaseSync;
	readonly reads: Set<string>;
	readonly ever: Set<string>;
	/** A statement of the test's own, not recorded (a count it waits on). */
	unrecorded(sql: string): ReturnType<DatabaseSync["prepare"]>;
	/** The steps of the plan SQLite makes of statement `sql`. */
	plan(sql: string): string[];
	/** The plans of the statements `read` reads (at least one). */
	plansOf(read: Read): Promise<string[]>;
};

/** A SQLite database in memory recording the `SELECT`s whose text matches `stores` (Chord's table names). */
export function recorded(stores: RegExp): Recorded {
	const database = new DatabaseSync(":memory:");
	const prepare = database.prepare.bind(database);
	const reads = new Set<string>();
	const ever = new Set<string>();
	database.prepare = (sql) => {
		const statement = prepare(sql);
		if (!sql.startsWith("SELECT ") || !stores.test(sql)) return statement;
		const all = statement.all.bind(statement);
		const get = statement.get.bind(statement);
		const iterate = statement.iterate.bind(statement);
		const ran = () => {
			reads.add(sql);
			ever.add(sql);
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
		unrecorded: prepare,
		plan,
		plansOf: async (read) => {
			reads.clear();
			await read();
			if (reads.size === 0) throw new Error("plans: the read read nothing recorded");
			return [...reads].flatMap(plan);
		},
	};
}

/** A named query's first page and the page after it. */
export function pages<A>(
	query: { page(args: A, n: number, ctx: Context, o?: { after: string }): Promise<{ next?: string }> },
	args: A,
): Read[] {
	return [
		() => query.page(args, 1, context),
		async () => {
			const first = await query.page(args, 1, context);
			return first.next === undefined ? undefined : query.page(args, 1, context, { after: first.next });
		},
	];
}

/** `text` with every regular expression character escaped. */
export function escaped(text: string): string {
	return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/**
 * Asserts that each case's reads search their own table (alias `t`) by the index named (or the key: `undefined`), never
 * sort in a temporary B-tree, and find a joined row (alias `p`) by its key.
 */
export async function assertPlans(
	{ plansOf }: Recorded,
	cases: readonly (readonly [string, readonly Read[], string | undefined])[],
): Promise<void> {
	for (const [name, reads, expected] of cases) {
		const plans = (await Promise.all(reads.map((each) => plansOf(each)))).flat();
		const own = plans.find((step) => /^(SEARCH|SCAN) t USING /.test(step));
		const index =
			expected === undefined
				? /^SEARCH t USING PRIMARY KEY /
				: new RegExp(`^(SEARCH|SCAN) t USING (COVERING )?INDEX ${escaped(expected)}( |$)`);
		assert.match(own ?? "", index, `${name}: ${plans.join(" | ")}`);
		assert.ok(!plans.some((step) => step.includes("TEMP B-TREE")), `${name}: ${plans.join(" | ")}`);
		// A joined set (a link's or a grant's thing, a membership's group) is found by its key.
		for (const step of plans.filter((each) => /^(SEARCH|SCAN) p /.test(each))) {
			assert.match(step, /^SEARCH p USING PRIMARY KEY /, `${name}: ${plans.join(" | ")}`);
		}
	}
}
