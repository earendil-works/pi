// A differential test of lists against the reference model (`list-model.ts`; decision "A list is its query's rows
// through one end", ERNDL-1177): random transactions of two owners (several writes in any order: inserts in front,
// behind and between, moves, renames, deletes, memberships), commit groups (half of them rolled back by one refused
// commit), `more`, switches of the arguments, restarts and big commits (more than four pages' rows in one). After every
// commit's adoption (the frame a holder gets) and after every step the list is compared with the model and with what
// any design promises (a gapless prefix; a loaded row in range stays; a list that shows everything stays whole). Then
// the bugs found in the pages' design, as cases.
//
// LIST_SEEDS=n (default 40), LIST_STEPS=n (default 300), LIST_REPORT=path (JSON lines of the failures per seed).

import { appendFileSync } from "node:fs";
import { isDeepStrictEqual } from "node:util";
import { describe, expect, it } from "vitest";
import { BACKGROUND_CONTEXT as context } from "../../src/context/index.ts";
import { arr, bool, int, local, method, obj, opt, queries, type Static, str } from "../../src/contracts/index.ts";
import { applyImmutable } from "../../src/delta/index.ts";
import { createHost, defineFacet, type Host } from "../../src/host/index.ts";
import { defineColumns } from "../../src/store/column-set.ts";
import { eq } from "../../src/store/expression.ts";
import { query } from "../../src/store/query.ts";
import type { StagedWrite } from "../../src/store/step.ts";
import type { ChordStore } from "../../src/store/store.ts";
import { defineTable } from "../../src/store/table.ts";
import { flushed, holdNextCommit, memoryStore } from "../support.ts";
import { ListModel } from "./list-model.ts";

/** How many pages' rows a big commit brings in (Astra's burst: no cap may cut it). */
const BURST_PAGES = 4;

const SessionColumns = defineColumns("sessions.columns", {
	columns: { id: str(), title: str(), touched: int() },
	key: ["id"],
});
const SessionRows = defineTable("session-rows", {
	version: 1,
	columns: { ...SessionColumns.columns },
	key: ["id"],
	exposes: SessionColumns,
});
const Session = obj({ id: str(), title: str(), touched: int() });
/** One write of the sessions' owner; a transaction is a list of them, applied in its order. */
const SessionWrite = obj({
	put: opt(Session),
	touch: opt(obj({ id: str(), touched: int() })),
	rename: opt(obj({ id: str(), title: str() })),
	drop: opt(str()),
});
const Sessions = local("app.sessions", {
	version: 1,
	params: {},
	members: { tx: method(arr(SessionWrite)), clear: method(int()) },
});

const TeamRows = defineTable("team-rows", {
	version: 1,
	columns: { team: str(), session: str() },
	key: ["team", "session"],
});
const Membership = obj({ team: str(), session: str() });
const Club = local("app.club", {
	version: 1,
	params: {},
	members: {
		teams: queries(Session, { ofTeam: obj({ team: str() }) }),
		tx: method(arr(obj({ add: opt(Membership), remove: opt(Membership) }))),
	},
});
/** A staged write that is refused in its step as a `CHECK` failure: only its commit fails (D4). */
const REFUSED: StagedWrite = {
	order: "write",
	apply: async () => {
		throw new Error("CHECK constraint failed: injected (a refused commit in a group)");
	},
};

const FillRows = defineTable("fill-rows", { version: 1, columns: { id: int() }, key: ["id"] });
/** A third owner: its commit runs first, so the commits that queue behind it form one group. */
const Filler = local("app.filler", { version: 1, params: {}, members: { write: method(int()) } });
const Screen = local("app.screen", {
	version: 1,
	params: { view: str() },
	members: {
		list: obj({ rows: arr(Session), moreAfter: bool() }),
		team: str(),
		more: method(),
		show: method(str()),
	},
});

type Row = { readonly id: string; readonly title: string; readonly touched: number };
type Plugin = { readonly name: string; readonly facet: ReturnType<typeof defineFacet> };

const owners = (): Plugin => ({
	name: "@test/owners",
	facet: defineFacet((h) => {
		h.serve(Sessions, (_, self) => {
			const rows = self.table(SessionRows);
			return {
				tx: async (writes, ctx) => {
					await self.tx(async (tx) => {
						for (const { put, touch, rename, drop } of writes) {
							if (put !== undefined) tx.put(rows, put);
							if (touch !== undefined) tx.update(rows, { id: touch.id }, { touched: touch.touched });
							if (rename !== undefined) tx.update(rows, { id: rename.id }, { title: rename.title });
							if (drop !== undefined) tx.delete(rows, { id: drop });
						}
					}, ctx);
					return null;
				},
				// A bulk write: names no row.
				clear: async (below, ctx) => {
					await self.tx(async (tx) => tx.deleteWhere(rows, (r) => eq(r.touched, below)), ctx);
					return null;
				},
			};
		});
		h.serve(Club, (_, self) => {
			const rows = self.table(TeamRows);
			return {
				teams: self.queries(
					rows,
					{
						map: (_row, session) => ({
							id: session.id as string,
							title: session.title as string,
							touched: session.touched as number,
						}),
						reads: [],
					},
					{
						ofTeam: ({ team }: { team: string }) =>
							query(TeamRows)
								.where((t) => eq(t.team, team))
								.join(SessionColumns, (t) => ({ id: t.session }))
								.orderBy((_t, session) => session.touched, "desc"),
					},
				),
				tx: async (writes, ctx) => {
					await self.tx(async (tx) => {
						for (const { add, remove } of writes) {
							if (remove !== undefined) tx.delete(rows, remove);
							if (add !== undefined) tx.put(rows, add);
						}
					}, ctx);
					return null;
				},
			};
		});
		h.serve(Filler, (_, self) => {
			const rows = self.table(FillRows);
			return {
				write: async (id, ctx) => {
					await self.tx(async (tx) => tx.put(rows, { id }), ctx);
					return null;
				},
			};
		});
	}),
});

const screens = (first: number): Plugin => ({
	name: "@test/screen",
	facet: defineFacet((h) => {
		h.serve(Screen, (_params, self) => {
			const team = self.writable("t");
			const args = self.derive([team], ([shown]) => ({ team: shown }));
			const list = self.list("team", [[self.get(Club, {}).teams.ofTeam, args]], { first });
			return {
				list: list.value,
				team: self.derive([team], ([shown]) => shown),
				more: (ctx) => list.more(ctx),
				show: async (shown) => {
					team.set(shown);
					return null;
				},
			};
		});
	}),
});

/** A small deterministic generator (mulberry32). */
function random(seed: number): { int(below: number): number; chance(p: number): boolean } {
	let state = seed >>> 0;
	const next = (): number => {
		state = (state + 0x6d2b79f5) >>> 0;
		let t = state;
		t = Math.imul(t ^ (t >>> 15), t | 1);
		t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
		return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
	};
	return { int: (below) => Math.floor(next() * below), chance: (p) => next() < p };
}

/** The query's order: newest touch first, ties by id descending (the key in the order's direction). */
const compare = (a: Row, b: Row): number => b.touched - a.touched || (a.id < b.id ? 1 : a.id > b.id ? -1 : 0);
const same = (a: Row, b: Row | undefined): boolean =>
	b !== undefined && a.id === b.id && a.title === b.title && a.touched === b.touched;
const sameRows = (a: readonly Row[], b: readonly Row[]): boolean =>
	a.length === b.length && a.every((row, at) => same(row, b[at]));
const idsOf = (rows: readonly Row[]): string => rows.map((row) => `${row.id}@${row.touched}`).join(" ");

/** What one seed found: per promise, the first steps that broke it. */
type Found = { [promise: string]: string[] };

/** The world of one seed: the host, the truth the commits leave, the model, and the checks. */
async function world(first: number, seedRows: number, found: Found) {
	const store: ChordStore = await memoryStore();
	const host: Host = createHost({
		store,
		onError: (error) => {
			if (process.env.LIST_DEBUG !== undefined)
				console.log(
					"host error",
					probe.label,
					JSON.stringify(error, (_k, v) => (v instanceof Error ? v.message : v)).slice(0, 400),
				);
		},
	});
	const probe = { label: "", frames: true };
	const plugins = { owners: owners(), screens: screens(first) };
	await host.load([plugins.owners, plugins.screens], context);
	const [sessions, club, filler] = [
		await host.get(Sessions, {}, context),
		await host.get(Club, {}, context),
		await host.get(Filler, {}, context),
	];
	const rows = new Map<string, Row>();
	const teams = new Map<string, Set<string>>([
		["t", new Set()],
		["u", new Set()],
	]);
	for (let n = 1; n <= seedRows; n++) rows.set(`s${n}`, { id: `s${n}`, title: `old ${n}`, touched: n });
	// Every session there will ever be is in team "t", every third in "u": a session's put is an insert into the list.
	for (let n = 1; n <= 4000; n++) {
		teams.get("t")!.add(`s${n}`);
		if (n % 3 === 0) teams.get("u")!.add(`s${n}`);
	}
	await sessions.tx(
		[...rows.values()].map((put) => ({ put })),
		context,
	);
	for (const [team, members] of teams) {
		await club.tx(
			[...members].map((session) => ({ add: { team, session } })),
			context,
		);
	}
	let shown = "t";
	const order = (team = shown): Row[] =>
		[...teams.get(team)!].flatMap((id) => (rows.has(id) ? [rows.get(id)!] : [])).sort(compare);
	const screen = await host.get(Screen, { view: "v" }, context);
	const model = new ListModel<Row>(first, compare);
	model.open(order());
	const fail = (promise: string, label: string, detail: string): void => {
		const list = found[promise] ?? [];
		found[promise] = list;
		if (list.length < 3) list.push(`${label}: ${detail}`);
		else if (list.length === 3) list.push("…");
	};
	// What a watcher keeps: the value it acquired with every frame's ops applied. A run that spliced the rows sends its
	// splices' ops (D61), never a diff of the whole value: each frame's ops must make the frame's value of the last, and
	// once settled the replica is the list's value (a listener that stopped, or ops that throw, fail the seed).
	const watch = await screen.list.watch(context);
	let replica: unknown = watch.value;
	watch.start(async (call) => {
		if (call.kind !== "value") return;
		try {
			replica = applyImmutable(replica, call.ops);
		} catch (error) {
			fail("frame.ops", probe.label, `ops ${JSON.stringify(call.ops).slice(0, 300)} threw ${String(error)}`);
			replica = call.value;
			return;
		}
		if (!isDeepStrictEqual(replica, call.value)) {
			fail("frame.ops", probe.label, `ops ${JSON.stringify(call.ops).slice(0, 300)}`);
			replica = call.value;
		}
	});
	/** The value as the holder has it, or why it has none. */
	const value = (): { rows: readonly Row[]; moreAfter: boolean } | string => {
		try {
			return screen.list.value;
		} catch (error) {
			return String(error);
		}
	};
	let before: { rows: readonly Row[]; moreAfter: boolean } = screen.list.value;
	if (!sameRows(before.rows, model.rows) || before.moreAfter !== model.moreAfter) fail("open.model", "open", "");
	/**
	 * Checks the list after a commit or a restart (`kind`: "frame" at its adoption, "settled" after the step) and takes
	 * what it shows as the state before the next one.
	 */
	const check = (kind: string, label: string): void => {
		const now = value();
		const truth = order();
		if (typeof now === "string") {
			fail(`${kind}.failed`, label, now);
			return;
		}
		// What any design promises, from what the holder had and what is true now.
		if (!sameRows(now.rows, truth.slice(0, now.rows.length))) {
			fail(`${kind}.prefix`, label, `[${idsOf(now.rows)}] of [${idsOf(truth.slice(0, now.rows.length + 2))}]`);
		}
		if (!now.moreAfter && now.rows.length !== truth.length) {
			fail(`${kind}.whole`, label, `${now.rows.length} of ${truth.length} rows, moreAfter false`);
		}
		const last = before.rows.at(-1);
		const range = before.moreAfter ? truth.filter((row) => last !== undefined && compare(row, last) <= 0) : truth;
		const had = new Set(before.rows.map((row) => row.id));
		{
			const ids = new Set(now.rows.map((row) => row.id));
			// Rows the holder had and rows that arrived in its range; a commit that brought more than two pages' rows is
			// told apart as `.burst` (where the pages' overflow cut).
			const lost = range.filter((row) => had.has(row.id) && !ids.has(row.id));
			const missing = range.filter((row) => !ids.has(row.id));
			const burst = range.filter((row) => !had.has(row.id)).length > 2 * first ? ".burst" : "";
			const detail = `had [${idsOf(before.rows)}]${before.moreAfter ? " more" : ""}, has [${idsOf(now.rows)}]${now.moreAfter ? " more" : ""}, without [${idsOf(missing)}]`;
			// A row nobody wrote (it is as the holder had it) and the list shows no more: wrong under every rule.
			const unchanged = lost.filter((row) => before.rows.some((old) => same(old, row)));
			if (unchanged.length > 0)
				fail(`${kind}.lost-unwritten${burst}`, label, `${detail}; unwritten: [${idsOf(unchanged)}]`);
			// A bounded list keeps the rows of its range; a list that was whole stays whole.
			if (before.moreAfter && missing.length > 0) fail(`${kind}.kept${burst}`, label, detail);
			else if (!before.moreAfter && lost.length > 0) fail(`${kind}.open.lost${burst}`, label, detail);
			else if (!before.moreAfter && (missing.length > 0 || now.moreAfter))
				fail(`${kind}.open.closed${burst}`, label, detail);
		}
		// Settled, the watcher's replica is the value.
		if (kind === "settled" && !isDeepStrictEqual(replica, now)) {
			fail("settled.replica", label, `replica ${JSON.stringify(replica).slice(0, 200)}`);
			replica = now;
		}
		// The model, exactly.
		if (!sameRows(now.rows, model.rows) || now.moreAfter !== model.moreAfter) {
			fail(
				`${kind}.model`,
				label,
				`[${idsOf(now.rows)}]${now.moreAfter ? " more" : ""}, the model [${idsOf(model.rows)}]${model.moreAfter ? " more" : ""}`,
			);
			model.resync(now.rows, now.moreAfter);
		}
		before = now;
	};
	// From here on: a commit takes what it wrote from `pending` when it is queued, and is checked once adopted.
	const pending: (() => void)[] = [];
	const commit = store.commit.bind(store);
	let groups = 0;
	let last = store.lastSeq;
	store.onCommitted(
		(seq) => {
			if (seq - last > 1) groups++;
			last = seq;
		},
		() => {},
	);
	// `failAt` commits from now one fails in its step (a CHECK refusal: only it fails); in a group the group rolls back
	// and the others apply again alone.
	let failAt = -1;
	store.commit = (writes, fence, ctx) => {
		const wrote = pending.shift();
		const failing = failAt-- === 0;
		const adopt: typeof fence.adopt = (...args) => {
			wrote?.();
			fence.adopt(...args);
			if (!probe.frames) return;
			model.commit(order());
			check("frame", probe.label);
		};
		return commit(failing ? [...writes, REFUSED] : writes, { ...fence, adopt }, ctx);
	};
	const close = async (): Promise<void> => {
		await host.close(context);
		await store.close(context);
	};
	return {
		store,
		host,
		plugins,
		sessions,
		club,
		filler,
		screen,
		rows,
		teams,
		model,
		pending,
		probe,
		order,
		check,
		fail,
		value,
		close,
		groups: () => groups,
		failCommit: (n: number) => {
			failAt = n;
		},
		shown: () => shown,
		show: (team: string) => {
			shown = team;
		},
		taken: (now: { rows: readonly Row[]; moreAfter: boolean }) => {
			before = now;
		},
	};
}

const SEEDS = Number(process.env.LIST_SEEDS ?? 40);
const STEPS = Number(process.env.LIST_STEPS ?? 300);

describe("a list against its model", () => {
	for (let seed = 1; seed <= SEEDS; seed++) {
		it(`seed ${seed}`, async () => {
			const first = 2 + (seed % 4);
			const found: Found = {};
			const w = await world(first, 3 + (seed % 9), found);
			const { sessions, club, filler, screen, rows, teams, model, pending, probe } = w;
			const r = random(seed);
			let [clock, low, made] = [1000, 0, rows.size];
			const settle = async (): Promise<void> => {
				for (let turn = 0; turn < 6; turn++) await flushed();
			};
			/** A session to write: mostly one the list shows, else any that exists. */
			const pick = (): string => {
				const now = w.value();
				const shownIds = typeof now === "string" ? [] : now.rows.map((row) => row.id);
				const from = shownIds.length > 0 && r.chance(0.8) ? shownIds : [...rows.keys()];
				return from[r.int(from.length)] ?? "s1";
			};
			/** A place in the order: in front of every row, behind every row, or among them. */
			const place = (): number => (r.chance(0.4) ? ++clock : r.chance(0.5) ? --low : low + r.int(clock - low));
			/** A transaction of the sessions' owner: `count` writes in a random order. */
			const sessionsTx = (count: number, fresh = 0.35): Promise<unknown> => {
				const writes: Static<typeof SessionWrite>[] = [];
				const effects: (() => void)[] = [];
				for (let n = 0; n < count; n++) {
					const kind = r.int(100);
					if (kind < fresh * 100) {
						const row = { id: `s${++made}`, title: `new ${made}`, touched: place() };
						writes.push({ put: row });
						effects.push(() => rows.set(row.id, row));
					} else if (kind < 60) {
						const [id, touched] = [pick(), place()];
						// A move as a put (the whole row) or as an update of the order column.
						if (r.chance(0.5) && rows.has(id)) {
							const row = { ...rows.get(id)!, touched };
							writes.push({ put: row });
							effects.push(() => rows.set(id, row));
						} else {
							writes.push({ touch: { id, touched } });
							effects.push(() => rows.has(id) && rows.set(id, { ...rows.get(id)!, touched }));
						}
					} else if (kind < 80) {
						const [id, title] = [pick(), `t${++clock}`];
						writes.push({ rename: { id, title } });
						effects.push(() => rows.has(id) && rows.set(id, { ...rows.get(id)!, title }));
					} else {
						const id = pick();
						writes.push({ drop: id });
						effects.push(() => rows.delete(id));
					}
				}
				pending.push(() => {
					for (const effect of effects) effect();
				});
				return sessions.tx(writes, context);
			};
			/** A transaction of the club: sessions leave the shown team and join it. */
			const clubTx = (): Promise<unknown> => {
				const team = r.chance(0.8) ? "t" : "u";
				const writes = Array.from({ length: 1 + r.int(3) }, () => {
					const membership = { team, session: r.chance(0.6) ? pick() : `s${1 + r.int(made + 2)}` };
					return r.chance(0.5) ? { remove: membership } : { add: membership };
				});
				pending.push(() => {
					for (const { add, remove } of writes) {
						if (remove !== undefined) teams.get(team)!.delete(remove.session);
						if (add !== undefined) teams.get(team)!.add(add.session);
					}
				});
				return club.tx(writes, context);
			};
			for (let step = 0; step < STEPS; step++) {
				const kind = r.int(100);
				const label = `step ${step}`;
				if (process.env.LIST_DEBUG !== undefined)
					console.log(
						"before",
						label,
						"kind",
						kind,
						"team",
						screen.team.value,
						w.shown(),
						"state",
						JSON.stringify((screen as unknown as { state: { value: unknown } }).state?.value),
					);
				probe.label = label;
				probe.frames = true;
				if (kind < 40) await sessionsTx(1 + r.int(4));
				else if (kind < 50) await clubTx();
				else if (kind < 70) {
					// A real group: the filler's commit runs alone, the owners' commits behind it in one transaction.
					probe.label = `${label} (group)`;
					pending.push(() => {});
					// Half of the groups roll back: one of the owners' commits is refused in its step.
					const refused = r.chance(0.5);
					if (refused) w.failCommit(1 + r.int(2));
					const fill = filler.write(step, context);
					const commits = r.chance(0.5)
						? [sessionsTx(1 + r.int(3)), clubTx()]
						: r.chance(0.5)
							? [clubTx(), sessionsTx(1 + r.int(3))]
							: [clubTx(), sessionsTx(1 + r.int(2)), clubTx()];
					const settled = await Promise.allSettled([fill, ...commits]);
					if (!refused && settled.some((each) => each.status === "rejected")) w.fail("group.failed", label, "");
					if (refused) w.failCommit(-1);
				} else if (kind < 82) {
					probe.label = `${label} (more)`;
					await screen.more(context);
					await settle();
					model.more(w.order());
					const now = w.value();
					if (typeof now === "string") w.fail("more.failed", label, now);
					else {
						if (!sameRows(now.rows, model.rows) || now.moreAfter !== model.moreAfter) {
							w.fail(
								"more.model",
								label,
								`[${idsOf(now.rows)}]${now.moreAfter ? " more" : ""}, the model [${idsOf(model.rows)}]${model.moreAfter ? " more" : ""}`,
							);
							model.resync(now.rows, now.moreAfter);
						}
						w.taken(now);
					}
					continue;
				} else if (kind < 87) {
					// The arguments change: a first page of the other team.
					probe.label = `${label} (switch)`;
					probe.frames = false;
					const team = w.shown() === "t" ? "u" : "t";
					const had = model.rows.length;
					await screen.show(team, context);
					await settle();
					w.show(team);
					model.open(w.order());
					const now = w.value();
					if (typeof now === "string") w.fail("switch.failed", label, now);
					else {
						// Other arguments: a first page, whatever the list had.
						if (now.rows.length > first) {
							w.fail("switch.cost", label, `${now.rows.length} rows shown, ${had} before, first ${first}`);
						}
						if (!sameRows(now.rows, w.order().slice(0, now.rows.length))) {
							w.fail("switch.prefix", label, `[${idsOf(now.rows)}]`);
						}
						if (!sameRows(now.rows, model.rows) || now.moreAfter !== model.moreAfter) {
							w.fail("switch.model", label, `${now.rows.length} rows, the model ${model.rows.length}`);
							model.resync(now.rows, now.moreAfter);
						}
						w.taken(now);
					}
					continue;
				} else if (kind < 93) {
					// A restart: the owners', the screen's, or both at once. Nothing was written: nothing may change.
					probe.label = `${label} (restart)`;
					probe.frames = false;
					const which = r.int(3);
					// The screen's successor shows team "t" (its factory's start). With bookmarks of other arguments today's
					// code may stay `loading` (the repro below), so the random run restarts with the arguments it had.
					if (which !== 0 && w.shown() !== "t") {
						await screen.show("t", context);
						await settle();
						w.show("t");
						model.open(w.order());
						const now = w.value();
						if (typeof now !== "string") {
							model.resync(now.rows, now.moreAfter);
							w.taken(now);
						}
					}
					if (which !== 1) w.plugins.owners = owners();
					if (which !== 0) w.plugins.screens = screens(first);
					await w.host.reload([w.plugins.owners, w.plugins.screens], context);
					// The screen's successor goes live once its list read every page again.
					for (let turn = 0; turn < 200 && (turn < 6 || screen.state.value.kind !== "live"); turn++)
						await flushed();
					if (screen.state.value.kind !== "live")
						throw new Error(`the screen is ${screen.state.value.kind} at ${label}`);
					// The screen's new attempt shows team "t" again: other arguments are a first page, as a switch.
					if (screen.team.value !== w.shown()) {
						w.show(screen.team.value);
						model.open(w.order());
					} else model.commit(w.order());
					const now = w.value();
					if (typeof now === "string") w.fail("restart.failed", label, now);
					else {
						if (!sameRows(now.rows, model.rows) || now.moreAfter !== model.moreAfter) {
							w.fail(
								"restart.model",
								label,
								`[${idsOf(now.rows)}]${now.moreAfter ? " more" : ""}, the model [${idsOf(model.rows)}]${model.moreAfter ? " more" : ""}`,
							);
							model.resync(now.rows, now.moreAfter);
						}
						w.taken(now);
					}
					continue;
				} else if (kind < 95) {
					// A big commit: more than four pages' rows in one (no cap: every one is in its frame).
					probe.label = `${label} (big commit)`;
					await sessionsTx(BURST_PAGES * first + 1 + r.int(2 * first), 1);
				} else if (kind < 97) {
					// A run that fails (round 2, Fable S4): the list fails, the next commit heals it through its end, no
					// loaded row leaves and no request is lost.
					probe.label = `${label} (failed run)`;
					probe.frames = false;
					const [read] = [...(w.store.reads.on("app.club:team-rows") ?? [])];
					if (read === undefined) throw new Error(`no window at ${label}`);
					const follow = read.refresh.bind(read);
					read.refresh = async () => {
						read.refresh = follow;
						return { kind: "failed", error: new Error("a failed run") };
					};
					await sessionsTx(1 + r.int(2));
					await settle();
					read.refresh = follow;
					if (typeof w.value() !== "string") w.fail("failed-run.shown", label, "the list did not fail");
					// The healing commit, checked as any.
					probe.label = `${label} (healed)`;
					probe.frames = true;
					await sessionsTx(1);
				} else if (kind < 99) {
					// A `more` asked while a commit that followed its writes is held before it commits (round 2, Fable S4,
					// Opus S2): the commit's frame, then the page.
					probe.label = `${label} (more beside a commit)`;
					const held = holdNextCommit(w.store);
					const committed = sessionsTx(1 + r.int(2));
					await held.entered;
					const more = screen.more(context);
					await flushed();
					held.release();
					await Promise.all([committed, more]);
					await settle();
					model.more(w.order());
					const now = w.value();
					if (typeof now === "string") w.fail("more-beside.failed", label, now);
					else {
						if (!sameRows(now.rows, model.rows) || now.moreAfter !== model.moreAfter) {
							w.fail(
								"more-beside.model",
								label,
								`[${idsOf(now.rows)}]${now.moreAfter ? " more" : ""}, the model [${idsOf(model.rows)}]${model.moreAfter ? " more" : ""}`,
							);
							model.resync(now.rows, now.moreAfter);
						}
						w.taken(now);
					}
					continue;
				} else {
					// A bulk write: it names no row.
					probe.label = `${label} (bulk)`;
					const below = [...rows.values()][r.int(rows.size)]?.touched ?? 0;
					pending.push(() => {
						for (const [id, row] of rows) if (row.touched === below) rows.delete(id);
					});
					await sessions.clear(below, context);
				}
				probe.frames = false;
				await settle();
				if (process.env.LIST_DEBUG !== undefined && screen.team.value !== w.shown())
					console.log("team", probe.label, screen.team.value, w.shown());
				if (pending.length > 0) throw new Error(`the harness lost a commit at ${probe.label}`);
				w.check("settled", probe.label);
			}
			const groups = w.groups();
			await w.close();
			if (process.env.LIST_REPORT !== undefined) {
				appendFileSync(process.env.LIST_REPORT, `${JSON.stringify({ seed, first, groups, found })}\n`);
			}
			expect(found).toEqual({});
		}, 120_000);
	}
});

/** The bugs found so far, each as one case (ERNDL-1177; round 1: Astra, Opus; this test's restart). */
describe("the bugs found so far", () => {
	const settle = async (): Promise<void> => {
		for (let turn = 0; turn < 20; turn++) await flushed();
	};
	const put = (n: number, touched: number) => ({ put: { id: `s${n}`, title: `s${n}`, touched } });
	const shownOf = (w: Awaited<ReturnType<typeof world>>): [string, boolean] => {
		const now = w.screen.list.value;
		return [now.rows.map((row) => row.id).join(" "), now.moreAfter];
	};

	// Round 2 (M3, Opus): a step that fails in a group; the next step of the same transaction heals the window through
	// its end (the failed step's run is no place to start from, and no reason for a first page).
	it("a failed step in a commit group: the next step of the group heals through the end", async () => {
		const w = await world(2, 6, {});
		await w.screen.more(context);
		await settle();
		expect(shownOf(w)).toEqual(["s6 s5 s4 s3", true]);
		const [read] = [...(w.store.reads.on("app.club:team-rows") ?? [])];
		const follow = read!.refresh.bind(read);
		read!.refresh = async () => {
			read!.refresh = follow;
			return { kind: "failed", error: new Error("a failed step") };
		};
		const frames: unknown[] = [];
		const commit = w.store.commit;
		w.store.commit = (writes, fence, ctx) =>
			commit(
				writes,
				{
					...fence,
					adopt: (...args) => {
						fence.adopt(...args);
						try {
							frames.push(shownOf(w));
						} catch {
							frames.push("failed");
						}
					},
				},
				ctx,
			);
		w.probe.frames = false;
		// One group: the sessions' owner touches s4 (its step's run fails), the club takes s5 out.
		await Promise.all([
			w.filler.write(1, context),
			w.sessions.tx([{ touch: { id: "s4", touched: 100 } }], context),
			w.club.tx([{ remove: { team: "t", session: "s5" } }], context),
		]);
		await settle();
		expect(frames).toEqual([["s6 s5 s4 s3", true], "failed", ["s4 s6 s3", true]]);
		await w.close();
	});

	it("ERNDL-1177: rows in front of an exactly full first page; no loaded row leaves", async () => {
		const w = await world(3, 3, {});
		await w.sessions.tx([put(10, 10), put(11, 11), put(12, 12), put(13, 13)], context);
		await settle();
		expect(shownOf(w)).toEqual(["s13 s12 s11 s10 s3 s2 s1", false]);
		await w.close();
	});

	it("Astra 1: two writes of one transaction, in either order, give the same list", async () => {
		const outcomes: unknown[] = [];
		for (const reversed of [false, true]) {
			const w = await world(3, 3, {});
			await w.sessions.tx([put(4, 4), put(5, 5), put(6, 6), put(7, 7)], context);
			await w.sessions.tx([{ drop: "s4" }], context);
			await w.sessions.tx([{ drop: "s3" }], context);
			await settle();
			expect(shownOf(w)).toEqual(["s7 s6 s5 s2 s1", false]);
			// One transaction: s2 moves behind everything, s99 arrives behind s1.
			const writes = [put(2, -1), put(99, 0)];
			await w.sessions.tx(reversed ? writes.toReversed() : writes, context);
			await settle();
			outcomes.push(shownOf(w));
			await w.close();
		}
		expect(outcomes).toEqual([
			["s7 s6 s5 s1 s99 s2", false],
			["s7 s6 s5 s1 s99 s2", false],
		]);
	});

	it("Astra 2: a commit group publishes no frame without a row that did not change", async () => {
		const found: Found = {};
		const w = await world(2, 1, found);
		w.pending.push(() => {});
		await w.club.tx([{ remove: { team: "t", session: "s50" } }], context);
		w.pending.push(() => {});
		await w.sessions.tx([put(50, -10)], context);
		await settle();
		expect(shownOf(w)).toEqual(["s1", false]);
		const frames: unknown[] = [];
		const commit = w.store.commit;
		w.store.commit = (writes, fence, ctx) =>
			commit(
				writes,
				{
					...fence,
					adopt: (...args) => {
						fence.adopt(...args);
						frames.push(shownOf(w));
					},
				},
				ctx,
			);
		// One group: the club takes s50 in (behind s1); the sessions' owner puts s51 and s52 between them.
		w.probe.frames = false;
		await Promise.all([
			w.filler.write(1, context),
			w.club.tx([{ add: { team: "t", session: "s50" } }], context),
			w.sessions.tx([put(51, -2), put(52, -1)], context),
		]);
		await settle();
		expect(frames.slice(1)).toEqual([
			["s1 s50", false],
			["s1 s52 s51 s50", false],
		]);
		await w.close();
	});

	it("Opus M1: a switch of the arguments reads a first page, not every row in front of the old bookmark", async () => {
		const w = await world(5, 2, {});
		await w.sessions.tx(
			Array.from({ length: 300 }, (_, n) => put(3 * (n + 1), 100 + n)),
			context,
		);
		await settle();
		await w.screen.show("u", context);
		for (let turn = 0; turn < 200; turn++) await flushed();
		const reads = w.store.reads.on("app.club:team-rows")?.size;
		expect([w.screen.list.value.rows.length, w.screen.list.value.moreAfter, reads]).toEqual([5, true, 1]);
		await w.close();
	});

	// Round 2 (Astra 2): a `more` while the joined table is held loaded nothing (its load returned at once) and the
	// request went with the registration the table's readiness replaced.
	it("Astra M2: a more while a joined table is held waits, and its page arrives once the table is ready", async () => {
		const w = await world(2, 6, {});
		w.probe.frames = false;
		w.store.reads.hold("app.sessions:session-rows");
		let settled = false;
		const more = w.screen.more(context).then(() => {
			settled = true;
		});
		await settle();
		const early = settled;
		w.store.reads.ready("app.sessions:session-rows");
		await more;
		await settle();
		expect([early, shownOf(w)]).toEqual([false, ["s6 s5 s4 s3", true]]);
		await w.close();
	});

	it("a restart whose successor has other arguments goes live", async () => {
		const w = await world(2, 60, {});
		const { screen } = w;
		await screen.show("u", context);
		await settle();
		for (let n = 0; n < 40 && screen.list.value.moreAfter; n++) await screen.more(context);
		for (let n = 61; n <= 120; n++) await w.sessions.tx([put(n, 1000 + n)], context);
		await settle();
		// The screen's new attempt shows team "t": three times the rows between two of team "u"'s bookmarks.
		w.plugins.owners = owners();
		w.plugins.screens = screens(2);
		// Watched from before the reload (it resolves before the restarted screen is live): the successor goes live; a
		// screen left `loading` fails the test by its timeout.
		const state = await screen.state.watch(context);
		const live = new Promise<void>((resolve) =>
			state.start(async (call) => {
				if (call.kind === "value" && call.value.kind === "live") resolve();
			}),
		);
		await w.host.reload([w.plugins.owners, w.plugins.screens], context);
		await live;
		state.stop();
		expect(screen.state.value.kind).toBe("live");
		await w.close();
	});

	// Round 9 (Astra M1): a commit queued before a `more` ran the window and took its request, reading the page before a
	// later commit (the membership removal), which then left the page a row short (D77: the page is read after both).
	for (const split of [false, true]) {
		it(`a page asked after two queued commits (${split ? "two groups" : "one group"}) is read after both`, async () => {
			const w = await world(2, 8, {});
			w.probe.frames = false;
			const hold = w.store.export(context);
			const shown = () => w.screen.list.value.rows.map((row) => row.id);
			try {
				await hold.next();
				expect(shown()).toEqual(["s8", "s7"]);
				// Two owners of the joined tables: a rename of a shown row, then a membership removed behind the end.
				let queued = commitQueued(w.store);
				const edit = w.sessions.tx([{ rename: { id: "s8", title: "new title" } }], context);
				await queued;
				if (split) void w.store.setOutbox(true, context);
				queued = commitQueued(w.store);
				const remove = w.club.tx([{ remove: { team: "t", session: "s6" } }], context);
				await queued;
				const more = w.screen.more(context);
				await flushed();
				await hold.return?.(undefined);
				await Promise.all([edit, remove, more]);
				expect(shown()).toEqual(["s8", "s7", "s5", "s4"]);
			} finally {
				await hold.return?.(undefined);
				await w.close();
			}
		});
	}
});

/** Resolves once `store` queued its next commit. */
function commitQueued(store: ChordStore): Promise<void> {
	const commit = store.commit.bind(store);
	const queued = Promise.withResolvers<void>();
	store.commit = (...args) => {
		store.commit = commit;
		const committed = commit(...args);
		queued.resolve();
		return committed;
	};
	return queued.promise;
}
