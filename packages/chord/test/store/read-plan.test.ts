// Read plans (slice 14 §3.3, §5, §6): `exists`, `existsNode`, the one-to-one join and conditions as data, compiled
// against the store's bindings and run on SQLite; what a plan refuses before any SQL; the uses it lists for the skip
// test; the query plans: a joined read is driven from its own table, a probe is a keyed lookup; and how a range's
// bounds are written so SQLite seeks to them (ERNDL-1406).

import { afterEach, describe, expect, it, vi } from "vitest";
import { BACKGROUND_CONTEXT as context } from "../../src/context/index.ts";
import { bool, hostKind, int, num, opt, str } from "../../src/contracts/index.ts";
import { BOUND_LIMIT } from "../../src/sqlite/index.ts";
import { Batch } from "../../src/state/internal.ts";
import { defineColumns } from "../../src/store/column-set.ts";
import {
	and,
	checkNode,
	compile,
	eq,
	exists,
	existsNode,
	gt,
	inArray,
	isNull,
	ne,
	not,
	or,
	prefix,
	type WhereNode,
} from "../../src/store/expression.ts";
import { host } from "../../src/store/host-column.ts";
import { OpenQuery } from "../../src/store/open-query.ts";
import { readPage } from "../../src/store/page.ts";
import { type Query, query } from "../../src/store/query.ts";
import type { ReadRun } from "../../src/store/read.ts";
import { PAIRED_ROWS, type Range, ReadPlan, type ShapeSlot, type StoredRead } from "../../src/store/read-plan.ts";
import { ReadRefresh } from "../../src/store/reads.ts";
import type { StagedWrite } from "../../src/store/step.ts";
import type { ChordStore } from "../../src/store/store.ts";
import { defineTable, type TableDefinition } from "../../src/store/table.ts";
import { TableChanges } from "../../src/store/table-changes.ts";
import type { TableHandle } from "../../src/store/table-handle.ts";
import { expectCollected, memoryStore, metered, tableIn, visitCountingStore } from "../support.ts";

const SessionColumns = defineColumns("sessions.columns", {
	columns: { id: str(), app: str(), private: bool(), lastTouch: int(), archivedAt: opt(int()) },
	key: ["id"],
});
const Sessions = defineTable("sessions", {
	version: 1,
	columns: { ...SessionColumns.columns, title: str() },
	key: ["id"],
	indexes: { by_app: ["app", "lastTouch"] },
	exposes: SessionColumns,
});
const TeamSessions = defineColumns("club.team-sessions", {
	columns: { team: str(), session: str() },
	key: ["team", "session"],
	indexes: { ofSession: ["session"] },
});
const Teams = defineTable("teams", {
	version: 1,
	columns: { ...TeamSessions.columns, note: opt(str()) },
	key: ["team", "session"],
	indexes: { of_session: ["session"] },
	exposes: TeamSessions,
});
const Notes = defineTable("notes", {
	version: 1,
	columns: { id: int(), session: opt(str()), n: int() },
	key: ["id"],
});

let store: ChordStore;
afterEach(async () => {
	await store?.close(context);
});

const FENCE = { admit: () => true, adopt: () => {} };

/** A store with the three tables, their sets bound, and some rows. */
async function seeded(): Promise<Map<TableDefinition, string>> {
	store = await memoryStore();
	const tables = new Map<TableDefinition, string>();
	const staged: StagedWrite[] = [];
	for (const definition of [Sessions, Teams, Notes] as TableDefinition[]) {
		const handle = await tableIn(store, definition);
		tables.set(definition, handle.sql.table);
		if (definition.exposes !== undefined) {
			store.reads.bind(definition.exposes.name, { table: handle.sql.table, definition }, tables);
		}
		const changes = new TableChanges(handle, staged);
		if (definition === Sessions) {
			for (const [index, app] of ["club", "club", "family", "club"].entries()) {
				changes.put({ id: `s${index}`, app, private: index === 2, lastTouch: 10 * index, title: `t${index}` });
			}
		} else if (definition === Teams) {
			for (const [team, session] of [
				["u12", "s0"],
				["u12", "s1"],
				["u14", "s1"],
				["u12", "gone"],
			]) {
				changes.put({ team, session });
			}
		} else {
			changes.put({ id: 1, session: "s0", n: 1 });
			changes.put({ id: 2, n: 2 });
			changes.put({ id: 3, session: "s2", n: 3 });
		}
	}
	await store.commit(staged, FENCE, context);
	return tables;
}

/** The plan of `q` over the seeded store, and its rows for `range`. */
async function planned(q: Query, range: Range = { limit: 10 }) {
	const tables = await seeded();
	const plan = new ReadPlan(q, tables.get(q.table)!, {}, "rows", store.reads);
	const { sql, params } = plan.select(range);
	const rows = await store.read((executor) => executor.all<StoredRead>(sql, ...params), context);
	return { plan, rows, tables };
}

/** The query plan SQLite chose for a statement, one line per step. */
async function explained(statement: { readonly sql: string; readonly params: readonly unknown[] }): Promise<string> {
	const steps = await store.read(
		(executor) =>
			executor.all<{ detail: string }>(`EXPLAIN QUERY PLAN ${statement.sql}`, ...(statement.params as never[])),
		context,
	);
	return steps.map(({ detail }) => detail).join("; ");
}

describe("bool index columns (ERNDL-1317)", () => {
	const Children = defineTable("children", {
		version: 1,
		columns: { id: str(), parent: str(), showsPeople: bool(), name: str() },
		key: ["id"],
		indexes: { showing: ["parent", "showsPeople"] },
	});

	it("runs an equality on a bool index column through the index", async () => {
		store = await memoryStore();
		const handle = await tableIn(store, Children);
		const staged: StagedWrite[] = [];
		const changes = new TableChanges(handle, staged);
		for (let at = 0; at < 20; at++)
			changes.put({ id: `c${at}`, parent: "p", showsPeople: at % 5 === 0, name: `n${at}` });
		await store.commit(staged, FENCE, context);
		const q = query(Children).where((c) => and(eq(c.parent, "p"), eq(c.showsPeople, true)));
		const plan = new ReadPlan(q, handle.sql.table, {}, "rows", store.reads);
		expect(await explained(plan.select({ limit: 10 }))).toMatch(/USING (COVERING )?INDEX .*showing/);
		const { sql, params } = plan.select({ limit: 10 });
		const rows = await store.read((executor) => executor.all<StoredRead>(sql, ...params), context);
		expect(rows.map((row) => row.id)).toEqual(["c0", "c10", "c15", "c5"]);
	});
});

describe("exists", () => {
	it("is true for a row with a matching row in the set's table, with and without an inner condition", async () => {
		const all = await planned(query(Sessions).where((s) => exists(TeamSessions, { session: s.id })));
		expect(all.rows.map((row) => row.id)).toEqual(["s0", "s1"]);
		const u14 = await planned(
			query(Sessions).where((s) => exists(TeamSessions, { session: s.id }, (t) => eq(t.team, "u14"))),
		);
		expect(u14.rows.map((row) => row.id)).toEqual(["s1"]);
	});

	it("negates and nests", async () => {
		const none = await planned(
			query(Sessions).where((s) => and(eq(s.app, "club"), not(exists(TeamSessions, { session: s.id })))),
		);
		expect(none.rows.map((row) => row.id)).toEqual(["s3"]);
		// Teams whose session is a club session that is itself in u14.
		const nested = await planned(
			query(Teams).where((t) =>
				exists(SessionColumns, { id: t.session }, (s) =>
					and(
						eq(s.app, "club"),
						exists(TeamSessions, { session: s.id }, (x) => eq(x.team, "u14")),
					),
				),
			),
		);
		expect(nested.rows.map((row) => [row.team, row.session])).toEqual([
			["u12", "s1"],
			["u14", "s1"],
		]);
	});

	it("matches by the key, a prefix of it, or a declared index; anything else is refused, naming the columns", () => {
		expect(() => query(Sessions).where((s) => exists(TeamSessions, { team: s.app, session: s.id }))).not.toThrow();
		expect(() => query(Sessions).where((s) => exists(TeamSessions, { team: s.app }))).not.toThrow();
		const Loose = defineColumns("loose", { columns: { a: str(), b: str() }, key: ["a"] });
		expect(() => query(Sessions).where((s) => exists(Loose, { b: s.id }))).toThrow(
			"loose is matched by (b), no leading prefix of its key (a)",
		);
		const Counted = defineColumns("counted", { columns: { n: int() }, key: ["n"] });
		expect(() => query(Sessions).where((s) => exists(Counted, { n: s.id as never }))).toThrow("differ in type");
	});

	it("is refused in writes", async () => {
		const tables = await seeded();
		const handle = await tableIn(store, Sessions);
		const changes = new TableChanges(handle, []);
		const where = (s: typeof Sessions.refs) => exists(TeamSessions, { session: s.id as never });
		expect(() => changes.updateWhere(where, { title: "x" })).toThrow("exists is for queries, not for writes");
		expect(() => changes.deleteWhere(where)).toThrow("exists is for queries, not for writes");
		expect(tables.size).toBe(3);
	});

	it("matches nothing for a NULL in a matched column: the exists is false", async () => {
		const noted = await planned(query(Notes).where((n) => exists(SessionColumns, { id: n.session })));
		expect(noted.rows.map((row) => row.id)).toEqual([1, 3]);
	});
});

describe("existsNode and whereNode", () => {
	const clubOnly = compile(SessionColumns, eq(SessionColumns.refs.app, "club"));

	it("take a condition as data: an optional pointer keeps its row, a pointer to a hidden row drops it", async () => {
		const feed = await planned(
			query(Notes).where((n) => or(isNull(n.session), existsNode(SessionColumns, { id: n.session }, clubOnly))),
		);
		expect(feed.rows.map((row) => row.id)).toEqual([1, 2]);
		const own = await planned(query(Sessions).whereNode(SessionColumns, clubOnly));
		expect(own.rows.map((row) => row.id)).toEqual(["s0", "s1", "s3"]);
	});

	it("apply to a joined set, with an exists matched on the partner", async () => {
		const inU14 = compile(
			SessionColumns,
			exists(TeamSessions, { session: SessionColumns.refs.id }, (t) => eq(t.team, "u14")),
		);
		const joined = await planned(
			query(Teams)
				.where((t) => eq(t.team, "u12"))
				.join(SessionColumns, (t) => ({ id: t.session }))
				.whereNode(SessionColumns, inU14),
		);
		expect(joined.rows.map((row) => row.session)).toEqual(["s1"]);
	});

	it("refuse a malformed node before anything is rendered", () => {
		const refused = (node: unknown): string => {
			try {
				checkNode(node, SessionColumns, "whereNode");
				return "accepted";
			} catch (error) {
				return (error as { reason?: string }).reason === "args" ? (error as Error).message : String(error);
			}
		};
		expect(refused({ like: ["app", "x"] })).toContain('unknown kind "like"');
		expect(refused({ eq: ["app", "x"], ne: ["app", "y"] })).toContain("one kind");
		expect(refused({ eq: ["app", 5] })).toContain("5 is not a str value");
		expect(refused({ eq: ["nope", "x"] })).toContain('no column "nope"');
		expect(refused({ exists: ["club.team-sessions", [], null] })).toContain("matched pairs");
		expect(refused({ exists: ["club.team-sessions", [["session", "nope"]], null] })).toContain('no column "nope"');
		let deep: unknown = { eq: ["app", "x"] };
		for (let depth = 0; depth < 20; depth++) deep = { not: deep };
		expect(refused(deep)).toContain("nested deeper");
		expect(() => query(Sessions).whereNode(TeamSessions, clubOnly)).toThrow();
	});

	it("check a nested exists against the table bound to its set when the read opens", async () => {
		const tables = await seeded();
		const plan = (node: WhereNode): ReadPlan =>
			new ReadPlan(query(Sessions).whereNode(SessionColumns, node), tables.get(Sessions)!, {}, "rows", store.reads);
		expect(() => plan({ exists: ["club.team-sessions", [["team", "id"]], { eq: ["nope", "x"] }] })).toThrow(
			'no column "nope"',
		);
		expect(() => plan({ exists: ["club.team-sessions", [["note", "id"]], null] })).toThrow("no leading prefix");
		expect(() => plan({ exists: ["nobody.serves", [["x", "id"]], null] })).toThrow(
			'column set "nobody.serves" is not served',
		);
	});
});

describe("join", () => {
	const page = query(Teams)
		.where((t) => eq(t.team, "u12"))
		.join(SessionColumns, (t) => ({ id: t.session }))
		.where((_t, session) => eq(session.app, "club"))
		.orderBy((_t, session) => session.lastTouch, "desc");

	it("pairs each row with the one row of that key, drops a row without a partner, orders by a partner column", async () => {
		const { rows } = await planned(page);
		expect(rows.map((row) => [row.session, row["sessions.columns:lastTouch"]])).toEqual([
			["s1", 10],
			["s0", 0],
		]);
	});

	it("continues after a position of a joined order, and ends through one", async () => {
		const after = await planned(page, { after: [10, "u12", "s1"], limit: 10 });
		expect(after.rows.map((row) => row.session)).toEqual(["s0"]);
		const through = await planned(page, { through: [10, "u12", "s1"], limit: 10 });
		expect(through.rows.map((row) => row.session)).toEqual(["s1"]);
		// A position of the leading order columns alone bounds every row equal in them.
		const prefix = await planned(page, { through: [10], limit: 10 });
		expect(prefix.rows.map((row) => row.session)).toEqual(["s1"]);
	});

	it("refuses a match short of the whole key, a second join, the table's own set and a column of another type", () => {
		const teams = query(Sessions);
		expect(() => teams.join(TeamSessions, (s) => ({ session: s.id }))).toThrow("the match covers the whole key");
		expect(() => page.join(TeamSessions, (t) => ({ team: t.team, session: t.session }))).toThrow("joins one set");
		expect(() => query(Teams).join(TeamSessions, (t) => ({ team: t.team, session: t.session }))).toThrow(
			"the set is the table's own",
		);
		expect(() => query(Notes).join(SessionColumns, (n) => ({ id: n.n as never }))).toThrow("differ in type");
	});

	it("is driven from the query's own table, whatever the planner would prefer", async () => {
		const { plan } = await planned(page);
		expect(await explained(plan.select({ limit: 51 }))).toMatch(/^SEARCH t .*; SEARCH p USING PRIMARY KEY/);
	});

	it("fails a read whose partner column is not what it was written for", async () => {
		const tables = await seeded();
		const Other = defineColumns("sessions.columns", { columns: { id: str(), app: int() }, key: ["id"] });
		const q = query(Teams)
			.join(Other, (t) => ({ id: t.session }))
			.where((_t, session) => eq(session.app, 1));
		expect(() => new ReadPlan(q, tables.get(Teams)!, {}, "rows", store.reads)).toThrow(
			'column "app" of column set "sessions.columns" is not what this read was written for',
		);
	});
});

describe("uses and the probe", () => {
	it("lists each table a read uses with the columns it depends on", async () => {
		const q = query(Teams)
			.where((t) => inArray(t.team, ["u12"]))
			.join(SessionColumns, (t) => ({ id: t.session }))
			.where((_t, session) => and(eq(session.app, "club"), isNull(session.archivedAt)))
			.orderBy((_t, session) => session.lastTouch, "desc");
		const tables = await seeded();
		const plan = new ReadPlan(q, tables.get(Teams)!, { reads: [], partnerReads: ["id"] }, "rows", store.reads);
		const [own, joined] = plan.uses;
		expect([own!.role, [...own!.depends].sort()]).toEqual(["own", ["session", "team"]]);
		expect([joined!.role, [...joined!.depends].sort(), [...joined!.enters].sort()]).toEqual([
			"joined",
			["app", "archivedAt", "id", "lastTouch"],
			["app", "archivedAt", "lastTouch"],
		]);
		// The match column after the column the query fixes: the key (team, session).
		expect([joined!.pairs, joined!.keyed]).toEqual([["session"], true]);
		const counted = new ReadPlan(q, tables.get(Teams)!, {}, "count", store.reads);
		expect([...counted.uses[1]!.depends].sort()).toEqual(["app", "archivedAt", "id"]);
	});

	it("is one keyed lookup: by the own key, by a join's match, by an exists' match", async () => {
		const tables = await seeded();
		const team = query(Teams)
			.where((t) => eq(t.team, "u12"))
			.join(SessionColumns, (t) => ({ id: t.session }))
			.orderBy((_t, session) => session.lastTouch, "desc");
		const teamPlan = new ReadPlan(team, tables.get(Teams)!, {}, "rows", store.reads);
		expect(await explained(teamPlan.probe({ limit: 1 }, ["session"], ["s1"]))).toMatch(
			/^SEARCH t USING PRIMARY KEY \(team=\? AND session=\?\)/,
		);
		const visible = query(Sessions)
			.where((s) =>
				and(
					eq(s.app, "club"),
					exists(TeamSessions, { session: s.id }, (t) => eq(t.team, "u12")),
				),
			)
			.orderBy((s) => s.lastTouch, "desc");
		const visiblePlan = new ReadPlan(visible, tables.get(Sessions)!, {}, "rows", store.reads);
		expect(await explained(visiblePlan.probe({ limit: 1 }, ["id"], ["s1"]))).toMatch(
			/^SEARCH t USING PRIMARY KEY \(id=\?\)/,
		);
		const use = visiblePlan.uses.find(({ role }) => role === "exists")!;
		expect([use.pairedBy, use.pairs, use.keyed, use.stable]).toEqual([["session"], ["id"], true, true]);
	});

	// D61: a window's keyed lookup asks for a constant number of rows, so its limit is in the text (as the probe's), and
	// orders no rows: the window places them itself.
	it("pairs a written row by one keyed lookup with its limit in the text and no order", async () => {
		const tables = await seeded();
		const q = query(Sessions)
			.where((s) => eq(s.app, "club"))
			.orderBy((s) => s.lastTouch, "desc");
		const plan = new ReadPlan(q, tables.get(Sessions)!, {}, "rows", store.reads);
		const paired = plan.paired({ through: [10, "s1"] }, ["id"], ["s1"]);
		expect(paired.sql).toMatch(new RegExp(`t\\."id" = \\? LIMIT ${PAIRED_ROWS}$`));
		expect(paired.sql).not.toMatch(/ORDER BY/);
		// The bound first (so SQLite takes it as its range before the condition's own), then the condition.
		expect(paired.params).toEqual([10, "s1", "club", "s1"]);
		expect(await explained(paired)).toMatch(/^SEARCH t USING PRIMARY KEY \(id=\?\)/);
	});

	// D83: a bare `LIMIT ?` makes SQLite compile the statement at every run; `BOUND_LIMIT` keeps one prepared statement.
	it("selects a range with its limit bound as BOUND_LIMIT, the last parameter: one text for every limit", async () => {
		const tables = await seeded();
		const q = query(Sessions)
			.where((s) => eq(s.app, "club"))
			.orderBy((s) => s.lastTouch, "desc");
		const plan = new ReadPlan(q, tables.get(Sessions)!, {}, "rows", store.reads);
		const [one, many, all] = [1, 51, -1].map((limit) => plan.select({ limit }));
		expect(one!.sql.endsWith(` ${BOUND_LIMIT}`)).toBe(true);
		expect([many!.sql, all!.sql]).toEqual([one!.sql, one!.sql]);
		expect([one!.params, all!.params]).toEqual([
			["club", 1],
			["club", -1],
		]);
		const behind = plan.select({ after: [10, "s1"], limit: 3 });
		expect(behind.sql.endsWith(` ${BOUND_LIMIT}`)).toBe(true);
		expect(behind.params).toEqual([10, "s1", "club", 3]);
	});

	it("probes with `LIMIT 1` in the text: no limit parameter", async () => {
		const tables = await seeded();
		const q = query(Sessions)
			.where((s) => eq(s.app, "club"))
			.orderBy((s) => s.lastTouch, "desc");
		const probe = new ReadPlan(q, tables.get(Sessions)!, {}, "rows", store.reads).probe(
			{ through: [10, "s1"], limit: 1 },
			["id"],
			["s1"],
		);
		expect(probe.sql).toMatch(/t\."id" = \? LIMIT 1$/);
		expect(probe.params).toEqual([10, "s1", "club", "s1"]);
	});

	it("has no keyed probe where the own table has no index for the match", async () => {
		const tables = await seeded();
		const q = query(Notes).join(SessionColumns, (n) => ({ id: n.session }));
		const plan = new ReadPlan(q, tables.get(Notes)!, {}, "rows", store.reads);
		expect(plan.uses[1]!.keyed).toBe(false);
	});
});

describe("what a read was written for, checked when it opens (code review round 1)", () => {
	const Own = defineTable("own", { version: 1, columns: { id: int(), partner: str() }, key: ["id"] });

	it("refuses a joined set whose key the bound table has differently: the join would pair a row with several", () => {
		// Sol 1, Astra S2.
		const Old = defineColumns("partners", { columns: { id: str(), tenant: str() }, key: ["id"] });
		const New = defineColumns("partners", { columns: { id: str(), tenant: str() }, key: ["id", "tenant"] });
		const Partner = defineTable("partner", { version: 1, columns: New.columns, key: ["id", "tenant"], exposes: New });
		const q = query(Own).join(Old, (row) => ({ id: row.partner }));
		const bindings = new Map([[Old.name, { table: "partner", definition: Partner as TableDefinition }]]);
		expect(() => new ReadPlan(q, "own", {}, "rows", bindings)).toThrow(
			'column set "partners" is joined by (id), its key is (id, tenant): not what this read was written for',
		);
	});

	it("refuses a column an exists compares that the bound table has with another type; an unused one may change", () => {
		// Sol 1: the reader compares `score` as an int; the publisher made it a num.
		const Old = defineColumns("scores", { columns: { id: int(), score: int(), note: str() }, key: ["id"] });
		const retyped = { id: int(), score: num(), note: str() };
		const Retyped = defineColumns("scores", { columns: retyped, key: ["id"] });
		const Unused = defineColumns("scores", { columns: { id: int(), score: int(), note: int() }, key: ["id"] });
		const bound = (set: typeof Retyped | typeof Unused) => {
			const definition = defineTable("other", { version: 1, columns: set.columns, key: ["id"], exposes: set });
			return new Map([[set.name, { table: "other", definition: definition as TableDefinition }]]);
		};
		const q = query(Own).where((row) => exists(Old, { id: row.id }, (t) => eq(t.score, 1)));
		expect(() => new ReadPlan(q, "own", {}, "rows", bound(Retyped))).toThrow(
			'column "score" of column set "scores" is not what this read was written for',
		);
		expect(() => new ReadPlan(q, "own", {}, "rows", bound(Unused))).not.toThrow();
	});

	it("takes a condition as data only with canonical host keys, and no ordering of a host column", () => {
		const Project = hostKind("project", { id: str() });
		const Owned = defineColumns("owned", { columns: { id: int(), project: host(Project) }, key: ["id"] });
		const refused = (node: unknown): string => {
			try {
				checkNode(node, Owned, "whereNode");
				return "accepted";
			} catch (error) {
				return (error as Error).message;
			}
		};
		const key = compile(Owned, eq(Owned.refs.project, Project({ id: "p1" })));
		expect(refused(key)).toBe("accepted");
		expect(refused({ eq: ["project", "p1"] })).toContain('"p1" is no address key of project');
		expect(refused({ inArray: ["project", ["session|p1"]] })).toContain("is no address key of project");
		expect(refused({ lt: ["project", "project|p1"] })).toContain('lt on host(...) column "project"');
		expect(refused({ prefix: ["project", "project|"] })).toContain("prefix on host(...) column");
		expect(refused({ isNull: "project" })).toContain("isNull on host(...) column");
	});
});

describe("a table handle's own reads", () => {
	it("page and count take an exists, and refuse a joined query instead of ignoring the join", async () => {
		// Astra S3.
		await seeded();
		const sessions = await tableIn(store, Sessions);
		const inTeam = query(Sessions).where((s) => exists(TeamSessions, { session: s.id }));
		expect((await sessions.page(inTeam, 10, context)).items.map((row) => row.id)).toEqual(["s0", "s1"]);
		expect(await sessions.count(inTeam, context)).toBe(2);
		const teams = await tableIn(store, Teams);
		const joined = query(Teams).join(SessionColumns, (t) => ({ id: t.session }));
		await expect(teams.page(joined, 10, context)).rejects.toThrow("a joined query is read as a named query");
		await expect(teams.count(joined, context)).rejects.toThrow("a joined query is read as a named query");
	});
});

describe("a named query's shape, shared (hot-path pass)", () => {
	const ofApp = (app: string) => query(Sessions).where((s) => eq(s.app, app));
	const inTeams = (app: string) =>
		query(Sessions).where((s) => and(eq(s.app, app), exists(TeamSessions, { session: s.id })));

	/** Opens a read of `q` sharing its shape through `slot`, loaded; its runs collected. */
	async function opened(q: Query, slot: ShapeSlot, tables: Map<TableDefinition, string>, batch: Batch) {
		const spec = { query: q, table: tables.get(Sessions)!, projection: {}, owner: tables, shapes: slot };
		const open = new OpenQuery({ store, batch }, spec, "rows", { rebound: () => {} }, context);
		const runs: ReadRun[] = [];
		const read = open.read({ kind: "rows", range: { limit: 10 } }, { adopt: (run) => void runs.push(run) });
		await read.load(context);
		return {
			open,
			read,
			runs,
			plan: () => (open.compiled as Extract<typeof open.compiled, { kind: "compiled" }>).plan,
		};
	}

	/** Commits `write`'s writes to `handle`'s table with the refresh a transaction stages: its runs, probes and skips. */
	async function costOf(handle: TableHandle, batch: Batch, write: (changes: TableChanges) => void) {
		const meter = await metered();
		const staged: StagedWrite[] = [];
		const changes = new TableChanges(handle, staged);
		write(changes);
		const refresh = new ReadRefresh(store.reads, [handle.sql.table], () => changes.changes(), meter.context);
		staged.push(refresh.write);
		const fence = { admit: () => true, adopt: () => batch.commit(() => refresh.adopt(), meter.context) };
		await store.commit(staged, fence, meter.context);
		const counts = meter.counts();
		return [counts["chord.query.runs"] ?? 0, counts["chord.query.probes"] ?? 0, counts["chord.query.skips"] ?? 0];
	}

	it("is one for plans whose products are equal, and never across other texts, slots or none", async () => {
		const tables = await seeded();
		const slot: ShapeSlot = { last: undefined };
		const plan = (q: Query, shared: ShapeSlot | undefined = slot) =>
			new ReadPlan(q, tables.get(Sessions)!, {}, "rows", store.reads, shared);
		const club = plan(ofApp("club"));
		const family = plan(ofApp("family"));
		expect(family.uses).toBe(club.uses);
		expect(family.select({ limit: 5 }).sql).toBe(club.select({ limit: 5 }).sql);
		expect([club.select({ limit: 5 }).params, family.select({ limit: 5 }).params]).toEqual([
			["club", 5],
			["family", 5],
		]);
		// Equalities stay the read's own.
		expect([[...club.equalities], [...family.equalities]]).toEqual([[["app", ["club"]]], [["app", ["family"]]]]);
		// A prefix with an upper bound is a range, one without (only U+10FFFF) a lower bound alone: other texts.
		const bounded = plan(query(Sessions).where((s) => prefix(s.id, "s")));
		const unbounded = plan(query(Sessions).where((s) => prefix(s.id, "\u{10FFFF}")));
		expect(unbounded.select({ limit: 1 }).sql).not.toBe(bounded.select({ limit: 1 }).sql);
		expect(unbounded.uses).not.toBe(bounded.uses);
		// One slot holds the last shape: the club's is made again, other slots and none share nothing.
		expect(plan(ofApp("club")).uses).not.toBe(club.uses);
		expect(plan(ofApp("club"), { last: undefined }).uses).not.toBe(club.uses);
		const alone = () => new ReadPlan(ofApp("club"), tables.get(Sessions)!, {}, "rows", store.reads);
		expect(alone().uses).not.toBe(alone().uses);
	});

	it("normalizes a condition's equalities once per plan, not per registration of a read (hot-path review)", async () => {
		// Astra, 0c796cefb: a list's pages register again as they split and merge; an `inArray` of 10,000 strings
		// (past the bucket limit) was normalized again at each registration.
		store = await memoryStore();
		const Docs = defineTable("docs", { version: 1, columns: { id: str() }, key: ["id"] });
		const ids = Array.from({ length: 10_000 }, (_, at) => String(at));
		const handle = await tableIn(store, Docs);
		const spec = {
			query: query(Docs).where((row) => inArray(row.id, ids)),
			table: handle.sql.table,
			projection: {},
			owner: handle,
		};
		const open = new OpenQuery(
			{ store, batch: new Batch(() => {}, undefined) },
			spec,
			"rows",
			{ rebound: () => {} },
			context,
		);
		const toWellFormed = String.prototype.toWellFormed;
		let normalized = 0;
		const spy = vi.spyOn(String.prototype, "toWellFormed").mockImplementation(function (this: string) {
			normalized++;
			return toWellFormed.call(this);
		});
		try {
			for (let page = 0; page < 20; page++) {
				open.read(
					{ kind: "rows", range: { after: [String(page)], through: [String(page + 1)], limit: 1 } },
					{
						adopt: () => {},
					},
				);
			}
		} finally {
			spy.mockRestore();
			open.close();
		}
		expect(normalized).toBe(0);
	});

	it("leaves the equalities per read: two reads of one shape are filed under their own buckets", async () => {
		const tables = await seeded();
		const batch = new Batch(() => {}, undefined);
		const slot: ShapeSlot = { last: undefined };
		const club = await opened(ofApp("club"), slot, tables, batch);
		const family = await opened(ofApp("family"), slot, tables, batch);
		expect(family.plan().uses).toBe(club.plan().uses);
		const sessions = await tableIn(store, Sessions);
		// A new family session: the family read alone is a candidate; its probe finds the row and it runs.
		const put = { id: "s9", app: "family", private: false, lastTouch: 90, title: "t9" };
		expect(await costOf(sessions, batch, (changes) => changes.put(put))).toEqual([1, 1, 0]);
		expect(club.runs).toHaveLength(1);
		expect(family.runs.at(-1)).toMatchObject({ kind: "rows", result: { rows: [{ id: "s2" }, { id: "s9" }] } });
	});

	it("follows a rebound exists table into its uses, and a refused binding neither installs nor revives a shape", async () => {
		const tables = await seeded();
		const batch = new Batch(() => {}, undefined);
		// The same set with a key the match is no part of: a written row may pair with other sessions before and after.
		const ByTeam = defineColumns("club.team-sessions", {
			columns: TeamSessions.columns,
			key: ["team"],
			indexes: { ofSession: ["session"] },
		});
		const byTeamTable = defineTable("teams-by-team", {
			version: 1,
			columns: ByTeam.columns,
			key: ["team"],
			indexes: { of_session: ["session"] },
			exposes: ByTeam,
		});
		const Retyped = defineColumns("club.team-sessions", { columns: { team: str(), session: int() }, key: ["team"] });
		const retypedTable = defineTable("teams-retyped", {
			version: 1,
			columns: Retyped.columns,
			key: ["team"],
			exposes: Retyped,
		});
		const teams = await tableIn(store, Teams);
		const byTeam = await tableIn(store, byTeamTable as TableDefinition);
		const retyped = await tableIn(store, retypedTable as TableDefinition);
		const bind = (handle: TableHandle) =>
			store.reads.bind(TeamSessions.name, { table: handle.sql.table, definition: handle.definition }, tables);
		const slot: ShapeSlot = { last: undefined };
		const club = await opened(inTeams("club"), slot, tables, batch);
		const existsUse = () => club.plan().uses.find(({ role }) => role === "exists")!;
		expect(existsUse().stable).toBe(true);
		// A team row of a family session: the probe finds no club session for it.
		expect(await costOf(teams, batch, (changes) => changes.put({ team: "u20", session: "s2" }))).toEqual([0, 1, 1]);

		bind(byTeam);
		await club.read.load(context);
		expect(existsUse().stable).toBe(false);
		const unstable = club.plan().uses;
		const family = await opened(inTeams("family"), slot, tables, batch);
		expect(family.plan().uses).toBe(unstable);
		// Not stable: the read runs, no probe can rule the write out.
		expect(await costOf(byTeam, batch, (changes) => changes.put({ team: "u20", session: "s2" }))).toEqual([2, 0, 0]);

		bind(retyped);
		await club.read.load(context);
		expect(club.runs.at(-1)).toMatchObject({ kind: "failed" });
		expect(((club.runs.at(-1) as Extract<ReadRun, { kind: "failed" }>).error as Error).message).toBe(
			'column "session" of column set "club.team-sessions" is not what this read was written for',
		);
		expect(slot.last?.deref()?.uses).toBe(unstable);
		// Neither read is registered: a write to the refused table runs, probes and skips nothing.
		expect(await costOf(retyped, batch, (changes) => changes.put({ team: "u20", session: 2 }))).toEqual([0, 0, 0]);

		bind(teams);
		await club.read.load(context);
		await family.read.load(context);
		expect(existsUse().stable).toBe(true);
		expect(club.plan().uses).not.toBe(unstable);
		expect(family.plan().uses).toBe(club.plan().uses);
	});

	it("is collected with its last read; the first read's query and condition go before it", async () => {
		const tables = await seeded();
		const batch = new Batch(() => {}, undefined);
		const slot: ShapeSlot = { last: undefined };
		const condition = (app: string) => compile(SessionColumns, eq(SessionColumns.refs.app, app));
		const first = await (async () => {
			const node = condition("club");
			const q = query(Sessions).whereNode(SessionColumns, node);
			const { open } = await opened(q, slot, tables, batch);
			return { open, node: new WeakRef(node as object), query: new WeakRef(q) };
		})();
		const second = await opened(query(Sessions).whereNode(SessionColumns, condition("family")), slot, tables, batch);
		expect(slot.last?.deref()?.uses).toBe(second.plan().uses);
		first.open.close();
		const { node, query: q } = first;
		(first as { open?: OpenQuery }).open = undefined;
		await expectCollected(node, q);
		expect(slot.last?.deref()?.uses).toBe(second.plan().uses);
		second.open.close();
		const shape = slot.last!;
		(second as { open?: OpenQuery }).open = undefined;
		(second as { plan?: unknown }).plan = undefined;
		(second as { read?: unknown }).read = undefined;
		await expectCollected(shape);
	});
});

describe("a plan's statement texts (hot-path review)", () => {
	// Round 1 (Opus S1): lists of one value and of two have one condition text; only `lead` tells their shapes apart.
	it("gives plans of one named query whose lists differ in length their own shapes: a one-value list reads plainly", async () => {
		const tables = await seeded();
		const slot: ShapeSlot = { last: undefined };
		const two = new ReadPlan(
			query(Teams).where((t) => inArray(t.team, ["u12", "u14"])),
			tables.get(Teams)!,
			{},
			"rows",
			store.reads,
			slot,
		);
		expect(two.select({ after: ["u12", "s0"], limit: 10 }).sql).toMatch(/^WITH /);
		const one = new ReadPlan(
			query(Teams).where((t) => inArray(t.team, ["u12"])),
			tables.get(Teams)!,
			{},
			"rows",
			store.reads,
			slot,
		);
		const foreign = one.select({ after: ["u10", "x"], limit: 10 });
		expect(foreign.sql).not.toMatch(/^WITH /);
		const rows = await store.read(
			(executor) => executor.all<StoredRead>(foreign.sql, ...(foreign.params as never[])),
			context,
		);
		expect(rows.map((row) => row.session)).toEqual(["gone", "s0", "s1"]);
	});

	// Round 2 (Opus M1): a CTE per distinct array made two conditions of one text differ in their arms; now one CTE per
	// list term in render order, whatever arrays the terms hold.
	it("shares a shape between plans whose list terms share one array or hold equal ones, reading each right", async () => {
		const PairColumns = defineColumns("pairs.columns", {
			columns: { a: str(), b: str(), k: str() },
			key: ["a", "b", "k"],
		});
		const Pairs = defineTable("pairs", {
			version: 1,
			columns: { ...PairColumns.columns },
			key: ["a", "b", "k"],
			exposes: PairColumns,
		});
		const rows = ["p", "q"].flatMap((a) => ["p", "q"].flatMap((b) => ["1", "2"].map((k) => ({ a, b, k }))));
		const { plan } = await counting(Pairs, rows);
		const shared = ["p", "q"];
		const sharing = { and: [{ inArray: ["a", shared] }, { inArray: ["b", shared] }] };
		const equal = { and: [{ inArray: ["a", ["p", "q"]] }, { inArray: ["b", ["p", "q"]] }] };
		const after = { after: ["p", "p", "1"], limit: 100 };
		const expected = ["pp2", "pq1", "pq2", "qp1", "qp2", "qq1", "qq2"];
		for (const order of [
			[sharing, equal],
			[equal, sharing],
		]) {
			const slot: ShapeSlot = { last: undefined };
			const texts: string[] = [];
			for (const node of order) {
				const read = plan(query(Pairs).whereNode(PairColumns, node), "rows", slot);
				const statement = read.select(after);
				texts.push(statement.sql);
				expect((await readOf(statement)).map((row) => row.replaceAll("/", ""))).toEqual(expected);
			}
			expect(texts[0]).toBe(texts[1]);
		}
	});

	// Round 2 (Astra M2): with a CTE per distinct array, a later plan of the same text bound its lists under another
	// plan's names and read a row outside its filter.
	it("reads a list term from its own CTE when another plan of the shape repeated an array elsewhere", async () => {
		const Columns = defineColumns("probe.cols", {
			columns: { ws: int(), tag: int(), audience: int(), id: int() },
			key: ["ws", "id"],
		});
		const Docs = defineTable("docs", {
			version: 1,
			columns: { ...Columns.columns },
			key: ["ws", "id"],
			exposes: Columns,
		});
		const { plan } = await counting(Docs, [
			{ ws: 1, tag: 9, audience: 9, id: 1 },
			{ ws: 1, tag: 9, audience: 1, id: 2 },
		]);
		const [a, b] = [[1, 2], [9]];
		const q = (last: number[]) =>
			query(Docs).whereNode(Columns, {
				and: [{ inArray: ["ws", a] }, { inArray: ["tag", b] }, { inArray: ["audience", last] }],
			});
		const slot: ShapeSlot = { last: undefined };
		const after = { after: [1, 0], limit: 10 };
		const ids = async (read: ReadPlan) => (await readOf(read.select(after))).map((row) => row.split("/")[3]);
		expect(await ids(plan(q(a), "rows", slot))).toEqual(["2"]);
		expect(await ids(plan(q(b), "rows", slot))).toEqual(["1"]);
		expect(await ids(plan(q(b)))).toEqual(["1"]);
	});

	// Round 2 (mutation): the lead's list is the arms' `l0` wherever the condition renders it.
	it("binds the lead's list as the arms' first whatever its place among the condition's lists", async () => {
		const rows = ["a", "b", "c"].flatMap((workspace) => ["x", "y", "z"].map((thing) => ({ workspace, thing })));
		const { plan } = await counting(Links, rows);
		const read = plan(
			query(Links).where((l) =>
				and(
					inArray(l.thing, ["x", "z"]),
					or(eq(l.thing, "q"), inArray(l.thing, ["y", "z"])),
					inArray(l.workspace, ["a", "c"]),
				),
			),
		);
		const statement = read.select({ after: ["a", "x"], limit: 10 });
		expect(statement.sql).toMatch(/^WITH l0/);
		expect(await readOf(statement)).toEqual(["a/z", "c/z"]);
	});

	// Round 3: the lead's term object may stand twice, the first time inside an `or`; each term reads its own values.
	it("reads a list term object that stands twice, inside an or before the lead and as the lead", async () => {
		const PairColumns = defineColumns("pairs.columns", {
			columns: { a: str(), b: str(), k: str() },
			key: ["a", "b", "k"],
		});
		const Pairs = defineTable("pairs", {
			version: 1,
			columns: { ...PairColumns.columns },
			key: ["a", "b", "k"],
			exposes: PairColumns,
		});
		const rows = ["p", "q", "r"].flatMap((a) => ["p", "q"].flatMap((b) => ["1", "2"].map((k) => ({ a, b, k }))));
		const { plan } = await counting(Pairs, rows);
		const lead = { inArray: ["a", ["p", "r"]] };
		const node = { and: [{ or: [lead, { eq: ["b", "q"] }] }, { inArray: ["k", ["2"]] }, lead] };
		const read = plan(query(Pairs).whereNode(PairColumns, node));
		const statement = read.select({ after: ["p", "p", "2"], limit: 10 });
		expect(statement.sql).toMatch(/^WITH l0/);
		expect(await readOf(statement)).toEqual(["p/q/2", "r/p/2", "r/q/2"]);
	});

	// Round 3 (Astra): finding the lead's list walked the condition again per earlier filter (n × (n - 1) / 2 node
	// reads for n chained filters before it); the render notes it now, one walk whatever the lead's place.
	it("finds the lead's list in one walk of the condition, however many filters come before it", async () => {
		const Docs = defineTable("docs", { version: 1, columns: { ws: int(), k: int(), tag: int() }, key: ["ws", "k"] });
		const { plan } = await counting(Docs, [{ ws: 1, k: 1, tag: 1 }]);
		const reads: Record<string, number> = {};
		for (const place of ["first", "last"] as const) {
			let q = query(Docs);
			const leads = (each: typeof q) => each.where((d) => inArray(d.ws, [1, 2]));
			if (place === "first") q = leads(q);
			for (let at = 0; at < 128; at++) q = q.where((d) => ne(d.tag, at + 10));
			if (place === "last") q = leads(q);
			let read = 0;
			const watch = (node: WhereNode): void => {
				if (!("and" in node)) return;
				const children = node.and;
				for (const child of children) watch(child);
				Object.defineProperty(node, "and", {
					get: () => {
						read++;
						return children;
					},
				});
			};
			watch(q.condition!);
			const docs = plan(q);
			reads[place] = read;
			expect([place, await readOf(docs.select({ after: [1, 0], limit: 20 }))]).toEqual([place, ["1/1/1"]]);
		}
		// About eight reads of each conjunction's terms per plan, the same with the lead first or last.
		expect(reads.last).toBe(reads.first);
		expect(reads.first).toBeLessThanOrEqual(8 * 129);
	});

	// Round 2 (Astra M1): a count's shape has no bounds layout; a rows plan of the same query took it and could not
	// write its cursor.
	it("keeps a count's shape apart from a rows plan's: a list window after a count continues from its cursor", async () => {
		const Ids = defineTable("ids", { version: 1, columns: { id: int() }, key: ["id"] });
		const { plan } = await counting(Ids, [{ id: 1 }, { id: 2 }]);
		const q = query(Ids).where((i) => gt(i.id, 0));
		const slot: ShapeSlot = { last: undefined };
		const count = plan(q, "count", slot).count();
		expect(await readOf(count)).toEqual(["2"]);
		const rows = plan(q, "rows", slot);
		expect(await readOf(rows.select({ limit: 1 }))).toEqual(["1"]);
		expect(await readOf(rows.select({ after: [1], limit: 1 }))).toEqual(["2"]);
	});

	it("finds a probe's text with as few comparisons among thousands of shapes as among a few", () => {
		// astra2, ccd99ec5c: every probe scanned every text rendered so far (4,960 three-column probe shapes: 15 times
		// slower). Past a few the texts are found in a map. Counted, not timed (a ratio of timings failed under the
		// gates' load, ERNDL-1412): each text a probe is compared with reads its columns' length once, and so does the
		// map's key.
		const names = Array.from({ length: 32 }, (_, at) => `v${at}`);
		const Readings = defineTable("readings", {
			version: 1,
			columns: Object.fromEntries(names.map((name) => [name, int()])),
			key: ["v0"],
		});
		const triples = names.flatMap((a, i) =>
			names.slice(i + 1).flatMap((b, j) => names.slice(i + j + 2).map((c) => [a, b, c])),
		);
		const compared = (shapes: readonly string[][]): number => {
			const plan = new ReadPlan(query(Readings), "readings", {}, "rows", new Map());
			for (const columns of shapes) plan.probe({ limit: 1 }, columns, [1, 1, 1]);
			let reads = 0;
			const last = new Proxy(shapes.at(-1)!, {
				get: (target, key, receiver) => {
					if (key === "length") reads++;
					return Reflect.get(target, key, receiver);
				},
			});
			plan.probe({ limit: 1 }, last, [1, 1, 1]);
			return reads;
		};
		expect(triples).toHaveLength(4_960);
		// The last of four: the first text, then the others scanned.
		expect(compared(triples.slice(0, 4))).toBe(4);
		// Among thousands: the first text, the eight scanned, then the map's key.
		expect(compared(triples)).toBe(10);
	});
});

const Links = defineTable("links", {
	version: 1,
	columns: { workspace: str(), thing: str() },
	key: ["workspace", "thing"],
});
const Lines = defineTable("lines", {
	version: 1,
	columns: { workspace: str(), archivedAt: int(), pathText: str() },
	key: ["workspace"],
	indexes: { archived_under: ["archivedAt", "pathText"] },
});

/** `prefix` and the index `i`, padded to sort as numbers do. */
const keyOf = (prefix: string, i: number): string => `${prefix}${String(i).padStart(5, "0")}`;

/** A visit-counting store with `rows` of `definition` (one commit); the table's plan of `q` and the visit counter. */
async function counting(definition: TableDefinition, rows: readonly { readonly [column: string]: unknown }[]) {
	const counted = await visitCountingStore();
	store = counted.store;
	const handle = await tableIn(store, definition);
	const staged: StagedWrite[] = [];
	const changes = new TableChanges(handle, staged);
	for (const row of rows) changes.put(row as never);
	await store.commit(staged, FENCE, context);
	return {
		plan: (q: Query, shape: "rows" | "count" = "rows", slot?: ShapeSlot) =>
			new ReadPlan(q, handle.sql.table, {}, shape, store.reads, slot),
		visits: counted.visits,
	};
}

/** Links: `big` with 3,000 rows, `w00000`… with 3 rows each (`keys` of them), `u00000`… with one each. */
function links(keys: number): { workspace: string; thing: string }[] {
	const rows = Array.from({ length: 3_000 }, (_, i) => ({ workspace: "big", thing: keyOf("t", i) }));
	for (let i = 0; i < keys; i++) for (const thing of ["a", "b", "c"]) rows.push({ workspace: keyOf("w", i), thing });
	for (let i = 0; i < 1_000; i++) rows.push({ workspace: keyOf("u", i), thing: "a" });
	return rows;
}

/** Every row of `plan` read in pages of `limit` (`readPage`, as `rows()` reads), the pages, and the rows visited. */
async function paged(plan: ReadPlan, limit: number, visits: () => number) {
	const before = visits();
	const rows: string[] = [];
	let pages = 0;
	let after: string | undefined;
	do {
		const page = await readPage(store, plan, limit, after, context);
		pages++;
		for (const row of page.stored) rows.push(Object.values(row).join("/"));
		after = page.next;
	} while (after !== undefined);
	return { rows, pages, visited: visits() - before };
}

/** The rows a statement reads, each as its values joined. */
async function readOf(statement: { readonly sql: string; readonly params: readonly unknown[] }): Promise<string[]> {
	const rows = await store.read(
		(executor) => executor.all<StoredRead>(statement.sql, ...(statement.params as never[])),
		context,
	);
	return rows.map((row) => Object.values(row).join("/"));
}

describe("bounds SQLite seeks to (ERNDL-1406)", () => {
	// Before: `(workspace, thing) > (?, ?)` beside `workspace = ?` made SQLite look the key up and test the cursor row
	// by row: one key's 3,000 rows in pages of 100 visited 46,529 rows.
	it("leaves a column the condition fixes out of the bound: a page within one key seeks to its cursor", async () => {
		const { plan, visits } = await counting(Links, links(0));
		const ascending = plan(query(Links).where((l) => eq(l.workspace, "big")));
		const read = await paged(ascending, 100, visits);
		expect([read.rows.length, read.pages, read.rows[0], read.rows.at(-1)]).toEqual([
			3_000,
			30,
			"big/t00000",
			"big/t02999",
		]);
		expect(read.visited).toBeLessThanOrEqual(3_000 + read.pages);
		const descending = plan(
			query(Links)
				.where((l) => eq(l.workspace, "big"))
				.orderBy((l) => l.thing, "desc"),
		);
		const down = await paged(descending, 100, visits);
		expect([down.rows.length, down.rows[0]]).toEqual([3_000, "big/t02999"]);
		expect(down.visited).toBeLessThanOrEqual(3_000 + down.pages);
		const next = ascending.select({ after: ["big", "t00099"], limit: 100 });
		expect(next.params).toEqual(["t00099", "big", 100]);
		expect(await explained(next)).toMatch(/^SEARCH t USING PRIMARY KEY \(workspace=\? AND thing>\?\)/);
	});

	// Before: a window's run through its end over one key read the key's every row (3,000 visits for 50 rows).
	it("ends a window's run within one key at its end", async () => {
		const { plan, visits } = await counting(Links, links(0));
		const window = plan(query(Links).where((l) => eq(l.workspace, "big")));
		const before = visits();
		const run = window.select({ through: ["big", "t00049"], limit: -1 });
		expect(await readOf(run)).toHaveLength(50);
		expect(visits() - before).toBeLessThanOrEqual(51);
		expect(await explained(run)).toMatch(/^SEARCH t USING PRIMARY KEY \(workspace=\? AND thing<\?\)/);
	});

	// Before: SQLite took the prefix as its index range and tested the cursor row by row (3,000 rows: 49,500 visits).
	it("writes the bound before the condition: the cursor wins over the condition's own range on its column", async () => {
		const rows = Array.from({ length: 3_000 }, (_, i) => ({
			workspace: keyOf("s", i),
			archivedAt: 7,
			pathText: `p/${keyOf("s", i)}/`,
		}));
		for (let i = 0; i < 1_000; i++)
			rows.push({ workspace: keyOf("l", i), archivedAt: 0, pathText: `p/${keyOf("l", i)}/` });
		const { plan, visits } = await counting(Lines, rows);
		const restored = plan(
			query(Lines)
				.where((l) => and(eq(l.archivedAt, 7), prefix(l.pathText, "p/")))
				.orderBy((l) => l.pathText),
		);
		const read = await paged(restored, 100, visits);
		expect(read.rows).toHaveLength(3_000);
		// SQLite seeks a row value by its first column and tests the rest: the cursor's own row is reached again.
		expect(read.visited).toBeLessThanOrEqual(3_000 + 2 * read.pages);
		const next = restored.select({ after: ["p/s00099/", "s00099"], limit: 100 });
		expect(await explained(next)).toMatch(
			/^SEARCH t USING COVERING INDEX \S*:archived_under \(archivedAt=\? AND \(pathText,workspace\)>\(\?,\?\) AND pathText<\?\)/,
		);
	});

	// Before: SQLite looked every listed key up from the first and tested the cursor row by row (1,000 keys × 3 rows
	// beside one key of 3,000 rows: 738,000 visits for 12,000 rows in pages of 100, in the probe on main).
	it("reads a list's page in arms: the cursor's key past it, the listed keys after it", async () => {
		const { plan, visits } = await counting(Links, links(1_000));
		const listed = [...Array.from({ length: 1_000 }, (_, i) => keyOf("w", i)), "big"];
		for (const direction of ["asc", "desc"] as const) {
			const q = query(Links)
				.where((l) => inArray(l.workspace, listed))
				.orderBy((l) => l.workspace, direction);
			const read = await paged(plan(q), 100, visits);
			expect(read.rows).toHaveLength(6_000);
			expect(read.rows[direction === "asc" ? 0 : 5_999]).toBe("big/t00000");
			expect(read.visited).toBeLessThanOrEqual(6_000 + 2 * read.pages);
		}
		const next = plan(query(Links).where((l) => inArray(l.workspace, listed))).select({
			after: ["big", "t00099"],
			limit: 100,
		});
		expect(next.sql).toMatch(/UNION ALL/);
		expect(await explained(next)).toMatch(/SEARCH t USING PRIMARY KEY \(workspace=\? AND thing>\?\)/);
	});

	it("reads what the bound's row value says, for every range: kept, dropped, armed, or from another where", async () => {
		const rows = ["a", "b", "c", "d"].flatMap((workspace, at) =>
			Array.from({ length: at + 1 }, (_, i) => ({ workspace, thing: `x${i}` })),
		);
		const { plan } = await counting(Links, rows);
		const compare = (a: readonly string[], b: readonly string[]): number => {
			for (let at = 0; at < Math.min(a.length, b.length); at++) if (a[at] !== b[at]) return a[at]! < b[at]! ? -1 : 1;
			return 0;
		};
		const positions = [
			["a"],
			["b"],
			["c"],
			["e"],
			["a", "x0"],
			["b", "x0"],
			["b", "x1"],
			["c", "x1"],
			["c", "x9"],
			["d", "x2"],
			["", ""],
		];
		const queries = [
			query(Links).where((l) => eq(l.workspace, "b")),
			query(Links).where((l) => eq(l.workspace, "c")),
			query(Links).where((l) => inArray(l.workspace, ["a", "b", "d"])),
			query(Links).where((l) => and(inArray(l.workspace, ["b", "d"]), eq(l.thing, "x1"))),
			query(Links).where((l) => inArray(l.workspace, ["b"])),
		];
		for (const base of queries) {
			for (const direction of ["asc", "desc"] as const) {
				const read = plan(base.orderBy((l) => l.workspace, direction));
				const sign = direction === "asc" ? 1 : -1;
				const all = (await readOf(read.select({ limit: -1 }))).map((row) => row.split("/"));
				for (const after of [undefined, ...positions]) {
					for (const through of [undefined, ...positions]) {
						if (after === undefined && through === undefined) continue;
						const expected = all
							.filter((row) => after === undefined || sign * compare(row, after) > 0)
							.filter((row) => through === undefined || sign * compare(row, through) <= 0)
							.map((row) => row.join("/"));
						const range = {
							...(after === undefined ? {} : { after }),
							...(through === undefined ? {} : { through }),
						};
						expect([after, through, await readOf(read.select({ ...range, limit: -1 }))]).toEqual([
							after,
							through,
							expected,
						]);
					}
				}
			}
		}
	});

	// Round 1 (Astra): with every one of 32 positions kept the mask read as "no bound", and the first page repeated.
	it("pages an order of any width: from 30 columns on the bound is written whole", async () => {
		const names = Array.from({ length: 32 }, (_, at) => `c${at}`);
		const Wide = defineTable("wide", {
			version: 1,
			columns: Object.fromEntries(names.map((name) => [name, int()])),
			key: ["c31"],
		});
		let q = query(Wide);
		for (const name of names.slice(0, -1)) q = q.orderBy((w) => w[name as keyof typeof w] as never);
		const tie = (key: number) => Object.fromEntries(names.map((name, at) => [name, at === 31 ? key : 0]));
		const { plan } = await counting(Wide, [tie(1), tie(2), tie(3)]);
		const wide = plan(q);
		const keys: unknown[] = [];
		let after: string | undefined;
		for (let page = 0; page < 3; page++) {
			const read = await readPage(store, wide, 1, after, context);
			keys.push(...read.stored.map((row) => row.c31));
			after = read.next;
		}
		expect([keys, after]).toEqual([[1, 2, 3], undefined]);
		const second = Object.values(tie(2)) as number[];
		expect((await readOf(wide.select({ through: second, limit: -1 }))).map((row) => row.split("/")[31])).toEqual([
			"1",
			"2",
		]);
		expect(await readOf(wide.select({ after: second, through: second, limit: -1 }))).toEqual([]);
	});

	// Round 1 (Astra): the membership test normalized a lone surrogate the list's JSON kept, so an arm read a key the
	// condition never matched.
	it("compares a list as the store keeps text: a lone surrogate is U+FFFD in the list, its arms and its result", async () => {
		const Keys = defineColumns("probe.keys", { columns: { ws: str(), k: int() }, key: ["ws", "k"] });
		const Raw = defineTable("raw", { version: 1, columns: { ...Keys.columns }, key: ["ws", "k"], exposes: Keys });
		const rows = ["ok", "\ufffd", "zz"].flatMap((ws) => [0, 1].map((k) => ({ ws, k })));
		const { plan } = await counting(Raw, rows);
		const raw = plan(query(Raw).whereNode(Keys, { inArray: ["ws", ["ok", "\udfff"]] }));
		const all = await readOf(raw.select({ limit: -1 }));
		expect(all).toEqual(["ok/0", "ok/1", "\ufffd/0", "\ufffd/1"]);
		for (const after of [["ok"], ["ok", 0], ["\ufffd"], ["\ufffd", 0], ["\udfff", 0], ["zz", 0]]) {
			const expected = all.filter((row) => {
				const [ws, k] = row.split("/") as [string, string];
				const [aw, ak] = after as [string, number?];
				const at = aw.toWellFormed();
				return ws > at || (ws === at && ak !== undefined && Number(k) > ak);
			});
			expect([after, await readOf(raw.select({ after, limit: -1 }))]).toEqual([after, expected]);
		}
	});

	// Round 1 (Astra): a list-led plan encoded its list twice, a count plan too, though a count reads no arms.
	it("encodes a list once per plan, a count's too", async () => {
		const { plan } = await counting(Links, []);
		const many = Array.from({ length: 10_000 }, (_, at) => keyOf("w", at));
		const q = query(Links).where((l) => inArray(l.workspace, many));
		const table = plan(q).table;
		for (const shape of ["rows", "count"] as const) {
			const encode = vi.spyOn(JSON, "stringify");
			try {
				new ReadPlan(q, table, {}, shape, store.reads);
				expect([
					shape,
					encode.mock.calls.filter(
						([value]) => value === many || (Array.isArray(value) && value.length === 10_000),
					).length,
				]).toEqual([shape, 1]);
			} finally {
				encode.mockRestore();
			}
		}
		const listed = plan(q).select({ after: ["w00001", "a"], limit: 10 });
		expect(listed.sql).toMatch(/^WITH l0\(value\) AS MATERIALIZED/);
		expect(listed.params.filter((param) => typeof param === "string" && param.startsWith("["))).toHaveLength(1);
	});

	// Round 1 (Astra's cost probe): a column fixed to one value before the listed lead, both left out where they may
	// be.
	it("seeks within a fixed key that precedes the listed lead", async () => {
		const Data = defineTable("data", {
			version: 1,
			columns: { team: str(), ws: str(), k: int() },
			key: ["team", "ws", "k"],
		});
		const rows = Array.from({ length: 3_000 }, (_, k) => ({ team: "t", ws: k < 2_000 ? "big" : "small", k }));
		const { plan, visits } = await counting(Data, rows);
		for (const q of [
			query(Data).where((d) => and(eq(d.team, "t"), inArray(d.ws, ["big", "small"]))),
			query(Data).where((d) => eq(d.team, "t")),
		]) {
			const read = await paged(plan(q), 100, visits);
			expect(read.rows).toHaveLength(3_000);
			expect(read.visited).toBeLessThanOrEqual(3_000 + 2 * read.pages);
		}
	});

	// Round 1 (Astra): the price of the bounds first. A cursor from another `where`, before the condition's own range,
	// is SQLite's range: the rows between are tested once (here 4,900), then the condition's range is read.
	it("reads a cursor from another where before the condition's range right, testing the rows between once", async () => {
		const Tagged = defineTable("tagged", {
			version: 1,
			columns: { id: int(), ws: str(), tag: int() },
			key: ["id"],
			indexes: { i: ["tag", "ws"] },
		});
		const rows = Array.from({ length: 5_000 }, (_, id) => ({
			id,
			ws: `${id < 4_900 ? "a/" : "z/"}${String(id).padStart(4, "0")}`,
			tag: 42,
		}));
		const { plan, visits } = await counting(Tagged, rows);
		const tagged = plan(
			query(Tagged)
				.where((t) => and(eq(t.tag, 42), prefix(t.ws, "z/")))
				.orderBy((t) => t.ws),
		);
		const before = visits();
		const read = await readOf(tagged.select({ after: ["a/0000", 0], limit: 51 }));
		expect([read.length, read[0]]).toEqual([51, "4900/z/4900/42"]);
		expect(visits() - before).toBeLessThanOrEqual(4_900 + 51);
	});

	// Round 1 (Opus S2, Astra's `common`): a partner column in the order, under arms and plain; every range, and the
	// probe and the keyed lookup within it.
	it("reads a joined read's ranges right, a partner column in the order, and probes and pairs within them", async () => {
		const tables = await seeded();
		const name = (row: StoredRead) => [row.team, row["sessions.columns:lastTouch"], row.session] as const;
		const rowsOf = async (statement: { readonly sql: string; readonly params: readonly unknown[] }) =>
			await store.read(
				(executor) => executor.all<StoredRead>(statement.sql, ...(statement.params as never[])),
				context,
			);
		const compare = (a: readonly unknown[], b: readonly unknown[]): number => {
			for (let at = 0; at < Math.min(a.length, b.length); at++) {
				if (a[at] !== b[at]) return (a[at] as never) < (b[at] as never) ? -1 : 1;
			}
			return 0;
		};
		let armed = 0;
		for (const direction of ["asc", "desc"] as const) {
			const q = query(Teams)
				.where((t) => inArray(t.team, ["u12", "u14", "u99"]))
				.join(SessionColumns, (t) => ({ id: t.session }))
				.orderBy((t) => t.team, direction)
				.orderBy((_t, s) => s.lastTouch, direction);
			const read = new ReadPlan(q, tables.get(Teams)!, {}, "rows", store.reads);
			const all = (await rowsOf(read.select({ limit: -1 }))).map(name);
			const sign = direction === "asc" ? 1 : -1;
			const positions: (readonly unknown[])[] = [["u10"], ["u13"], ["u12", 5], ["u14", 10, "s1"], ["u99"]];
			for (const row of all) positions.push(row.slice(0, 1), row.slice(0, 2), row);
			for (const after of [undefined, ...positions]) {
				for (const through of [undefined, ...positions]) {
					if (after === undefined && through === undefined) continue;
					const range = {
						...(after === undefined ? {} : { after: after as never }),
						...(through === undefined ? {} : { through: through as never }),
					};
					const expected = all
						.filter((row) => after === undefined || sign * compare(row, after) > 0)
						.filter((row) => through === undefined || sign * compare(row, through) <= 0);
					const statement = read.select({ ...range, limit: -1 });
					if (statement.sql.startsWith("WITH")) armed++;
					const rows = (await rowsOf(statement)).map(name);
					expect([after, through, rows]).toEqual([after, through, expected]);
					for (const [team, session] of [
						["u12", "s0"],
						["u12", "s1"],
						["u14", "s1"],
					] as const) {
						const hit = expected.filter((row) => row[0] === team && row[2] === session);
						const probed = read.probe({ ...range, limit: 1 }, ["team", "session"], [team, session]);
						const paired = read.paired(range, ["team", "session"], [team, session]);
						const found = await rowsOf(probed);
						const pairs = await rowsOf(paired);
						expect([after, through, team, session, found.length, pairs.map(name)]).toEqual([
							after,
							through,
							team,
							session,
							hit.length,
							hit,
						]);
					}
				}
			}
		}
		expect(armed).toBeGreaterThan(0);
	});
});
