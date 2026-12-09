// Named queries (slice 14 §3.1, §5, test list 2, 7, 11, 18): what `self.queries` returns implements a `queries`
// member; a joined query's mapping gets the row and its partner, projected; `page` reads without a live read; the
// member check and staging; and a column set's binding across its publisher's reloads: unchanged code, a migration,
// a used column dropped, the set no longer exposed and exposed again, two tables exposing one name. And a reference's
// named queries, made on first use (slice 15 §5); a facade re-exposing them (decision "A facade re-exposes a
// reference's named queries"): its member check, reads, moves across restarts, and memory.

import type { TelemetryContext } from "@earendil-works/pi-telemetry";
import { describe, expect, it } from "vitest";
import { BACKGROUND_CONTEXT as context } from "../../src/context/index.ts";
import {
	arr,
	bool,
	hostKind,
	int,
	listOf,
	local,
	method,
	type NamedQuery,
	obj,
	oneOf,
	opt,
	queries,
	str,
} from "../../src/contracts/index.ts";
import { currentVersion } from "../../src/contracts/internal.ts";
import { ChordError } from "../../src/data/index.ts";
import {
	createHost,
	defineFacet,
	type FacetHost,
	type Host,
	type HostError,
	type Self,
	type StoreSelf,
} from "../../src/host/index.ts";
import type { ReferenceQuery } from "../../src/host/named-query.ts";
import { defineColumns } from "../../src/store/column-set.ts";
import { eq, exists, inArray } from "../../src/store/expression.ts";
import { host as hostColumn } from "../../src/store/host-column.ts";
import { query } from "../../src/store/query.ts";
import type { ChordStore } from "../../src/store/store.ts";
import { defineTable } from "../../src/store/table.ts";
import { evolveTable } from "../../src/store/table-evolve.ts";
import { COUNTS_COMPILES } from "../sqlite/helpers.ts";
import {
	changesOf,
	compileCountingStore,
	delivered,
	expectCollected,
	failures,
	flushed,
	following,
	memoryStore,
	metered,
} from "../support.ts";

const Session = hostKind("session", { id: str() });
const SessionColumns = defineColumns("sessions.columns", {
	columns: { id: hostColumn(Session), app: str(), title: str(), lastTouch: int() },
	key: ["id"],
});
const Rows = defineTable("rows", {
	version: 1,
	columns: { ...SessionColumns.columns, cwd: str({ default: "/" }) },
	key: ["id"],
	exposes: SessionColumns,
});
const Sessions = local("app.sessions", {
	version: 1,
	params: {},
	members: {
		put: method(obj({ id: str(), app: str(), title: str(), lastTouch: int() })),
		touch: method(obj({ id: str(), at: int() })),
	},
});

const TeamRows = defineTable("team-rows", {
	version: 1,
	columns: { team: str(), session: hostColumn(Session) },
	key: ["team", "session"],
});
const TeamItem = obj({ session: str(), title: str(), touched: int() });
const Club = local("app.club", {
	version: 1,
	params: {},
	members: {
		teams: queries(TeamItem, { ofTeam: obj({ team: str() }) }),
		add: method(obj({ team: str(), session: str() })),
	},
});
const TeamPage = local("app.team-page", {
	version: 1,
	params: { team: str() },
	members: { sessions: obj({ rows: arr(TeamItem), more: bool() }) },
});

/**
 * The sessions' store: the publisher of the column set. `table` is the version its code declares; `declare` adds
 * what a test needs of its factory (a native).
 */
function serveSessions(h: FacetHost, table: typeof Rows = Rows, declare: (self: StoreSelf) => void = () => {}): void {
	h.serve(Sessions, (_, self) => {
		declare(self);
		const rows = self.table(table);
		return {
			put: async ({ id, ...rest }, ctx) => {
				await self.tx(async (tx) => tx.put(rows, { id: Session({ id }), ...rest }), ctx);
				return null;
			},
			touch: async ({ id, at }, ctx) => {
				await self.tx(async (tx) => tx.update(rows, { id: Session({ id }) }, { lastTouch: at }), ctx);
				return null;
			},
		};
	});
}

/** What the club's mapping was handed, by call. */
type Probe = { partners: string[][] };

/** The club: its team rows joined with the sessions' column set, and a page per team. */
function serveClub(
	h: FacetHost,
	probe: Probe = { partners: [] },
	set = SessionColumns,
	sessionsOf: (self: StoreSelf, team: string) => unknown = (self, team) =>
		self.liveQuery(self.get(Club, {}).teams.ofTeam, { team }, { first: 10 }),
): void {
	h.serve(Club, (_, self) => {
		const table = self.table(TeamRows);
		return {
			teams: self.queries(
				table,
				{
					map: (row, session) => {
						probe.partners.push(Object.keys(session).sort());
						return {
							session: row.session.params.id,
							title: session.title as string,
							touched: session.lastTouch as number,
						};
					},
					partnerReads: ["title", "lastTouch"],
				},
				{
					ofTeam: ({ team }: { team: string }) =>
						query(TeamRows)
							.where((t) => eq(t.team, team))
							.join(set, (t) => ({ id: t.session }))
							.where((_t, session) => eq(session.app, "club"))
							.orderBy((_t, session) => session.lastTouch, "desc"),
				},
			),
			add: async ({ team, session }, ctx) => {
				await self.tx(async (tx) => tx.put(table, { team, session: Session({ id: session }) }), ctx);
				return null;
			},
		};
	});
	// The page's read is the test's to declare wrongly (staging): plugin code is bundled without type checks.
	h.serve(TeamPage, (({ team }: { team: string }, self: StoreSelf) => ({
		sessions: sessionsOf(self, team),
	})) as never);
}

/** A plugin of a test host. */
type Plugin = { readonly name: string; readonly facet: ReturnType<typeof defineFacet> };

/** The sessions' plugin at a table version: only the publisher's code changes in these reloads. */
const publisher = (table = Rows): Plugin => ({
	name: "@test/sessions",
	facet: defineFacet((h) => serveSessions(h, table)),
});

/** A host with both plugins, three sessions (two of the club) and a team of the first two. */
async function hosted(
	store: ChordStore,
	probe?: Probe,
): Promise<{ readonly host: Host; readonly errors: HostError[]; readonly club: Plugin }> {
	const errors: HostError[] = [];
	const host = createHost({ store, onError: (error) => errors.push(error) });
	const club: Plugin = { name: "@test/club", facet: defineFacet((h) => serveClub(h, probe)) };
	await host.load([publisher(), club], context);
	const sessions = await host.get(Sessions, {}, context);
	const teams = await host.get(Club, {}, context);
	for (const [index, app] of ["club", "club", "family"].entries()) {
		await sessions.put({ id: `s${index}`, app, title: `t${index}`, lastTouch: index }, context);
		await teams.add({ team: "u12", session: `s${index}` }, context);
	}
	return { host, errors, club };
}

describe("a joined named query", () => {
	it("maps each row with its partner's projected columns, in the partner's order", async () => {
		const store = await memoryStore();
		const probe: Probe = { partners: [] };
		const { host } = await hosted(store, probe);
		const page = await host.get(TeamPage, { team: "u12" }, context);
		// The family's session is no club session: its team row is dropped.
		expect(page.sessions.value.rows).toEqual([
			{ session: "s1", title: "t1", touched: 1 },
			{ session: "s0", title: "t0", touched: 0 },
		]);
		expect(probe.partners.at(-1)).toEqual(["lastTouch", "title"]);
		// The sessions' owner commits: the club's read over its table runs in that owner's step.
		await (await host.get(Sessions, {}, context)).touch({ id: "s0", at: 9 }, context);
		expect(page.sessions.value.rows.map((row) => row.session)).toEqual(["s0", "s1"]);
		await host.close(context);
		await store.close(context);
	});

	it("reads a page at a time without a live read", async () => {
		const store = await memoryStore();
		const { host } = await hosted(store);
		const club = await host.get(Club, {}, context);
		const first = await club.teams.ofTeam.page({ team: "u12" }, 1, context);
		expect(first.items).toEqual([{ session: "s1", title: "t1", touched: 1 }]);
		const second = await club.teams.ofTeam.page({ team: "u12" }, 1, context, { after: first.next! });
		expect([second.items.map((item) => item.session), second.next]).toEqual([["s0"], undefined]);
		await expect(club.teams.ofTeam.page({ team: "u12" }, 1, context, { after: "nope" })).rejects.toMatchObject({
			code: "invalid",
			reason: "args",
		});
		await host.close(context);
		await store.close(context);
	});
});

describe("statements compiled per page and per run (D83)", () => {
	// A bound `LIMIT ?` made SQLite compile a page's statement at every call.
	it.skipIf(!COUNTS_COMPILES)(
		"a page of another size compiles nothing once its statement is prepared (skipped where node:sqlite has no setAuthorizer)",
		async () => {
			const { store, compiles } = await compileCountingStore();
			const { host } = await hosted(store);
			const club = await host.get(Club, {}, context);
			const first = await club.teams.ofTeam.page({ team: "u12" }, 1, context);
			await club.teams.ofTeam.page({ team: "u12" }, 1, context, { after: first.next! });
			const before = compiles();
			const all = await club.teams.ofTeam.page({ team: "u12" }, 5, context);
			const rest = await club.teams.ofTeam.page({ team: "u12" }, 3, context, { after: first.next! });
			expect([all.items.length, rest.items.length, compiles() - before]).toEqual([2, 1, 0]);
			await host.close(context);
			await store.close(context);
		},
	);

	// A named live query runs in its provider's commit step: its statement too is prepared once (review round 1).
	it.skipIf(!COUNTS_COMPILES)(
		"a named live query compiles nothing on a second write by its joined owner (skipped where node:sqlite has no setAuthorizer)",
		async () => {
			const { store, compiles } = await compileCountingStore();
			const { host } = await hosted(store);
			const page = await host.get(TeamPage, { team: "u12" }, context);
			const sessions = await host.get(Sessions, {}, context);
			await sessions.touch({ id: "s0", at: 9 }, context);
			const before = compiles();
			await sessions.touch({ id: "s0", at: 10 }, context);
			expect([page.sessions.value.rows[0]?.touched, compiles() - before]).toEqual([10, 0]);
			await host.close(context);
			await store.close(context);
		},
	);
});

describe("the member check", () => {
	/** The failure of an attempt of `Club` whose factory returns `teams` for its `queries` member. */
	async function broken(teams: (self: StoreSelf) => unknown): Promise<string[]> {
		const store = await memoryStore();
		const errors: HostError[] = [];
		const host = createHost({ store, onError: (error) => errors.push(error) });
		const facet = defineFacet((h) => {
			// Plugin code is bundled without type checks: a wrong member reaches the member check.
			h.serve(Club, ((_: unknown, self: StoreSelf) => ({ teams: teams(self), add: async () => null })) as never);
		});
		await host.load([{ name: "@test/club", facet }], context);
		await host.get(Club, {}, context).catch(() => {});
		await host.close(context);
		await store.close(context);
		return errors.map((error) =>
			error.kind === "activation_failed" || error.kind === "object_failed"
				? error.failure.error.message
				: error.kind,
		);
	}

	it("refuses anything but what self.queries returned, a listed query without a builder, and a second schema", async () => {
		expect(await broken(() => ({}))).toEqual([
			expect.stringContaining('teams: no builder for the listed query "ofTeam"'),
		]);
		expect(await broken(() => 5)).toEqual([
			expect.stringContaining("teams: a queries member is what self.queries returned"),
		]);
		const twice = await broken((self) =>
			self.queries(
				self.table(TeamRows),
				{ map: () => null },
				{ ofTeam: [obj({ team: str() }), (_args: { team: string }) => query(TeamRows)] },
			),
		);
		expect(twice).toEqual([expect.stringContaining("the contract has its argument schema; give only the builder")]);
	});
});

describe("a column set across its publisher's reloads", () => {
	it("unchanged code and an unused column added: no reader restarts, equal rows send nothing", async () => {
		const store = await memoryStore();
		const { host, errors, club } = await hosted(store);
		const page = await host.get(TeamPage, { team: "u12" }, context);
		const watch = await page.sessions.watch(context);
		const calls = changesOf(watch);
		await host.reload([publisher(), club], context);
		await flushed();
		const Wider = evolveTable(Rows, (t) => t.add("note", opt(str())));
		await host.reload([publisher(Wider as unknown as typeof Rows), club], context);
		await flushed();
		await delivered();
		expect(calls.map((call) => (call.kind === "failed" ? String(call.error) : call.kind))).toEqual([]);
		expect(failures(errors)).toEqual([]);
		// The migrated table still feeds the reader.
		await (await host.get(Sessions, {}, context)).touch({ id: "s0", at: 9 }, context);
		await delivered();
		expect(page.sessions.value.rows.map((row) => row.session)).toEqual(["s0", "s1"]);
		expect(calls).toHaveLength(1);
		watch.stop();
		await host.close(context);
		await store.close(context);
	});

	it("a used column dropped fails exactly the reads using it, before any SQL; restored, they heal", async () => {
		const store = await memoryStore();
		const { host, club } = await hosted(store);
		const page = await host.get(TeamPage, { team: "u12" }, context);
		const watch = await page.sessions.watch(context);
		const calls = changesOf(watch);
		const Narrow = defineColumns("sessions.columns", {
			columns: { id: hostColumn(Session), app: str(), lastTouch: int() },
			key: ["id"],
		});
		const Dropped = evolveTable(Rows, (t) => t.drop("title"), { exposes: Narrow });
		await host.reload([publisher(Dropped as unknown as typeof Rows), club], context);
		await flushed();
		await delivered();
		expect(calls.map((call) => (call.kind === "failed" ? (call.error as Error).message : call.kind))).toEqual([
			'column "title" of column set "sessions.columns" is not what this read was written for',
		]);
		// The store is usable: another owner still commits. Restored, the read heals.
		await (await host.get(Club, {}, context)).add({ team: "u14", session: "s0" }, context);
		const Restored = evolveTable(Dropped, (t) => t.add("title", str({ default: "restored" })), {
			exposes: SessionColumns,
		});
		await host.reload([publisher(Restored as unknown as typeof Rows), club], context);
		await flushed();
		await delivered();
		expect(page.sessions.value.rows.map((row) => row.title)).toEqual(["restored", "restored"]);
		watch.stop();
		await host.close(context);
		await store.close(context);
	});

	it("a set exposed no more is not served; two tables exposing one name are refused, naming both", async () => {
		const store = await memoryStore();
		const { host, errors, club } = await hosted(store);
		const page = await host.get(TeamPage, { team: "u12" }, context);
		const Hidden = evolveTable(Rows, (t) => t.add("note", opt(str())), { exposes: "none" });
		await host.reload([publisher(Hidden as unknown as typeof Rows), club], context);
		await flushed();
		expect(() => page.sessions.value).toThrow('column set "sessions.columns" is not served');
		const Exposed = evolveTable(Hidden, (t) => t.add("more", opt(str())), { exposes: SessionColumns });
		await host.reload([publisher(Exposed as unknown as typeof Rows), club], context);
		await flushed();
		expect(page.sessions.value.rows.map((row) => row.session)).toEqual(["s1", "s0"]);
		// Another owner exposing the same name: its activation fails, the binding stays.
		const Thief = local("app.thief", { version: 1, params: {}, members: { n: int() } });
		const Stolen = defineTable("stolen", {
			version: 1,
			columns: { ...SessionColumns.columns },
			key: ["id"],
			exposes: SessionColumns,
		});
		const thief = defineFacet((h) => {
			h.serve(Thief, (_, self) => {
				self.table(Stolen);
				return { n: self.derive([], () => 1) };
			});
		});
		const exposed = publisher(Exposed as unknown as typeof Rows);
		await host.reload([exposed, club, { name: "@test/thief", facet: thief }], context);
		await host.get(Thief, {}, context).catch(() => {});
		expect(failures(errors).at(-1)).toContain("app.thief: broken");
		expect(errors.at(-1)).toMatchObject({
			failure: {
				error: { message: expect.stringContaining('exposed by tables "app.sessions:rows" and "app.thief:stolen"') },
			},
		});
		expect(page.sessions.value.rows).toHaveLength(2);
		await host.close(context);
		await store.close(context);
	});
});

describe("the mapping's projection", () => {
	it("gets only the columns reads and partnerReads list, also when the query orders or matches by others", async () => {
		// Review round 1 (Sol 7): the statement selects the key, the order and the match columns for the store; the
		// mapping does not see them.
		const store = await memoryStore();
		const seen: string[][] = [];
		const Plain = defineTable("plain", {
			version: 1,
			columns: { id: int(), group: str(), text: str(), session: hostColumn(Session) },
			key: ["id"],
		});
		const Projected = local("app.projected", {
			version: 1,
			params: {},
			members: { rows: queries(obj({ text: str() }), { all: obj({}) }), put: method(int()) },
		});
		const host = createHost({ store, onError: () => {} });
		const projected = defineFacet((h) => {
			h.serve(Projected, (_, self) => {
				const table = self.table(Plain);
				return {
					rows: self.queries(
						table,
						{
							map: (row, session) => {
								seen.push([...Object.keys(row).sort(), "|", ...Object.keys(session).sort()]);
								return { text: row.text };
							},
							reads: ["text"],
							partnerReads: ["title"],
						},
						{
							all: (_args: Record<string, never>) =>
								query(Plain)
									.join(SessionColumns, (row) => ({ id: row.session }))
									.orderBy((row) => row.group)
									.orderBy((_row, session) => session.lastTouch),
						},
					),
					put: async (id, ctx) => {
						const row = { id, group: "g", text: "t", session: Session({ id: "s0" }) };
						await self.tx(async (tx) => tx.put(table, row), ctx);
						return null;
					},
				};
			});
		});
		await host.load([publisher(), { name: "@test/projected", facet: projected }], context);
		const sessions = await host.get(Sessions, {}, context);
		await sessions.put({ id: "s0", app: "club", title: "t0", lastTouch: 1 }, context);
		const rows = await host.get(Projected, {}, context);
		await rows.put(1, context);
		expect((await rows.rows.all.page({}, 5, context)).items).toEqual([{ text: "t" }]);
		expect(seen).toEqual([["text", "|", "title"]]);
		await host.close(context);
		await store.close(context);
	});
});

describe("bindings across reloads (code review round 1)", () => {
	it("a publisher whose new code declares no table serves its set no more", async () => {
		// Sol 2, Astra S1: the binding must not outlive the last table.
		const store = await memoryStore();
		const { host, club } = await hosted(store);
		const page = await host.get(TeamPage, { team: "u12" }, context);
		const bare = defineFacet((h) => {
			h.serve(Sessions, () => ({ put: async () => null, touch: async () => null }));
		});
		await host.reload([{ name: "@test/sessions", facet: bare }, club], context);
		await flushed();
		expect(store.reads.get(SessionColumns.name)).toBeUndefined();
		expect(() => page.sessions.value).toThrow('column set "sessions.columns" is not served');
		await host.close(context);
		await store.close(context);
	});

	it("a set moved to another plugin's table in one reload is bound to the new table", async () => {
		// Opus S6, round 2 S3: the old owner's binding goes at its seal, not at the end of its teardown. Its native's
		// close ends only when the new owner is live, so its teardown is still running when the new owner binds.
		const store = await memoryStore();
		const { host, club } = await hosted(store);
		const page = await host.get(TeamPage, { team: "u12" }, context);
		const closing = Promise.withResolvers<void>();
		const slow = defineFacet((h) =>
			serveSessions(h, Rows, (self) => {
				self.open(
					async () => null,
					() => closing.promise,
				);
			}),
		);
		await host.reload([{ name: "@test/sessions", facet: slow }, club], context);
		await host.get(Sessions, {}, context);
		const Moved = local("app.moved", { version: 1, params: {}, members: { put: method(str()) } });
		const MovedRows = defineTable("moved-rows", {
			version: 1,
			columns: { ...SessionColumns.columns },
			key: ["id"],
			exposes: SessionColumns,
		});
		const moved = defineFacet((h) => {
			h.serve(Moved, (_, self) => {
				const rows = self.table(MovedRows);
				return {
					put: async (id, ctx) => {
						const row = { id: Session({ id }), app: "club", title: "moved", lastTouch: 5 };
						await self.tx(async (tx) => tx.put(rows, row), ctx);
						return null;
					},
				};
			});
		});
		// The sessions' plugin is gone, another plugin exposes the set from its own table.
		const report = await host.reload([club, { name: "@test/moved", facet: moved }], context);
		expect(report.failed).toEqual([]);
		const rows = await host.get(Moved, {}, context);
		closing.resolve();
		await rows.put("s0", context);
		await flushed();
		expect(store.reads.get(SessionColumns.name)?.table).toBe("app.moved:moved-rows");
		expect(page.sessions.value.rows).toEqual([{ session: "s0", title: "moved", touched: 5 }]);
		await host.close(context);
		await store.close(context);
	});

	it("two tables of one object exposing one set are refused where they are declared, naming both", async () => {
		const store = await memoryStore();
		const errors: HostError[] = [];
		const host = createHost({ store, onError: (error) => errors.push(error) });
		const Twice = local("app.twice", { version: 1, params: {}, members: { n: int() } });
		const Second = defineTable("second", {
			version: 1,
			columns: { ...SessionColumns.columns },
			key: ["id"],
			exposes: SessionColumns,
		});
		const facet = defineFacet((h) => {
			h.serve(Twice, (_, self) => {
				self.table(Rows);
				self.table(Second);
				return { n: self.derive([], () => 1) };
			});
		});
		await host.load([{ name: "@test/twice", facet }], context);
		await host.get(Twice, {}, context).catch(() => {});
		expect(errors.at(-1)).toMatchObject({
			failure: { error: { message: expect.stringContaining('is exposed by tables "rows" and "second"') } },
		});
		await host.close(context);
		await store.close(context);
	});
});

describe("a provider's restart under its readers (code review rounds 1 and 2)", () => {
	// A named query over a table that exposes nothing, whose condition tests another owner's set. The successor
	// renames a column the mapping reads, with a data step: a statement compiled for the table as it was fails
	// "no such column" from the migration's first commit on.
	const GateSet = defineColumns("gate.columns", { columns: { id: int() }, key: ["id"] });
	const Gate = defineTable("gate", { version: 1, columns: { ...GateSet.columns }, key: ["id"], exposes: GateSet });
	const Old = defineTable("texts", { version: 1, columns: { id: int(), text: str() }, key: ["id"] });
	const New = evolveTable(Old, (t) => t.rename("text", "renamed").rows(() => ({})));
	const Item = obj({ id: int(), text: str() });
	const Provider = local("app.provider", {
		version: 1,
		params: {},
		members: {
			rows: queries(Item, { all: obj({}) }),
			put: method(obj({ id: int(), text: str() })),
			/** As `put`, without waiting for its commit: a write that is no running call's. */
			later: method(obj({ id: int(), text: str() })),
		},
	});
	const Gates = local("app.gates", { version: 1, params: {}, members: { put: method(int()) } });
	const View = local("app.view", {
		version: 1,
		params: {},
		members: { items: obj({ rows: arr(Item), more: bool() }) },
	});
	/** A screen's list, opened when it is held (it has params: no host-lifetime object, which opens at the load). */
	const Screen = local("app.screen", {
		version: 1,
		params: { view: str() },
		members: { items: listOf(Item), more: method() },
	});
	/** The old code's named queries, as each factory run declared them. */
	const declared: WeakRef<object>[] = [];

	const provider = (migrated: boolean): Plugin => ({
		name: "@test/provider",
		facet: defineFacet((h) => {
			h.serve(Provider, (_, self) => {
				if (migrated) {
					const table = self.table(New);
					return {
						rows: self.queries(
							table,
							{ map: (row) => ({ id: row.id, text: row.renamed }) },
							{
								all: (_args: Record<string, never>) => query(New).where((r) => exists(GateSet, { id: r.id })),
							},
						),
						put: async ({ id, text }, ctx) => {
							await self.tx(async (tx) => tx.put(table, { id, renamed: text }), ctx);
							return null;
						},
						later: async () => null,
					};
				}
				const table = self.table(Old);
				const rows = self.queries(
					table,
					{ map: (row) => ({ id: row.id, text: row.text }) },
					{ all: (_args: Record<string, never>) => query(Old).where((r) => exists(GateSet, { id: r.id })) },
				);
				declared.push(new WeakRef(rows.all));
				return {
					rows,
					put: async (row, ctx) => {
						await self.tx(async (tx) => tx.put(table, row), ctx);
						return null;
					},
					later: async (row) => {
						// The commit outlives the call: its context must not end with it.
						void self.tx(async (tx) => tx.put(table, row), context);
						return null;
					},
				};
			});
		}),
	});
	const others: Plugin = {
		name: "@test/others",
		facet: defineFacet((h) => {
			h.serve(Gates, (_, self) => {
				const table = self.table(Gate);
				return {
					put: async (id, ctx) => {
						await self.tx(async (tx) => tx.put(table, { id }), ctx);
						return null;
					},
				};
			});
			h.serve(View, (_, self) => ({ items: self.liveQuery(self.get(Provider, {}).rows.all, {}, { first: 10 }) }));
			h.serve(Screen, (_, self) => {
				const list = self.list("rows", [[self.get(Provider, {}).rows.all, {}]], { first: 1 });
				return { items: list.value, more: (ctx) => list.more(ctx) };
			});
		}),
	};

	/** A host with the old provider, rows 1 and 2 behind their gates, and `during` run once between the migration's commits. */
	async function hosted_(during: (gates: { put(id: number, ctx: typeof context): Promise<null> }) => Promise<void>) {
		declared.length = 0;
		const store = await memoryStore();
		const host = createHost({ store, onError: () => {} });
		await host.load([provider(false), others], context);
		const gates = await host.get(Gates, {}, context);
		const rows = await host.get(Provider, {}, context);
		for (const [id, text] of [
			[1, "first"],
			[2, "second"],
		] as const) {
			await gates.put(id, context);
			await rows.put({ id, text }, context);
		}
		// The other owner acts once the table is recorded `migrating`: between the migration's commits.
		const commit = store.commit.bind(store);
		let ran = false;
		store.commit = async (writes, fence, ctx) => {
			const seq = await commit(writes, fence, ctx);
			if (!ran && store.table("app.provider:texts")?.state === "migrating") {
				ran = true;
				expect(store.reads.isHeld("app.provider:texts")).toBe(true);
				await during(gates);
			}
			return seq;
		};
		const close = async (): Promise<void> => {
			await host.close(context);
			await store.close(context);
		};
		return { store, host, gates, migrated: () => ran, close };
	}

	it("runs no statement compiled for the table as it was: no failed frame while another owner commits", async () => {
		// Round 1 (Sol 3, Opus S1; test list 11a): the other owner commits between the migration's commits, and that
		// commit runs no read at all.
		const meter = await metered();
		const { host, migrated, close } = await hosted_(async (gates) => {
			await gates.put(1, meter.context);
		});
		const view = await host.get(View, {}, context);
		const watch = await view.items.watch(context);
		const calls = changesOf(watch);
		await host.reload([provider(true), others], context);
		await flushed();
		await delivered();
		expect(migrated()).toBe(true);
		expect(meter.counts()["chord.query.runs"]).toBeUndefined();
		expect(calls.map((call) => (call.kind === "failed" ? String(call.error) : call.kind))).toEqual([]);
		expect(view.items.value.rows.map((row) => row.text)).toEqual(["first", "second"]);
		watch.stop();
		await close();
	});

	it("a list's more during the migration waits for the successor: no read of the old statement is registered", async () => {
		// Round 2 (Sol): `more` on the retired query registered a read of the old plan, which stayed in the index and
		// failed "no such column" on the next commit.
		let more: Promise<null> | undefined;
		const fixture = await hosted_(async (gates) => {
			await gates.put(1, context);
			// Not awaited here: it ends when the successor is live, which waits for this commit.
			more = screen.more(context);
		});
		const { host, store, gates, close } = fixture;
		const screen = await host.get(Screen, { view: "v" }, context);
		// A list runs while something follows it (ERNDL-1242).
		await screen.items.watch(context);
		expect(screen.items.value).toEqual({ rows: [{ id: 1, text: "first" }], moreAfter: true });
		await host.reload([provider(true), others], context);
		await more;
		await flushed();
		expect(screen.items.value.rows.map((row) => row.text)).toEqual(["first", "second"]);
		const reads = [...(store.reads.on("app.provider:texts") ?? [])];
		expect(reads.length).toBeGreaterThan(0);
		expect(reads.every((read) => read.plan.query.table === New)).toBe(true);
		// A later commit of the other owner runs the list's pages: none fails.
		await gates.put(2, context);
		await flushed();
		expect(screen.items.value.rows.map((row) => row.text)).toEqual(["first", "second"]);
		// Nothing of the handover keeps the old code's query.
		await expectCollected(declared[0]!);
		await close();
	});

	it("a write admitted before the provider's seal and paused across it publishes, then no old statement runs", async () => {
		// Test list 17: the old attempt's reads stay registered until its admitted work settled.
		const { host, store, gates, migrated, close } = await hosted_(async () => {});
		const rows = await host.get(Provider, {}, context);
		const view = await host.get(View, {}, context);
		await gates.put(3, context);
		const calls = changesOf(await view.items.watch(context));
		// The provider's next commit waits inside its step, after its admission and its reads' runs.
		const [entered, release] = [Promise.withResolvers<void>(), Promise.withResolvers<void>()];
		const commit = store.commit.bind(store);
		store.commit = (writes, fence, ctx) => {
			store.commit = commit;
			const pause = {
				order: "write" as const,
				apply: async () => {
					entered.resolve();
					await release.promise;
					return [];
				},
			};
			return commit([...writes, pause], fence, ctx);
		};
		await rows.later({ id: 3, text: "third" }, context);
		await entered.promise;
		// No call is running: the reload seals the provider at once, with the write still in its step.
		const reloaded = host.reload([provider(true), others], context);
		await delivered();
		expect(migrated()).toBe(false);
		release.resolve();
		await reloaded;
		await flushed();
		await delivered();
		expect(migrated()).toBe(true);
		expect(calls.map((call) => (call.kind === "failed" ? String(call.error) : call.kind))).toEqual(["value"]);
		expect(view.items.value.rows.map((row) => row.text)).toEqual(["first", "second", "third"]);
		const reads = [...(store.reads.on("app.provider:texts") ?? [])];
		expect(reads.every((read) => read.plan.query.table === New)).toBe(true);
		await close();
	});

	it("a removed provider's reads leave the index: its readers keep their rows, another owner's commit runs nothing", async () => {
		// Round 2 (Opus S2): `Reads.retire` at the old attempt's end, with no successor and no hold to mask it.
		const { host, store, gates, close } = await hosted_(async () => {});
		const view = await host.get(View, {}, context);
		const before = view.items.value;
		await host.reload([others], context);
		await flushed();
		expect(store.reads.on("app.others:gate")).toBeUndefined();
		const meter = await metered();
		await gates.put(1, meter.context);
		await gates.put(3, meter.context);
		expect(meter.counts()["chord.query.runs"]).toBeUndefined();
		expect(view.items.value).toBe(before);
		await close();
	});

	it("keeps nothing of the old code's named query once its readers read the successor's", async () => {
		const { host, close } = await hosted_(async () => {});
		const view = await host.get(View, {}, context);
		const screen = await host.get(Screen, { view: "v" }, context);
		// A list runs while something follows it (ERNDL-1242).
		await screen.items.watch(context);
		await host.reload([provider(true), others], context);
		await flushed();
		expect(view.items.value.rows).toHaveLength(2);
		expect(screen.items.value.rows).toHaveLength(1);
		expect(declared).toHaveLength(1);
		await expectCollected(declared[0]!);
		await close();
	});
});

describe("staging (code review round 1)", () => {
	it("keeps a plugin on its old code when its new factory declares a read wrongly", async () => {
		// Opus S7, Fable S10: the checks an attempt makes that need no handle run against the recording `self`.
		const store = await memoryStore();
		const { host } = await hosted(store);
		const page = await host.get(TeamPage, { team: "u12" }, context);
		const wrong = (declare: (self: StoreSelf) => unknown): Plugin => ({
			name: "@test/club",
			facet: defineFacet((h) => serveClub(h, undefined, undefined, declare)),
		});
		const teams = (self: StoreSelf) => self.get(Club, {}).teams.ofTeam;
		// Plugin code is bundled without type checks.
		const failed = async (declare: (self: StoreSelf) => unknown): Promise<string> => {
			const report = await host.reload([publisher(), wrong(declare)], context);
			return report.failed.map((failure) => String(failure.error)).join();
		};
		expect(await failed((self) => self.liveQuery(teams(self), { team: "u12" }, {} as never))).toContain(
			"self.liveQuery: { first: n } is required",
		);
		expect(await failed((self) => self.list("", [[teams(self), { team: "u12" }]], { first: 2 }).value)).toContain(
			"a list has a name",
		);
		expect(
			await failed((self) => {
				self.list("a", [[teams(self), { team: "u12" }]], { first: 2 });
				return self.list("a", [[teams(self), { team: "u12" }]], { first: 2 }).value;
			}),
		).toContain('list "a" is declared twice');
		// The old code still serves the page.
		expect(page.sessions.value.rows.map((row) => row.session)).toEqual(["s1", "s0"]);
		await host.close(context);
		await store.close(context);
	});
	it("refuses a table given to a reader and a named query given to self.query, as an attempt does", async () => {
		// Round 2 (Sol S1): a recorded handle says whether it stands for a table or a named query.
		const store = await memoryStore();
		const host = createHost({ store, onError: () => {} });
		const Counted = local("app.counted", { version: 1, params: {}, members: { n: int() } });
		const Plain = defineTable("plain", { version: 1, columns: { id: int() }, key: ["id"] });
		const serving = (declare: (self: StoreSelf) => unknown): Plugin => ({
			name: "@test/counted",
			facet: defineFacet((h) =>
				h.serve(Counted, ((_: unknown, self: StoreSelf) => ({ n: declare(self) })) as never),
			),
		});
		await host.load([serving((self) => self.derive([], () => 1))], context);
		const counted = await host.get(Counted, {}, context);
		// Plugin code is bundled without type checks.
		const failed = async (declare: (self: StoreSelf) => unknown): Promise<string> => {
			const report = await host.reload([serving(declare)], context);
			return report.failed.map((failure) => String(failure.error)).join();
		};
		const named = (self: StoreSelf) =>
			self.queries(self.table(Plain), { map: (row) => row }, { all: [obj({}), () => query(Plain)] });
		expect(await failed((self) => self.count(self.table(Plain) as never, {}))).toContain(
			"self.count reads a named query; a table of this object is read with self.query",
		);
		expect(await failed((self) => self.liveQuery(self.table(Plain) as never, {}, { first: 1 }))).toContain(
			"self.liveQuery reads a named query",
		);
		expect(await failed((self) => self.list("l", [["no query" as never, {}]], { first: 1 }).value)).toContain(
			'self.list "l" reads a named query',
		);
		expect(await failed((self) => self.query(named(self).all as never, query(Plain), 5))).toContain(
			"self.query reads a table of this object; a named query is read with self.liveQuery",
		);
		expect(await failed((self) => self.queries({} as never, { map: (row) => row }, {}))).toContain(
			"self.queries: the table is not one this factory declared",
		);
		// What an attempt accepts, staging accepts: the object's own named query, read and counted.
		expect(await failed((self) => self.count(named(self).all, {}))).toBe("");
		await flushed();
		expect(counted.n.value).toBe(0);
		await host.close(context);
		await store.close(context);
	});
});

describe("a reference's named queries, made on first use (slice 15 §5)", () => {
	/** A store contract of `count` named queries over the team rows, `q0` to `q<count - 1>`. */
	function manyQueries(count: number) {
		const args = Object.fromEntries(Array.from({ length: count }, (_, index) => [`q${index}`, obj({ team: str() })]));
		return local("app.many", { version: 1, params: {}, members: { rows: queries(TeamItem, args) } });
	}

	it("a reference to 23 named queries, none read, keeps none; one read is made once and works as before", async () => {
		const Many = manyQueries(23);
		const store = await memoryStore();
		const host = createHost({ store, onError: () => {} });
		const plugin = defineFacet((h) => {
			serveSessions(h);
			h.serve(Many, (_, self) => {
				const builders = Object.fromEntries(
					Array.from({ length: 23 }, (_, index) => [
						`q${index}`,
						({ team }: { team: string }) => query(TeamRows).where((t) => eq(t.team, team)),
					]),
				);
				return {
					rows: self.queries(
						self.table(TeamRows),
						{ map: (row) => ({ session: row.session.params.id, title: row.team, touched: 0 }) },
						builders,
					),
				};
			});
		});
		await host.load([{ name: "@test/many", facet: plugin }], context);
		const many = await host.get(Many, {}, context);
		// No `ReferenceQuery` exists: the member's object has no own property, its names are its class's getters.
		expect(Object.getOwnPropertyNames(many.rows)).toEqual([]);
		expect("q7" in many.rows).toBe(true);
		const q7 = many.rows.q7;
		expect(Object.getOwnPropertyNames(many.rows)).toEqual(["q7"]);
		expect(many.rows.q7).toBe(q7);
		// Read as before; its label (errors and reports) is built when asked.
		expect(await q7.page({ team: "u12" }, 5, context)).toEqual({ items: [] });
		expect((q7 as unknown as ReferenceQuery).label).toMatch(/^app\.many.*: query "rows\.q7"$/);
		await host.close(context);
		await store.close(context);
	});

	it("keeps no contract: the classes of the members' objects are held weakly by the contract's version", async () => {
		const host = createHost({ onError: () => {} });
		await host.load([], context);
		// A reference made and released: the class cached for the member's `QueriesData` goes with its contract (the
		// cache's key, not the contract's handle, is what a strong cache would keep; review round 1, Astra 8).
		const key = await (async () => {
			const Many = manyQueries(3);
			host.hold(Many, {}, context).release();
			return new WeakRef(currentVersion(Many).members.queries.get("rows")!);
		})();
		await host.close(context);
		await expectCollected(key);
	});
});

// A facade (decision "A facade re-exposes a reference's named queries"): `People` implements its `queries` member with
// the person store's, listing a subset; `Directory` re-exposes `People`'s (a chain). Readers read through the store, the
// facade or the chain (`via`), each plugin reloaded on its own.

const Person = obj({ id: str(), name: str() });
const PersonRows = defineTable("person-rows", { version: 1, columns: { id: str(), name: str() }, key: ["id"] });
const OfIds = obj({ ids: arr(str()) });
const PersonStore = local("app.person-store", {
	version: 1,
	params: {},
	members: {
		persons: queries(Person, { ofIds: OfIds, all: obj({}) }),
		put: method(obj({ id: str(), name: str() })),
	},
});
const People = local("app.people", { version: 1, params: {}, members: { persons: queries(Person, { ofIds: OfIds }) } });
const Directory = local("app.directory", {
	version: 1,
	params: {},
	members: { names: queries(Person, { ofIds: OfIds }) },
});
const Twice = local("app.twice", {
	version: 1,
	params: {},
	members: { persons: queries(Person, { ofIds: OfIds }), again: queries(Person, { ofIds: OfIds }) },
});
const TwoRefs = local("app.two-refs", {
	version: 1,
	params: {},
	members: { persons: queries(Person, { ofIds: OfIds }), again: queries(Person, { ofIds: OfIds }) },
});
const OverTwice = local("app.over-twice", {
	version: 1,
	params: {},
	members: { persons: queries(Person, { ofIds: OfIds }), again: queries(Person, { ofIds: OfIds }) },
});
const Names = local("app.names", {
	version: 1,
	params: { via: oneOf("store", "people", "directory", "twice", "two-refs", "over-twice"), ids: str() },
	members: {
		rows: obj({ rows: arr(Person), more: bool() }),
		count: int(),
		list: listOf(Person),
		more: method(),
	},
});

/**
 * What a test keeps of the objects, weakly: the store's `ofIds` declarations, `People`'s references to the store and
 * the readers' references to what they read.
 */
type FacadeProbe = { stores: WeakRef<object>[]; sources: WeakRef<object>[]; readers: WeakRef<object>[] };

/** What a test's person store does besides serving: see `personStore`. */
type StoreOptions = {
	/** Gets each attempt's way to fail it live (a followed runtime's failure: the store fails `transient`, retries). */
	readonly failing?: (fail: () => void) => void;
	/** Holds each attempt's activation in a native's open: `entered` once it opens, live once `release` resolved. */
	readonly opening?: { readonly entered: () => void; readonly release: Promise<void> };
	/** Its first native's open reads the second before that one opened: Chord fails the attempt `not_ready`. */
	readonly earlyNative?: boolean;
	/** An id its `ofIds` builder throws for, and the error it throws (its message given). */
	readonly refuses?: { readonly id: string; readonly error: (message: string) => Error };
};

/** The person store's plugin; a new one per call (a reload restarts its object). */
function personStore(probe: FacadeProbe, { failing, opening, earlyNative, refuses }: StoreOptions = {}): Plugin {
	return {
		name: "@test/person-store",
		facet: defineFacet((h) => {
			h.serve(PersonStore, (_, self) => {
				if (failing !== undefined) {
					self.follow(async (observer) => {
						failing(() => observer.end({ kind: "failed", error: new Error("the runtime failed") }));
						return { value: null, detach: () => {} };
					});
				}
				if (earlyNative === true) {
					self.open(
						async () => later.value,
						() => {},
					);
					const later = self.open(
						async () => 1,
						() => {},
					);
				}
				if (opening !== undefined) {
					self.open(
						async () => {
							opening.entered();
							await opening.release;
							return null;
						},
						async () => {},
					);
				}
				const table = self.table(PersonRows);
				const persons = self.queries(
					table,
					{ map: (row) => ({ id: row.id, name: row.name }) },
					{
						// Runs on the key's index: an `inArray` of keys, ordered by the key.
						ofIds: ({ ids }: { ids: string[] }) => {
							if (refuses !== undefined && ids.includes(refuses.id))
								throw refuses.error(`no query for "${refuses.id}"`);
							return query(PersonRows)
								.where((r) => inArray(r.id, ids))
								.orderBy((r) => r.id);
						},
						all: (_args: Record<string, never>) => query(PersonRows).orderBy((r) => r.id),
					},
				);
				probe.stores.push(new WeakRef(persons.ofIds));
				return {
					persons,
					put: async (row, ctx) => {
						await self.tx(async (tx) => tx.put(table, row), ctx);
						return null;
					},
				};
			});
		}),
	};
}

/**
 * The facades' plugin, `People` over the store and `Directory` over `People`; a new one per call. `closing`, when given,
 * holds each `People` attempt's teardown (a native's close) until `closing.release` resolves.
 */
function facades(
	probe: FacadeProbe,
	closing?: { readonly entered: () => void; readonly release: Promise<void> },
): Plugin {
	return {
		name: "@test/facades",
		facet: defineFacet((h) => {
			h.serve(People, (_, self) => {
				if (closing !== undefined) {
					self.open(
						async () => null,
						async () => {
							closing.entered();
							await closing.release;
						},
					);
				}
				const store = self.get(PersonStore, {});
				probe.sources.push(new WeakRef(store));
				return { persons: store.persons };
			});
			h.serve(Directory, (_, self) => ({ names: self.get(People, {}).persons }));
			h.serve(Twice, (_, self) => {
				const store = self.get(PersonStore, {});
				return { persons: store.persons, again: store.persons };
			});
			// Two references to one store: one source.
			h.serve(TwoRefs, (_, self) => ({
				persons: self.get(PersonStore, {}).persons,
				again: self.get(PersonStore, {}).persons,
			}));
		}),
	};
}

/** The `ofIds` query a reader reads through `via`, and the reference it reads it through. */
function readThrough(
	self: Self,
	via: "store" | "people" | "directory" | "twice" | "two-refs" | "over-twice",
): { readonly named: NamedQuery<{ id: string; name: string }, { ids: string[] }>; readonly reference: object } {
	switch (via) {
		case "store": {
			const reference = self.get(PersonStore, {});
			return { named: reference.persons.ofIds, reference };
		}
		case "people": {
			const reference = self.get(People, {});
			return { named: reference.persons.ofIds, reference };
		}
		case "directory": {
			const reference = self.get(Directory, {});
			return { named: reference.names.ofIds, reference };
		}
		case "twice": {
			const reference = self.get(Twice, {});
			return { named: reference.again.ofIds, reference };
		}
		case "two-refs": {
			const reference = self.get(TwoRefs, {});
			return { named: reference.again.ofIds, reference };
		}
		case "over-twice": {
			const reference = self.get(OverTwice, {});
			return { named: reference.again.ofIds, reference };
		}
	}
}

/** The readers' plugin: a live query, a count and a list of `ofIds` through the store, the facade or the chain. */
const readers = (probe: FacadeProbe): Plugin => ({
	name: "@test/readers",
	facet: defineFacet((h) => {
		h.serve(Names, ({ via, ids }, self) => {
			const { named, reference } = readThrough(self, via);
			probe.readers.push(new WeakRef(reference));
			const args = { ids: ids.split(",") };
			const list = self.list("names", [[named, args]], { first: 1 });
			return {
				rows: self.liveQuery(named, args, { first: 10 }),
				count: self.count(named, args),
				list: list.value,
				more: (ctx) => list.more(ctx),
			};
		});
	}),
});

/** A host with the three plugins and the persons a, b and c; `telemetry` counts its work. */
async function facadeHost(telemetry?: TelemetryContext): Promise<{
	readonly host: Host;
	readonly store: ChordStore;
	readonly errors: HostError[];
	readonly probe: FacadeProbe;
	/** The plugins as loaded: a reload passing one of them unchanged keeps its objects. */
	readonly plugins: { readonly store: Plugin; readonly facades: Plugin; readonly readers: Plugin };
	close(): Promise<void>;
}> {
	const store = await memoryStore();
	const errors: HostError[] = [];
	const probe: FacadeProbe = { stores: [], sources: [], readers: [] };
	const host = createHost({ store, telemetry, onError: (error) => errors.push(error) });
	const plugins = { store: personStore(probe), facades: facades(probe), readers: readers(probe) };
	await host.load([plugins.store, plugins.facades, plugins.readers], context);
	const persons = await host.get(PersonStore, {}, context);
	for (const [id, name] of [
		["a", "Anna"],
		["b", "Ben"],
		["c", "Cleo"],
	]) {
		await persons.put({ id: id!, name: name! }, context);
	}
	const close = async (): Promise<void> => {
		await host.close(context);
		await store.close(context);
	};
	return { host, store, errors, probe, plugins, close };
}

/** Renames person `id`. */
async function rename(host: Host, id: string, name: string): Promise<void> {
	await (await host.get(PersonStore, {}, context)).put({ id, name }, context);
	await delivered();
}

/** The names a reader's rows show. */
const namesOf = (rows: readonly { readonly name: string }[]): string[] => rows.map((row) => row.name);

describe("a facade: the member check", () => {
	/** The failure messages of an attempt of `People` whose factory returns `persons(self)`. */
	async function broken(persons: (self: StoreSelf) => unknown, Facade = People): Promise<string[]> {
		const store = await memoryStore();
		const errors: HostError[] = [];
		const host = createHost({ store, onError: (error) => errors.push(error) });
		const probe: FacadeProbe = { stores: [], sources: [], readers: [] };
		const facet = defineFacet((h) => {
			// Plugin code is bundled without type checks: a wrong member reaches the member check.
			h.serve(Facade, ((_: unknown, self: StoreSelf) => ({ persons: persons(self) })) as never);
		});
		await host.load([personStore(probe), { name: "@test/facade", facet }], context);
		await host.get(Facade, {}, context).catch(() => {});
		await host.close(context);
		await store.close(context);
		return errors.map((error) => (error.kind === "activation_failed" ? error.failure.error.message : error.kind));
	}

	it("refuses a query its source lacks, another argument schema, another item schema, and any other value", async () => {
		// Contracts the store's member does not fit (the types refuse them; the member check is the runtime's boundary).
		const Wanting = (args: Record<string, ReturnType<typeof obj>>, item: ReturnType<typeof obj> = Person) =>
			local("app.people", {
				version: 1,
				params: {},
				members: { persons: queries(item, args) },
			}) as unknown as typeof People;
		const source = (self: StoreSelf) => self.get(PersonStore, {}).persons;
		expect(await broken(source, Wanting({ ofIds: OfIds, visible: obj({}) }))).toEqual([
			expect.stringContaining(`persons: app.person-store's "persons" has no query "visible"`),
		]);
		expect(await broken(source, Wanting({ ofIds: obj({ ids: arr(int()) }) }))).toEqual([
			expect.stringContaining(
				`persons: query "ofIds" has another argument schema than app.person-store's "persons"`,
			),
		]);
		expect(await broken(source, Wanting({ ofIds: OfIds }, obj({ id: str() })))).toEqual([
			expect.stringContaining(`persons: re-exposes app.person-store's "persons" with another item schema`),
		]);
		// One named query of a reference (the per-name form D102 rejected) is no `queries` member, as nothing else is.
		for (const value of [(self: StoreSelf) => self.get(PersonStore, {}).persons.ofIds, () => 5]) {
			expect(await broken(value)).toEqual([
				expect.stringContaining(
					"persons: a queries member is what self.queries returned or a reference's queries member",
				),
			]);
		}
	});

	it("accepts a subset with the same schemas; its reference has only the names it lists", async () => {
		const { host, errors, close } = await facadeHost();
		const people = await host.get(People, {}, context);
		expect(Object.keys(Object.getPrototypeOf(people.persons))).toEqual(["ofIds"]);
		expect("all" in people.persons).toBe(false);
		expect(failures(errors)).toEqual([]);
		await close();
	});
});

describe("a facade: reads", () => {
	it("reads the owner's query live, counted, as a list and as pages, with the owner's argument check", async () => {
		const { host, close } = await facadeHost();
		for (const via of ["people", "directory"] as const) {
			const names = await following(await host.get(Names, { via, ids: "a,c" }, context), "list");
			expect(names.rows.value).toEqual({
				rows: [
					{ id: "a", name: "Anna" },
					{ id: "c", name: "Cleo" },
				],
				more: false,
			});
			expect(names.count.value).toBe(2);
			expect(names.list.value).toEqual({ rows: [{ id: "a", name: "Anna" }], moreAfter: true });
			await names.more(context);
			expect(namesOf(names.list.value.rows)).toEqual(["Anna", "Cleo"]);
		}
		await rename(host, "c", "Cleo B.");
		const chained = await following(await host.get(Names, { via: "directory", ids: "a,c" }, context), "list");
		expect(namesOf(chained.rows.value.rows)).toEqual(["Anna", "Cleo B."]);
		expect(namesOf(chained.list.value.rows)).toEqual(["Anna", "Cleo B."]);
		const people = await host.get(People, {}, context);
		const page = await people.persons.ofIds.page({ ids: ["a", "b", "c"] }, 2, context);
		expect(namesOf(page.items)).toEqual(["Anna", "Ben"]);
		const next = await people.persons.ofIds.page({ ids: ["a", "b", "c"] }, 2, context, { after: page.next! });
		expect([namesOf(next.items), next.next]).toEqual([["Cleo B."], undefined]);
		const directory = await host.get(Directory, {}, context);
		const chained_ = await directory.names.ofIds.page({ ids: ["b", "c"] }, 5, context);
		expect(namesOf(chained_.items)).toEqual(["Ben", "Cleo B."]);
		// The owner's schema checks the facade's readers.
		await expect(people.persons.ofIds.page({ ids: [1] } as never, 2, context)).rejects.toMatchObject({
			code: "invalid",
			reason: "args",
		});
		await close();
	});

	it("shares one read with the owner's direct readers of the same arguments", async () => {
		const { host, store, close } = await facadeHost();
		const direct = await following(await host.get(Names, { via: "store", ids: "a,b" }, context), "list");
		const facade = await following(await host.get(Names, { via: "people", ids: "a,b" }, context), "list");
		const chained = await following(await host.get(Names, { via: "directory", ids: "a,b" }, context), "list");
		// One live query and one count shared by all three; each list is its own window (a read of its own).
		expect(store.reads.on("app.person-store:person-rows")?.size).toBe(2 + 3);
		const meter = await metered();
		await (await host.get(PersonStore, {}, context)).put({ id: "a", name: "Ada" }, meter.context);
		await delivered();
		for (const names of [direct, facade, chained]) expect(namesOf(names.rows.value.rows)).toEqual(["Ada", "Ben"]);
		expect(direct.rows.value).toBe(facade.rows.value);
		// One run of the live query and one of the count; the lists follow the written key (no run).
		expect(meter.counts()["chord.query.runs"]).toBe(2);
		await close();
	});
});

describe("a facade: moves", () => {
	/** A reader through `via` of a and c, its list loaded through c, and the calls its rows' and list's watches get. */
	async function watched(host: Host, via: "store" | "people" | "directory" | "twice" | "two-refs") {
		const names = await following(await host.get(Names, { via, ids: "a,c" }, context), "list");
		await names.more(context);
		const rows = changesOf(await names.rows.watch(context));
		const list = changesOf(await names.list.watch(context));
		return {
			names,
			calls: () => [...rows, ...list].map((call) => (call.kind === "failed" ? String(call.error) : call.kind)),
		};
	}

	it("a store's restart under a live facade: its readers and the chain's read the successor's query", async () => {
		const { host, errors, probe, plugins, close } = await facadeHost();
		const facade = await watched(host, "people");
		const chained = await watched(host, "directory");
		await host.reload([personStore(probe), plugins.facades, plugins.readers], context);
		await flushed();
		await delivered();
		// The facades stayed (one `People` attempt); their readers were told and moved: the old query is collected.
		expect(probe.sources).toHaveLength(1);
		await expectCollected(probe.stores[0]!);
		await rename(host, "c", "Cleo B.");
		for (const { names, calls } of [facade, chained]) {
			expect(calls()).toEqual(["value", "value"]);
			expect(namesOf(names.rows.value.rows)).toEqual(["Anna", "Cleo B."]);
			// The list kept its end across the restart (the path through the facade is the same query).
			expect(names.list.value).toEqual({
				rows: [
					{ id: "a", name: "Anna" },
					{ id: "c", name: "Cleo B." },
				],
				moreAfter: false,
			});
		}
		expect(failures(errors)).toEqual([]);
		await close();
	});

	it("a facade's restart over a live store: its readers keep their rows until its successor, then read it once", async () => {
		/** The query runs of the facade's restart under a reader through the facade, and its calls; `direct` adds a direct reader. */
		async function restart(direct: boolean): Promise<{ runs: number; calls: string[] }> {
			const meter = await metered();
			const { host, errors, probe, plugins, close } = await facadeHost(meter.telemetry);
			if (direct) await watched(host, "store");
			const facade = await watched(host, "people");
			const before = meter.counts()["chord.query.runs"] ?? 0;
			await host.reload([plugins.store, facades(probe), plugins.readers], context);
			await flushed();
			await delivered();
			const runs = (meter.counts()["chord.query.runs"] ?? 0) - before;
			expect(namesOf(facade.names.rows.value.rows)).toEqual(["Anna", "Cleo"]);
			// The list opened its window again through its kept end.
			expect(namesOf(facade.names.list.value.rows)).toEqual(["Anna", "Cleo"]);
			await rename(host, "a", "Ada");
			expect(namesOf(facade.names.rows.value.rows)).toEqual(["Ada", "Cleo"]);
			expect(failures(errors)).toEqual([]);
			await close();
			return { runs, calls: facade.calls() };
		}
		// Retired at the facade's seal, the reader's live query and count close their reads (it held them alone) and run
		// again on the successor, as a direct reader's do on its provider's restart; the list reads from its kept end.
		// Equal rows send no frame, and nothing fails.
		expect(await restart(false)).toEqual({ runs: 3, calls: ["value", "value"] });
		// A direct reader keeps the shared reads open: only the list runs.
		expect(await restart(true)).toEqual({ runs: 1, calls: ["value", "value"] });
	});

	it("a facade re-exposing one store through two members or two references tells its readers once per owner restart", async () => {
		/** The query runs of a reader through `via` while the store restarts once. */
		async function runsOfRestart(via: "people" | "twice" | "two-refs"): Promise<number> {
			const meter = await metered();
			const { host, probe, plugins, close } = await facadeHost(meter.telemetry);
			await watched(host, via);
			const before = meter.counts()["chord.query.runs"] ?? 0;
			await host.reload([personStore(probe), plugins.facades, plugins.readers], context);
			await flushed();
			await delivered();
			const runs = (meter.counts()["chord.query.runs"] ?? 0) - before;
			await close();
			return runs;
		}
		// Told twice, the list would open its window a second time: two members of one reference, or two references.
		const once = await runsOfRestart("people");
		expect(await runsOfRestart("twice")).toBe(once);
		expect(await runsOfRestart("two-refs")).toBe(once);
	});

	it("a source's restart moves only the readers of the members it serves: a list of another member keeps its place", async () => {
		// Read through `Twice` itself, and through a facade re-exposing both of `Twice`'s members (a chain).
		for (const via of ["twice", "over-twice"] as const) await keepsItsPlace(via);
	});

	/** The case above: a reader through `via` of `again`, while `People` (the source of `persons` only) restarts. */
	async function keepsItsPlace(via: "twice" | "over-twice"): Promise<void> {
		const store = await memoryStore();
		const errors: HostError[] = [];
		const probe: FacadeProbe = { stores: [], sources: [], readers: [] };
		const host = createHost({ store, onError: (error) => errors.push(error) });
		const source = personStore(probe);
		const reader = readers(probe);
		const inner = (): Plugin => ({
			name: "@test/inner",
			facet: defineFacet((h) => h.serve(People, (_, self) => ({ persons: self.get(PersonStore, {}).persons }))),
		});
		// `persons` through `People`, `again` straight from the store: the reader reads `again`.
		const mixed: Plugin = {
			name: "@test/mixed",
			facet: defineFacet((h) => {
				h.serve(Twice, (_, self) => ({
					persons: self.get(People, {}).persons,
					again: self.get(PersonStore, {}).persons,
				}));
				h.serve(OverTwice, (_, self) => {
					const twice = self.get(Twice, {});
					return { persons: twice.persons, again: twice.again };
				});
			}),
		};
		await host.load([source, inner(), mixed, reader], context);
		const owner = await host.get(PersonStore, {}, context);
		for (const id of ["a", "b", "c"]) await owner.put({ id, name: id }, context);
		const screen = await following(await host.get(Names, { via, ids: "a,aa,b,c" }, context), "list");
		// An export holds the commit queue: a row inserted and then a `more` wait there, in that order.
		const parts = store.export(context);
		await parts.next();
		const inserted = owner.put({ id: "aa", name: "aa" }, context);
		await flushed();
		let done = false;
		const more = screen.more(context).then(() => {
			done = true;
		});
		await flushed();
		// Only `People` restarts: neither `again`, its store nor its arguments change.
		const report = await host.reload([source, inner(), mixed, reader], context);
		expect(report.failed).toHaveLength(0);
		await flushed();
		await delivered();
		const whileHeld = [done, namesOf(screen.list.value.rows)];
		await parts.return?.(undefined);
		await inserted;
		await more;
		// The page asked after the insertion is read after it, at its place (D77): one row.
		expect([whileHeld, namesOf(screen.list.value.rows)]).toEqual([
			[false, ["a"]],
			["a", "aa"],
		]);
		expect(failures(errors)).toEqual([]);
		await host.close(context);
		await store.close(context);
	}

	it("a store's restart while a facade's old attempt drains a call: its readers move, the old attempt still serving", async () => {
		const { host, errors, probe, plugins, close } = await facadeHost();
		const Slow = local("app.slow-people", {
			version: 1,
			params: {},
			members: { persons: queries(Person, { ofIds: OfIds }), wait: method() },
		});
		const SlowNames = local("app.slow-names", {
			version: 1,
			params: {},
			members: { rows: obj({ rows: arr(Person), more: bool() }) },
		});
		const gate = Promise.withResolvers<void>();
		const slow = (wait: () => Promise<null>): Plugin => ({
			name: "@test/slow",
			facet: defineFacet((h) => h.serve(Slow, (_, self) => ({ persons: self.get(PersonStore, {}).persons, wait }))),
		});
		const slowReader: Plugin = {
			name: "@test/slow-reader",
			facet: defineFacet((h) =>
				h.serve(SlowNames, (_, self) => ({
					rows: self.liveQuery(self.get(Slow, {}).persons.ofIds, { ids: ["a"] }, { first: 10 }),
				})),
			),
		};
		const stay = [plugins.facades, plugins.readers, slowReader];
		await host.reload(
			[
				plugins.store,
				slow(async () => {
					await gate.promise;
					return null;
				}),
				...stay,
			],
			context,
		);
		await flushed();
		const names = await host.get(SlowNames, {}, context);
		const calls = changesOf(await names.rows.watch(context));
		const waiting = (await host.get(Slow, {}, context)).wait(context);
		// One reload restarts the store and the facade; the facade's old attempt drains its call meanwhile.
		const reload = host.reload([personStore(probe), slow(async () => null), ...stay], context);
		for (let turn = 0; turn < 20; turn++) await flushed();
		await rename(host, "a", "Ada");
		const during = namesOf(names.rows.value.rows);
		gate.resolve();
		await waiting;
		await reload;
		await flushed();
		await delivered();
		expect(during).toEqual(["Ada"]);
		expect(calls.map((call) => (call.kind === "failed" ? String(call.error) : call.kind))).toEqual(["value"]);
		expect(failures(errors)).toEqual([]);
		await close();
	});

	it("the store and the facades restart in one reload: no failed call, the readers on the successors", async () => {
		const { host, errors, probe, plugins, close } = await facadeHost();
		const facade = await watched(host, "people");
		const chained = await watched(host, "directory");
		await host.reload([personStore(probe), facades(probe), plugins.readers], context);
		await flushed();
		await delivered();
		await expectCollected(probe.stores[0]!);
		await rename(host, "a", "Ada");
		for (const { names, calls } of [facade, chained]) {
			expect(calls()).toEqual(["value", "value"]);
			expect(namesOf(names.rows.value.rows)).toEqual(["Ada", "Cleo"]);
			expect(namesOf(names.list.value.rows)).toEqual(["Ada", "Cleo"]);
		}
		expect(failures(errors)).toEqual([]);
		await close();
	});
});

describe("a facade: a path that stops serving (D115)", () => {
	it("a removed facade's readers keep their rows; a direct reader of the store goes on", async () => {
		const { host, errors, plugins, close } = await facadeHost();
		const facade = await following(await host.get(Names, { via: "people", ids: "a,b" }, context), "list");
		const chained = await following(await host.get(Names, { via: "directory", ids: "a,b" }, context), "list");
		const direct = await following(await host.get(Names, { via: "store", ids: "a,b" }, context), "list");
		const before = [facade.rows.value, facade.list.value, chained.rows.value, chained.list.value];
		await host.reload([plugins.store, plugins.readers], context);
		await flushed();
		await rename(host, "a", "after removal");
		expect(namesOf(direct.rows.value.rows)).toEqual(["after removal", "Ben"]);
		expect([facade.rows.value, facade.list.value, chained.rows.value, chained.list.value]).toEqual(before);
		expect(failures(errors)).toEqual([]);
		await close();
	});

	it("a more asked while a chain's middle facade restarts is its successor's, read through the successor's path", async () => {
		const store = await memoryStore();
		const errors: HostError[] = [];
		const probe: FacadeProbe = { stores: [], sources: [], readers: [] };
		const host = createHost({ store, onError: (error) => errors.push(error) });
		// A second store of the same rows in the other order: the middle facade's successor re-exposes it.
		const Descending = local("app.descending", {
			version: 1,
			params: {},
			members: { persons: queries(Person, { ofIds: OfIds }), put: method(Person) },
		});
		const descending: Plugin = {
			name: "@test/descending",
			facet: defineFacet((h) =>
				h.serve(Descending, (_, self) => {
					const table = self.table(PersonRows);
					return {
						persons: self.queries(
							table,
							{ map: (row) => ({ id: row.id, name: row.name }) },
							{
								ofIds: ({ ids }: { ids: string[] }) =>
									query(PersonRows)
										.where((r) => inArray(r.id, ids))
										.orderBy((r) => r.id, "desc"),
							},
						),
						put: async (row, ctx) => {
							await self.tx(async (tx) => tx.put(table, row), ctx);
							return null;
						},
					};
				}),
			),
		};
		const [opening, open] = [Promise.withResolvers<void>(), Promise.withResolvers<void>()];
		// The middle facade: over the store, or (its successor) over the descending store, held while it opens.
		const middle = (successor: boolean): Plugin => ({
			name: "@test/middle",
			facet: defineFacet((h) =>
				h.serve(People, (_, self) => {
					if (!successor) return { persons: self.get(PersonStore, {}).persons };
					self.open(
						async () => {
							opening.resolve();
							await open.promise;
							return null;
						},
						async () => {},
					);
					return { persons: self.get(Descending, {}).persons };
				}),
			),
		});
		const outer: Plugin = {
			name: "@test/outer",
			facet: defineFacet((h) => h.serve(Directory, (_, self) => ({ names: self.get(People, {}).persons }))),
		};
		const source = personStore(probe);
		const reader = readers(probe);
		await host.load([source, descending, middle(false), outer, reader], context);
		const owner = await host.get(PersonStore, {}, context);
		const other = await host.get(Descending, {}, context);
		for (const id of ["a", "b", "c"]) {
			await owner.put({ id, name: id }, context);
			await other.put({ id, name: id }, context);
		}
		const screen = await following(await host.get(Names, { via: "directory", ids: "a,b,c" }, context), "list");
		const reloading = host.reload([source, descending, middle(true), outer, reader], context);
		await opening.promise;
		// No People instance serves: the old one is sealed, its successor opens. The store is live all along.
		const joining = host.get(Names, { via: "directory", ids: "a,c" }, context).then((ref) => following(ref, "list"));
		let done = false;
		const more = screen.more(context).then(() => {
			done = true;
		});
		await flushed();
		await delivered();
		const whileOpening = [done, namesOf(screen.list.value.rows)];
		open.resolve();
		await reloading;
		await more;
		expect(whileOpening).toEqual([false, ["a"]]);
		// The successor's first page and the page asked in the gap, in its order; the joining reader reads it too.
		expect(namesOf(screen.list.value.rows)).toEqual(["c", "b"]);
		expect(namesOf((await joining).rows.value.rows)).toEqual(["c", "a"]);
		expect(failures(errors)).toEqual([]);
		await host.close(context);
		await store.close(context);
	});

	it("answers a more with null at once on a list paused in its facade's gap, the waiting one too: then a first page (D3)", async () => {
		const store = await memoryStore();
		const host = createHost({ store, onError() {} });
		const probe: FacadeProbe = { stores: [], sources: [], readers: [] };
		const owner = personStore(probe);
		const screens = readers(probe);
		const opening = Promise.withResolvers<void>();
		const gate = Promise.withResolvers<void>();
		// The facade's successor waits in its open: the list's path stops serving (D115), a gap.
		const facade = (held: boolean): Plugin => ({
			name: "@test/people",
			facet: defineFacet((h) =>
				h.serve(People, (_params, self) => {
					if (held) {
						self.open(
							async () => {
								opening.resolve();
								await gate.promise;
								return null;
							},
							() => {},
						);
					}
					return { persons: self.get(PersonStore, {}).persons };
				}),
			),
		});
		let reload: Promise<unknown> | undefined;
		try {
			await host.load([owner, facade(false), screens], context);
			const people = await host.get(PersonStore, {}, context);
			for (const id of ["a", "b", "c"]) await people.put({ id, name: id }, context);
			const names = await host.get(Names, { via: "people", ids: "a,b,c" }, context);
			const watch = await names.list.watch(context);
			await names.more(context);
			expect(namesOf(names.list.value.rows)).toEqual(["a", "b"]);
			reload = host.reload([owner, facade(true), screens], context);
			await opening.promise;
			let waiting: unknown = "waiting";
			const asked = names.more(context).then((answer) => {
				waiting = answer;
			});
			await delivered();
			expect(waiting).toBe("waiting");
			// Nothing follows it any more: a pause, which ends the gap.
			await watch.stop();
			await delivered();
			expect(waiting).toBeNull();
			let later: unknown = "waiting";
			const again = names.more(context).then((answer) => {
				later = answer;
			});
			await delivered();
			expect(later).toBeNull();
			gate.resolve();
			await reload;
			await asked;
			await again;
			const followed = await names.list.watch(context);
			expect(namesOf(followed.value.rows)).toEqual(["a"]);
		} finally {
			gate.resolve();
			await reload;
			await host.close(context);
			await store.close(context);
		}
	});
});

describe("a facade: an attempt that is not its object's instance", () => {
	it("the store restarts while a facade's successor still opens: its readers wait, then read once it is live", async () => {
		const store = await memoryStore();
		const errors: HostError[] = [];
		const probe: FacadeProbe = { stores: [], sources: [], readers: [] };
		const host = createHost({ store, onError: (error) => errors.push(error) });
		let fail = (): void => {};
		const owner = personStore(probe, {
			failing: (each) => {
				fail = each;
			},
		});
		const [opening, open] = [Promise.withResolvers<void>(), Promise.withResolvers<void>()];
		// The facade's successor opens a native after its member check, held until the test lets it go.
		const facade = (successor: boolean): Plugin => ({
			name: "@test/opening",
			facet: defineFacet((h) =>
				h.serve(People, (_, self) => {
					if (successor) {
						self.open(
							async () => {
								opening.resolve();
								await open.promise;
								return null;
							},
							async () => {},
						);
					}
					return { persons: self.get(PersonStore, {}).persons };
				}),
			),
		});
		const reader = readers(probe);
		await host.load([owner, facade(false), reader], context);
		const persons = await host.get(PersonStore, {}, context);
		await persons.put({ id: "a", name: "Anna" }, context);
		const names = await following(await host.get(Names, { via: "people", ids: "a" }, context), "list");
		const calls = changesOf(await names.rows.watch(context));
		const reloading = host.reload([owner, facade(true), reader], context);
		await opening.promise;
		// The store fails and is retried: its successor goes live while the facade's successor still opens.
		fail();
		await flushed();
		persons.retry();
		await host.get(PersonStore, {}, context);
		await flushed();
		await delivered();
		open.resolve();
		await reloading;
		await flushed();
		await delivered();
		await rename(host, "a", "Ada");
		expect(calls.map((call) => (call.kind === "failed" ? String(call.error) : call.kind))).toEqual(["value"]);
		expect(namesOf(names.rows.value.rows)).toEqual(["Ada"]);
		await host.close(context);
		await store.close(context);
	});
});

describe("a facade: a gap with a request waiting (review round 3)", () => {
	it("a store restarting while a facade's successor opens leaves a waiting more for the successor", async () => {
		const store = await memoryStore();
		const probe: FacadeProbe = { stores: [], sources: [], readers: [] };
		const host = createHost({ store, onError: () => {} });
		let fail = (): void => {};
		const owner = personStore(probe, {
			failing: (each) => {
				fail = each;
			},
		});
		const [opening, open] = [Promise.withResolvers<void>(), Promise.withResolvers<void>()];
		const facade = (successor: boolean): Plugin => ({
			name: "@test/opening",
			facet: defineFacet((h) =>
				h.serve(People, (_, self) => {
					if (successor) {
						self.open(
							async () => {
								opening.resolve();
								await open.promise;
								return null;
							},
							async () => {},
						);
					}
					return { persons: self.get(PersonStore, {}).persons };
				}),
			),
		});
		const reader = readers(probe);
		await host.load([owner, facade(false), reader], context);
		const persons = await host.get(PersonStore, {}, context);
		await persons.put({ id: "a", name: "Anna" }, context);
		await persons.put({ id: "b", name: "Ben" }, context);
		const names = await following(await host.get(Names, { via: "people", ids: "a,b" }, context), "list");
		const calls = changesOf(await names.list.watch(context));
		const reloading = host.reload([owner, facade(true), reader], context);
		await opening.promise;
		let settled = false;
		const page = names.more(context).then(
			() => {
				settled = true;
				return "shown";
			},
			(error: Error) => {
				settled = true;
				return error.message;
			},
		);
		fail();
		await flushed();
		persons.retry();
		await host.get(PersonStore, {}, context);
		await flushed();
		await delivered();
		const inGap = [settled, calls.map((call) => call.kind), namesOf(names.list.value.rows)];
		open.resolve();
		await reloading;
		await flushed();
		await delivered();
		expect([inGap, await page, namesOf(names.list.value.rows)]).toEqual([
			[false, [], ["Anna"]],
			"shown",
			["Anna", "Ben"],
		]);
		await host.close(context);
		await store.close(context);
	});
});

describe("a facade: a sealed attempt", () => {
	it("a store's restart while a facade's old attempt tears down tells nobody: the successor's binding tells", async () => {
		const store = await memoryStore();
		const errors: HostError[] = [];
		const probe: FacadeProbe = { stores: [], sources: [], readers: [] };
		const host = createHost({ store, onError: (error) => errors.push(error) });
		const [entered, release] = [Promise.withResolvers<void>(), Promise.withResolvers<void>()];
		const gated = facades(probe, { entered: () => entered.resolve(), release: release.promise });
		const others = readers(probe);
		await host.load([personStore(probe), gated, others], context);
		await (await host.get(PersonStore, {}, context)).put({ id: "a", name: "Anna" }, context);
		const names = await following(await host.get(Names, { via: "people", ids: "a" }, context), "list");
		const calls = changesOf(await names.rows.watch(context));
		// The store and the facade restart in one reload; the facade's old attempt is sealed and waits in its teardown,
		// its reference to the store still bound, while the store's successor goes live.
		const facadeReload = host.reload([personStore(probe), facades(probe), others], context);
		await entered.promise;
		await flushed();
		release.resolve();
		await facadeReload;
		await flushed();
		await delivered();
		await (await host.get(PersonStore, {}, context)).put({ id: "a", name: "Ada" }, context);
		await delivered();
		expect(calls.map((call) => (call.kind === "failed" ? String(call.error) : call.kind))).toEqual(["value"]);
		expect(namesOf(names.rows.value.rows)).toEqual(["Ada"]);
		expect(failures(errors)).toEqual([]);
		await host.close(context);
		await store.close(context);
	});
});

describe("a facade: memory", () => {
	it("a restarted facade's attempt is collected with its reference to the store; a released reader with its own", async () => {
		const { host, probe, plugins, close } = await facadeHost();
		const held = await following(await host.get(Names, { via: "people", ids: "a" }, context), "list");
		await host.reload([plugins.store, facades(probe), plugins.readers], context);
		await flushed();
		// The old attempt followed its reference to the store's instances: nothing of it outlives it.
		await expectCollected(probe.sources[0]!);
		held.release();
		await flushed();
		await expectCollected(probe.readers[0]!);
		// With no reader left, the facade keeps nothing of the store's old declaration across the store's restart.
		await host.reload([personStore(probe), plugins.facades, plugins.readers], context);
		await flushed();
		await expectCollected(probe.stores[0]!);
		await close();
	});

	it("a facade's code keeping its ended reference to the store keeps nothing of its old attempt", async () => {
		const store = await memoryStore();
		const host = createHost({ store, onError: () => {} });
		const probe: FacadeProbe = { stores: [], sources: [], readers: [] };
		const attempts: WeakRef<object>[] = [];
		const kept: object[] = [];
		const facade = (): Plugin => ({
			name: "@test/kept",
			facet: defineFacet((h) =>
				h.serve(People, (_, self) => {
					const source = self.get(PersonStore, {});
					attempts.push(new WeakRef(self));
					kept.push(source);
					return { persons: source.persons };
				}),
			),
		});
		const owner = personStore(probe);
		await host.load([owner, facade()], context);
		const people = await host.get(People, {}, context);
		await host.reload([owner, facade()], context);
		await flushed();
		// The old attempt's reference ended (its follow of the store released with the attempt), and is still kept.
		expect((kept[0] as { state: { value: { kind: string } } }).state.value.kind).toBe("ended");
		expect(people.state.value.kind).toBe("live");
		await expectCollected(attempts[0]!);
		await host.close(context);
		await store.close(context);
	});
});

describe("a facade: a retired list (review round 2)", () => {
	it("forgets its windows: a store run computed before the facade's removal adopts into nothing", async () => {
		const { store, host, plugins, close } = await facadeHost();
		const screen = await following(await host.get(Names, { via: "directory", ids: "a,b" }, context), "list");
		const direct = await following(await host.get(Names, { via: "store", ids: "a,b" }, context), "list");
		const owner = await host.get(PersonStore, {}, context);
		// The store's next commit pauses in its step, after the list's run was computed and before its adoption.
		const [entered, release] = [Promise.withResolvers<void>(), Promise.withResolvers<void>()];
		const commit = store.commit.bind(store);
		store.commit = (writes, fence, ctx) => {
			store.commit = commit;
			const pause = {
				order: "write" as const,
				apply: async () => {
					entered.resolve();
					await release.promise;
					return [];
				},
			};
			return commit([...writes, pause], fence, ctx);
		};
		const pending = owner.put({ id: "a", name: "new" }, context);
		await entered.promise;
		await host.reload([plugins.store, plugins.readers], context);
		await flushed();
		release.resolve();
		await pending;
		await delivered();
		expect(namesOf(direct.list.value.rows)).toEqual(["new"]);
		// The removed facade's reader keeps what it showed, its live query and its list alike.
		expect([namesOf(screen.rows.value.rows), namesOf(screen.list.value.rows)]).toEqual([["Anna", "Ben"], ["Anna"]]);
		await close();
	});

	it("keeps nothing of the old store once the facade is removed and the store restarts; its rows stay", async () => {
		const { host, plugins, probe, close } = await facadeHost();
		const screen = await following(await host.get(Names, { via: "directory", ids: "a,b" }, context), "list");
		await host.reload([plugins.store, plugins.readers], context);
		await flushed();
		await host.reload([personStore(probe), plugins.readers], context);
		await flushed();
		await delivered();
		expect(namesOf(screen.list.value.rows)).toEqual(["Anna"]);
		await expectCollected(probe.stores[0]!);
		await close();
	});
});

describe("a facade: a gap in the path is no failure (D125)", () => {
	const Screen = local("app.screen", {
		version: 1,
		params: { via: oneOf("store", "people") },
		members: { list: listOf(Person), more: method(), show: method(str()) },
	});

	/** A screen's list of `ofIds` through `via`, its ids a writable `show` sets (`"bad"`: arguments the schema refuses). */
	const screens: Plugin = {
		name: "@test/screens",
		facet: defineFacet((h) =>
			h.serve(Screen, ({ via }, self) => {
				const ids = self.writable("a,b,c");
				const args = self.derive([ids], ([value]) => ({ ids: value === "bad" ? [1] : value.split(",") }));
				const named =
					via === "store" ? self.get(PersonStore, {}).persons.ofIds : self.get(People, {}).persons.ofIds;
				const list = self.list("l", [[named, args as never]], { first: 1 });
				return {
					list: list.value,
					more: (ctx) => list.more(ctx),
					show: async (value) => {
						ids.set(value);
						return null;
					},
				};
			}),
		),
	};

	/** The facade, its successor held in a native's open until the test lets it go. */
	function facade(opening?: { readonly entered: () => void; readonly release: Promise<void> }): Plugin {
		return {
			name: "@test/gapped",
			facet: defineFacet((h) =>
				h.serve(People, (_, self) => {
					if (opening !== undefined) {
						self.open(
							async () => {
								opening.entered();
								await opening.release;
								return null;
							},
							async () => {},
						);
					}
					return { persons: self.get(PersonStore, {}).persons };
				}),
			),
		};
	}

	/** A host with the store (a, b and c), `plugins` and a screen through `via`, its list's calls watched. */
	async function screenHost(plugins: readonly Plugin[], via: "store" | "people") {
		const store = await memoryStore();
		const errors: HostError[] = [];
		const host = createHost({ store, onError: (error) => errors.push(error) });
		await host.load([...plugins, screens], context);
		const owner = await host.get(PersonStore, {}, context);
		for (const id of ["a", "b", "c"]) await owner.put({ id, name: id }, context);
		const screen = await following(await host.get(Screen, { via }, context), "list");
		const calls = changesOf(await screen.list.watch(context));
		const kinds = () => calls.map((call) => (call.kind === "failed" ? String(call.error) : call.kind));
		const close = async (): Promise<void> => {
			await host.close(context);
			await store.close(context);
		};
		return { host, errors, screen, kinds, close };
	}

	it("arguments changed while the facade's successor opens: the list waits, its more is the successor's", async () => {
		const probe: FacadeProbe = { stores: [], sources: [], readers: [] };
		const source = personStore(probe);
		const { host, errors, screen, kinds, close } = await screenHost([source, facade()], "people");
		const [entered, release] = [Promise.withResolvers<void>(), Promise.withResolvers<void>()];
		const reloading = host.reload(
			[source, facade({ entered: () => entered.resolve(), release: release.promise }), screens],
			context,
		);
		await entered.promise;
		const more = screen.more(context).then(
			() => "shown",
			(error: Error) => error.message,
		);
		await screen.show("b,c", context);
		await delivered();
		const inGap = kinds();
		release.resolve();
		await reloading;
		await delivered();
		expect([inGap, await more, namesOf(screen.list.value.rows)]).toEqual([[], "shown", ["b", "c"]]);
		expect(failures(errors)).toEqual([]);
		await close();
	});

	it("arguments changed while a direct reader's provider restarts with no old attempt serving: it waits too", async () => {
		const probe: FacadeProbe = { stores: [], sources: [], readers: [] };
		const { host, screen, kinds, close } = await screenHost([personStore(probe)], "store");
		const [entered, release] = [Promise.withResolvers<void>(), Promise.withResolvers<void>()];
		const opening = { entered: () => entered.resolve(), release: release.promise };
		const reloading = host.reload([personStore(probe, { opening }), screens], context);
		await entered.promise;
		await screen.show("b,c", context);
		await delivered();
		const inGap = [kinds(), namesOf(screen.list.value.rows)];
		release.resolve();
		await reloading;
		await flushed();
		await delivered();
		expect([inGap, namesOf(screen.list.value.rows)]).toEqual([[[], ["a"]], ["b"]]);
		await close();
	});

	it("an outer facade live before the middle one: its readers wait for the middle's successor", async () => {
		const probe: FacadeProbe = { stores: [], sources: [], readers: [] };
		const store = await memoryStore();
		const errors: HostError[] = [];
		const host = createHost({ store, onError: (error) => errors.push(error) });
		const Middle = local("app.middle", {
			version: 1,
			params: {},
			members: { persons: queries(Person, { ofIds: OfIds }), drain: method() },
		});
		const [draining, drained, middleOpening, middleOpen, outerOpening, outerOpen] = Array.from({ length: 6 }, () =>
			Promise.withResolvers<void>(),
		);
		/** A native whose open waits for `open` once `opening` resolved: a successor's activation held. */
		const held = (self: StoreSelf, opening: PromiseWithResolvers<void>, open: PromiseWithResolvers<void>) =>
			self.open(
				async () => {
					opening.resolve();
					await open.promise;
					return null;
				},
				async () => {},
			);
		const middle = (successor: boolean): Plugin => ({
			name: "@test/middle",
			facet: defineFacet((h) =>
				h.serve(Middle, (_, self) => {
					if (successor) held(self, middleOpening, middleOpen);
					return {
						persons: self.get(PersonStore, {}).persons,
						drain: async () => {
							draining.resolve();
							await drained.promise;
							return null;
						},
					};
				}),
			),
		});
		const outer = (successor: boolean): Plugin => ({
			name: "@test/outer",
			facet: defineFacet((h) =>
				h.serve(Directory, (_, self) => {
					if (successor) held(self, outerOpening, outerOpen);
					return { names: self.get(Middle, {}).persons };
				}),
			),
		});
		const source = personStore(probe);
		const reader = readers(probe);
		await host.load([source, middle(false), outer(false), reader], context);
		const owner = await host.get(PersonStore, {}, context);
		for (const id of ["a", "b", "c"]) await owner.put({ id, name: id }, context);
		const middleRef = await host.get(Middle, {}, context);
		const outerRef = await host.get(Directory, {}, context);
		const screen = await following(await host.get(Names, { via: "directory", ids: "a,b,c" }, context), "list");
		const calls = changesOf(await screen.list.watch(context));
		// The old middle drains a call: the outer's successor passes its dependency check on it, then opens.
		const call = middleRef.drain(context);
		await draining.promise;
		const reload = host.reload([source, middle(true), outer(true), reader], context);
		await outerOpening.promise;
		const more = screen.more(context).then(
			() => "shown",
			(error: Error) => error.message,
		);
		drained.resolve();
		await call;
		await middleOpening.promise;
		// The outer goes live while the middle's successor still opens.
		outerOpen.resolve();
		await flushed();
		await delivered();
		expect([outerRef.state.value.kind, middleRef.state.value.kind]).toEqual(["live", "loading"]);
		const inGap = calls.map((each) => each.kind);
		middleOpen.resolve();
		await reload;
		await flushed();
		await delivered();
		expect([inGap, await more, namesOf(screen.list.value.rows)]).toEqual([[], "shown", ["a", "b"]]);
		expect(failures(errors)).toEqual([]);
		await host.close(context);
		await store.close(context);
	});

	it("a failure after a gap ends it: a more on the failed list without an end rejects at once and asks nothing", async () => {
		const probe: FacadeProbe = { stores: [], sources: [], readers: [] };
		const source = personStore(probe);
		const { host, screen, kinds, close } = await screenHost([source, facade()], "people");
		await screen.show("a", context);
		await delivered();
		expect(screen.list.value.moreAfter).toBe(false);
		const [entered, release] = [Promise.withResolvers<void>(), Promise.withResolvers<void>()];
		const reloading = host.reload(
			[source, facade({ entered: () => entered.resolve(), release: release.promise }), screens],
			context,
		);
		await entered.promise;
		// Arguments the schema refuses, set in the gap: the successor's path fails the list.
		await screen.show("bad", context);
		await delivered();
		release.resolve();
		await reloading;
		await delivered();
		expect(kinds().at(-1)).toContain("expected string");
		let outcome = "pending";
		const page = screen.more(context).then(
			() => {
				outcome = "shown";
			},
			(error: Error) => {
				outcome = error.message;
			},
		);
		await flushed();
		await delivered();
		const whileFailed = outcome;
		await screen.show("b,c", context);
		await delivered();
		await page;
		// It asked nothing: the healed list shows its first page only.
		expect([whileFailed, namesOf(screen.list.value.rows)]).toEqual([
			expect.stringContaining("expected string"),
			["b"],
		]);
		await close();
	});

	it("a builder's own not_ready on a live path is no gap: it fails the list", async () => {
		const probe: FacadeProbe = { stores: [], sources: [], readers: [] };
		const notReady = (message: string) => new ChordError({ code: "not_ready", message });
		const { host, screen, kinds, close } = await screenHost(
			[personStore(probe, { refuses: { id: "pending", error: notReady } }), facade()],
			"people",
		);
		await screen.show("b,pending", context);
		await delivered();
		expect((await host.get(People, {}, context)).state.value.kind).toBe("live");
		expect(kinds()).toEqual([expect.stringContaining('no query for "pending"')]);
		await close();
	});

	it("a provider on the path that failed is no gap: a re-read through it fails the list", async () => {
		const probe: FacadeProbe = { stores: [], sources: [], readers: [] };
		let fail = (): void => {};
		const failing = (each: () => void): void => {
			fail = each;
		};
		const { screen, kinds, close } = await screenHost([personStore(probe, { failing }), facade()], "people");
		// The store fails live (its retry waits out its backoff); the screen reads again through it meanwhile.
		fail();
		await flushed();
		await screen.show("b,c", context);
		await delivered();
		expect(kinds()).toEqual([expect.stringContaining("the runtime failed")]);
		await close();
	});

	it("a provider on the path failed with Chord's own not_ready is no gap: by its state, a re-read fails", async () => {
		const probe: FacadeProbe = { stores: [], sources: [], readers: [] };
		const route = facade();
		const { host, screen, kinds, close } = await screenHost([personStore(probe), route], "people");
		const source = await host.get(PersonStore, {}, context);
		const people = await host.get(People, {}, context);
		// The store's successor fails: its first native reads the second before that one opened.
		await host.reload([personStore(probe, { earlyNative: true }), route, screens], context);
		await flushed();
		await delivered();
		const state = source.state.value;
		if (state.kind !== "failed") throw new Error(`the store is ${state.kind}`);
		expect([state.cause.error.code, people.state.value.kind]).toEqual(["not_ready", "live"]);
		expect(state.cause.error.message).toContain("native #2: not open yet");
		// A page through the facade gets the failure as it is; a re-read of the screen's list fails with it.
		// (`page` throws at once: its provider has no declaration to page.)
		await expect(
			Promise.resolve().then(() => people.persons.ofIds.page({ ids: ["b", "c"] }, 1, context)),
		).rejects.toMatchObject({
			code: "not_ready",
			message: state.cause.error.message,
		});
		await screen.show("b,c", context);
		await delivered();
		expect(kinds()).toEqual([expect.stringContaining(state.cause.error.message)]);
		await close();
	});

	it("arguments the schema refuses, or a builder that throws, on a re-read still fail the list", async () => {
		const probe: FacadeProbe = { stores: [], sources: [], readers: [] };
		const refused = await screenHost([personStore(probe), facade()], "people");
		await refused.screen.show("bad", context);
		await delivered();
		expect(refused.kinds()).toEqual([expect.stringContaining("expected string")]);
		await refused.close();
		const plain = (message: string) => new Error(message);
		const thrown = await screenHost([personStore(probe, { refuses: { id: "d", error: plain } }), facade()], "people");
		await thrown.screen.show("b,d", context);
		await delivered();
		expect(thrown.kinds()).toEqual([expect.stringContaining('no query for "d"')]);
		await thrown.close();
	});
});

describe("a facade: an attempt abandoned before its member check (review round 2)", () => {
	it("a hold released at once installs no follow: nothing keeps its attempt", async () => {
		const store = await memoryStore();
		const host = createHost({ store, onError: () => {} });
		const probe: FacadeProbe = { stores: [], sources: [], readers: [] };
		const Viewed = local("app.viewed", {
			version: 1,
			params: { view: str() },
			members: { persons: queries(Person, { ofIds: OfIds }) },
		});
		const kept: object[] = [];
		const attempts: WeakRef<object>[] = [];
		const viewed: Plugin = {
			name: "@test/viewed",
			facet: defineFacet((h) =>
				h.serve(Viewed, (_, self) => {
					const source = self.get(PersonStore, {});
					kept.push(source);
					attempts.push(new WeakRef(self));
					return { persons: source.persons };
				}),
			),
		};
		await host.load([personStore(probe), viewed], context);
		host.hold(Viewed, { view: "v" }, context).release();
		await flushed();
		await delivered();
		expect(attempts).toHaveLength(1);
		expect((kept[0] as { state: { value: { kind: string } } }).state.value.kind).toBe("ended");
		await expectCollected(attempts[0]!);
		await host.close(context);
		await store.close(context);
	});
});
