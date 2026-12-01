// The World's views (`world-views.ts`, `world-view.ts`; target §14, "Views"), against two oracles: after every one of
// hundreds of random commits of every kind (a session made or removed, people put in and taken out, hides, a workspace
// made private, facts and summaries for one session or many at once, what no view reads, marks, group memberships,
// renames, a board linked or an owner's tick withheld, the screen's `since` and `keep` moved), every open view's rows
// equal a view built afresh over the same caches by a fresh World (nothing memoized) and are the current records, and
// the lines a view without `where` holds are those the reference model (`reference.ts`, reading the store's file) lets
// its viewer into. Then counted cases: a fact asks only the views that can hold its row, a mark only its person's; a
// chain of commits with no event between them leaves no view stale; a comparison decorates and allocates nothing (one
// row changed: three orders computed, no mark read from the cache); a mass change settles in one pass, a small one row
// by row; a row not migrated shows no summary; views opened and closed leave nothing held.

import assert from "node:assert/strict";
import { describe, it, type TestContext } from "node:test";
import { bool, defineMark, defineSummary, defineWorkspace, eq, int, obj, opt, type Tx } from "@earendil-works/p4/v1";
import { collected } from "../../../test/until.ts";
import { Plain, WorkspaceContractKind } from "../workspace.ts";
import { isLink, type Ref, type View } from "../world-view.ts";
import type { ViewSpec } from "../world-view-spec.ts";
import { Board } from "./kinds.ts";
import { kindTicksOf, ownFrom, readEverything } from "./reference.ts";
import { probe, probeKinds } from "./world-probe.ts";

const Session = defineWorkspace("test.view-session", {
	leaf: true,
	makers: "anyone",
	input: obj({}),
	summary: defineSummary({ version: 1, schema: obj({ answeredAt: opt(int()) }), fields: ["answeredAt"] }),
});
const Pinned = defineMark("test.pinned", bool(), false);
const ReadAt = defineMark("test.read-at", int(), 0);
const KINDS = probeKinds([Session], [Pinned, ReadAt]);
const REFERENCE_KINDS = kindTicksOf([WorkspaceContractKind]);

/** A small seeded random number generator (mulberry32). */
function seeded(seed: number): () => number {
	let a = seed >>> 0;
	return () => {
		a = (a + 0x6d2b79f5) >>> 0;
		let t = a;
		t = Math.imul(t ^ (t >>> 15), t | 1);
		t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
		return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
	};
}

const PERSONS = ["ada", "bo", "cy", "owner"];
const PROJECTS = ["p0", "p1", "p2", "p3"];

/** The sidebar's relevant sessions right in `under`, pinned first, then newest. */
function relevant(person: string, under: string, since: number, keep: string[]): ViewSpec {
	return {
		viewer: { kind: "person", person },
		of: { kind: "kinds", kinds: [Session.name] },
		under,
		depth: "here",
		where: {
			op: "or",
			of: [
				{ op: "since", field: "touchedAt" },
				{ op: "attention", values: ["working", "needs-you", "failed"] },
				{ op: "mine", mark: Pinned.name, value: true },
				{ op: "before", mark: ReadAt.name, field: "touchedAt" },
				{ op: "kept" },
			],
		},
		sort: [
			{ by: "mark", mark: Pinned.name, dir: "desc" },
			{ by: "touchedAt", dir: "desc" },
		],
		since,
		keep,
	};
}

/** Every view the run keeps open, by id. */
function specs(since: number): Map<string, ViewSpec> {
	const all = new Map<string, ViewSpec>();
	for (const person of PERSONS) {
		all.set(`sidebar-${person}`, relevant(person, "coding", since, ["s0"]));
		all.set(`project-${person}`, relevant(person, "p1", since, []));
		all.set(`projects-${person}`, {
			viewer: { kind: "person", person },
			of: { kind: "kinds", kinds: [Plain.name] },
			under: "coding",
			depth: "here",
			sort: [{ by: "name", dir: "asc" }],
		});
		all.set(`newest-${person}`, {
			viewer: { kind: "person", person },
			of: { kind: "kinds", kinds: [Session.name] },
			under: "pi",
			depth: "below",
			sort: [
				{ by: "summary", field: "answeredAt", dir: "desc" },
				{ by: "touchedAt", dir: "desc" },
			],
		});
	}
	all.set("team-newest", {
		viewer: { kind: "group", group: "team" },
		of: { kind: "kinds", kinds: [Session.name] },
		under: "pi",
		depth: "everything",
		sort: [{ by: "touchedAt", dir: "desc" }],
	});
	all.set("everything", {
		viewer: { kind: "person", person: "owner" },
		of: { kind: "all" },
		under: "pi",
		depth: "below",
		group: "where",
		sort: [{ by: "name", dir: "asc" }],
	});
	return all;
}

/** The key of a row a view holds. */
const keyOfRef = (ref: Ref) => (isLink(ref) ? `${ref.thing}@${ref.workspace}` : ref.workspace);

/** A world: Pi › Coding › four projects, four persons (one the owner), the team group (Ada, Bo) put into Coding. */
async function setUp(t: TestContext, kinds = KINDS) {
	const p = await probe(t, kinds);
	const { write, put, tables } = p;
	await write((tx) => {
		put.line(tx, "pi");
		put.line(tx, "coding", "pi");
		for (const project of PROJECTS) put.line(tx, project, "coding");
		for (const person of PERSONS) {
			tx.put(tables.persons, {
				person,
				name: person,
				owner: person === "owner" ? 1 : 0,
				madeBy: { kind: "plugin", plugin: "test" },
				madeByKey: "plugin/test",
			});
		}
		tx.put(tables.groups, {
			group: "team",
			name: "Team",
			managedBy: { kind: "people" },
			managedByKey: "people",
			outside: false,
		});
		for (const person of ["ada", "bo"])
			tx.put(tables.groupMembers, { group: "team", person, source: { kind: "manual" }, sourceKey: "manual" });
		put.member(tx, "coding", { kind: "group", group: "team" });
		put.member(tx, "pi", { kind: "person", person: "cy" });
	});
	return p;
}

describe("the views against a fresh build and the reference", () => {
	for (const seed of [1, 2, 3]) {
		it(`random commits leave every view equal to one built afresh, seed ${seed}`, async (t) => {
			const { world, write, put, tables, fresh, file, owner, caches } = await setUp(t);
			// A view holds the cached records themselves, current: never one a commit replaced.
			const current = (ref: Ref) =>
				isLink(ref)
					? caches.links.get({ workspace: ref.workspace, thing: ref.thing }) === ref
					: caches.workspaces.get({ workspace: ref.workspace }) === ref;
			const random = seeded(seed);
			const pick = <T>(list: readonly T[]): T => list[Math.floor(random() * list.length)]!;
			const chance = (p: number) => random() < p;
			let now = 1000;
			let since = 0;
			const sessions: string[] = [];
			const boards: { thing: string; at: string }[] = [];
			const open = new Map<string, View>();
			for (const [id, spec] of specs(since)) open.set(id, world.views.open(id, spec));
			const containers = ["coding", ...PROJECTS];
			const party = () =>
				chance(0.3)
					? ({ kind: "group", group: "team" } as const)
					: ({ kind: "person", person: pick(PERSONS) } as const);
			const commits: (() => Promise<unknown>)[] = [
				// A session made, with its maker put in (private: only them, else people from above too).
				() => {
					const session = `s${sessions.length}`;
					sessions.push(session);
					const maker = pick(PERSONS);
					return write((tx) => {
						put.line(tx, session, pick(containers), { kind: Session.name, showsPeople: chance(0.5) });
						put.member(tx, session, { kind: "person", person: maker });
						now += 10;
						tx.update(
							tables.workspaces,
							{ workspace: session },
							{ touchedAt: now, attention: pick(["none", "working"]) },
						);
					});
				},
				// Activity, attention, a summary: for one session, or for many in one commit (a settle in one pass).
				() => {
					if (sessions.length === 0) return Promise.resolve();
					const touched = chance(0.2) ? sessions.filter(() => chance(0.6)) : [pick(sessions)];
					return write((tx) => {
						for (const session of touched) {
							now += 10;
							tx.update(
								tables.workspaces,
								{ workspace: session },
								{
									touchedAt: now,
									attention: pick(["none", "working", "needs-you", "failed"]),
									...(chance(0.5) ? { summary: { answeredAt: now }, summaryVersion: 1 } : {}),
								},
							);
						}
					});
				},
				// What no view reads or shows changed (a line's view, its maker's key): the new record swapped in.
				() =>
					write((tx) =>
						tx.update(
							tables.workspaces,
							{ workspace: chance(0.7) && sessions.length > 0 ? pick(sessions) : pick(containers) },
							{ view: `v${Math.floor(random() * 5)}`, madeByKey: `plugin/${pick(["a", "b"])}` },
						),
					),
				// Someone put in or taken out at a session or a container.
				() => {
					const at = chance(0.6) && sessions.length > 0 ? pick(sessions) : pick(containers);
					const who = party();
					return write((tx: Tx) => {
						if (chance(0.4))
							tx.delete(tables.workspaceMembers, {
								workspace: at,
								partyKey: who.kind === "group" ? "group/team" : `person/${who.person}`,
							});
						else put.member(tx, at, who);
					});
				},
				// A person hidden, shown, or the switch cleared, at a container.
				() => {
					const at = pick(containers);
					const person = `person/${pick(PERSONS)}`;
					return write((tx) => {
						if (chance(0.3)) tx.delete(tables.switches, { workspace: at, itemKey: person });
						else
							tx.put(tables.switches, {
								workspace: at,
								itemKey: person,
								item: { kind: "party", party: { kind: "person", person: person.slice(7) } },
								shown: chance(0.5),
							});
					});
				},
				// A workspace made private or shared again.
				() =>
					write((tx) =>
						tx.update(
							tables.workspaces,
							{ workspace: chance(0.5) && sessions.length > 0 ? pick(sessions) : pick(containers) },
							{ showsPeople: chance(0.5) },
						),
					),
				// A mark set or cleared.
				() => {
					if (sessions.length === 0) return Promise.resolve();
					const [person, row] = [pick(PERSONS), pick(sessions)];
					const mark = chance(0.5) ? Pinned.name : ReadAt.name;
					return write((tx) => {
						if (chance(0.3)) tx.delete(tables.marks, { person, row, mark });
						else
							tx.put(tables.marks, {
								person,
								row,
								mark,
								value: mark === Pinned.name ? true : now - Math.floor(random() * 50),
							});
					});
				},
				// A group membership.
				() => {
					const person = pick(PERSONS);
					return write((tx) => {
						if (chance(0.5)) tx.delete(tables.groupMembers, { group: "team", person, sourceKey: "manual" });
						else
							tx.put(tables.groupMembers, {
								group: "team",
								person,
								source: { kind: "manual" },
								sourceKey: "manual",
							});
					});
				},
				// A rename (a container's changes `where`).
				() =>
					write((tx) =>
						tx.update(
							tables.workspaces,
							{ workspace: chance(0.5) && sessions.length > 0 ? pick(sessions) : pick(PROJECTS) },
							{ name: `n${Math.floor(random() * 100)}` },
						),
					),
				// A session removed.
				() => {
					if (sessions.length === 0) return Promise.resolve();
					const session = pick(sessions);
					return write((tx) => {
						tx.delete(tables.workspaces, { workspace: session });
						tx.deleteWhere(tables.workspaceMembers, (m) => eq(m.workspace, session));
					});
				},
				// A board linked; an owner's tick withheld or given back at a link.
				() => {
					if (boards.length > 0 && chance(0.5)) {
						const { thing, at } = pick(boards);
						const key = {
							workspace: at,
							thing,
							partyKey: "person/owner",
							tick: pick(["read", "write", "draw", "moderate", "look"]),
							sourceKey: "manual",
						};
						return write((tx) => {
							if (chance(0.4)) tx.delete(tables.ticks, key);
							else
								tx.put(tables.ticks, {
									...key,
									kind: Board.name,
									party: { kind: "person", person: "owner" },
									gives: false,
									version: Board.contract.version,
									source: { kind: "manual" },
								});
						});
					}
					const board = { thing: `b${boards.length}`, at: pick(containers) };
					boards.push(board);
					return write((tx) => put.board(tx, board.thing, board.at));
				},
				// The screen moves `since` on, and what it keeps open.
				async () => {
					since = now - 30 - Math.floor(random() * 30);
					for (const view of open.values()) if (view.spec.since !== undefined) world.views.moveSince(view, since);
					if (sessions.length > 0)
						for (const view of open.values())
							if (view.spec.keep !== undefined) world.views.keepOpen(view, [pick(sessions)]);
				},
			];
			// The commits made, by their place in `commits`: a failure names them, to replay.
			const made: number[] = [];
			for (let step = 0; step < 250; step++) {
				const which = Math.floor(random() * commits.length);
				made.push(which);
				await commits[which]!();
				await world.views.idle();
				const other = fresh();
				try {
					const all = readEverything(file, owner);
					for (const [id, view] of open) {
						const built = other.views.open(id, { ...view.spec, since: view.since, keep: [...view.keep] });
						assert.deepEqual(
							view.rows.map(keyOfRef),
							built.rows.map(keyOfRef),
							`step ${step}: view ${id} after commits ${made.join()}`,
						);
						assert.ok(view.rows.every(current), `step ${step}: view ${id} holds a replaced record`);
						// Without `where`, a view of lines holds every line of its scope its viewer is let into.
						const viewer = view.spec.viewer;
						if (view.spec.where !== undefined || viewer.kind !== "person" || view.spec.of.kind === "all")
							continue;
						const expected = all.workspaces
							.filter((line) => view.spec.of.kind === "kinds" && view.spec.of.kinds.includes(line.kind))
							.filter((line) => inScope(all.workspaces, line, view.spec))
							.filter(
								(line) =>
									ownFrom(all, REFERENCE_KINDS, [], line.id, { kind: "person", person: viewer.person }) !==
									undefined,
							)
							.map((line) => line.id)
							.sort();
						assert.deepEqual(
							[...view.rows.map(keyOfRef)].sort(),
							expected,
							`step ${step}: view ${id} against the reference`,
						);
					}
				} finally {
					other.close();
				}
			}
			assert.ok(sessions.length > 10, "few sessions were made");
			const held = [...open.values()].reduce((sum, view) => sum + view.rows.length, 0);
			assert.ok(held > 40, `the views held only ${held} rows at the end`);
		});
	}
});

/** Whether reference line `line` is in `spec`'s scope (right in its workspace, or anywhere below it). */
function inScope(
	lines: ReturnType<typeof readEverything>["workspaces"],
	line: { id: string; parent: string },
	spec: ViewSpec,
): boolean {
	if (spec.depth === "here") return line.parent === spec.under;
	for (let at = line.parent; at !== ""; at = lines.find((each) => each.id === at)?.parent ?? "")
		if (at === spec.under) return true;
	return false;
}

describe("what a view's upkeep costs", () => {
	it("an activity report re-checks the row in the views that can hold it only, and a mark only its person's", async (t) => {
		const { world, write, put, tables } = await setUp(t);
		await write((tx) => {
			put.line(tx, "s0", "p1", { kind: Session.name });
			put.member(tx, "s0", { kind: "person", person: "ada" });
		});
		const views = [...specs(0)].map(([id, spec]) => world.views.open(id, spec));
		const told = new Map<View, number>();
		for (const view of views) view.observers.add(() => told.set(view, (told.get(view) ?? 0) + 1));
		await write((tx) => tx.update(tables.workspaces, { workspace: "s0" }, { touchedAt: 5000 }));
		// Only views whose scope holds s0 and that hold it: Ada's project view and newest, the team's and the owner's.
		for (const [view, n] of told)
			assert.ok(n > 0 && (view.spec.under === "p1" || view.spec.depth !== "here"), view.id);
		told.clear();
		await write((tx) => tx.put(tables.marks, { person: "ada", row: "s0", mark: Pinned.name, value: true }));
		assert.deepEqual([...told.keys()].map((view) => view.id).sort(), ["project-ada"]);
		assert.equal(world.views.held().views, views.length);
	});

	it("commits chained with no event between them leave no view stale past the next flush", async (t) => {
		const { world, write, put, tables } = await setUp(t);
		const view = world.views.open("sidebar-ada", relevant("ada", "coding", 0, []));
		await write((tx) => {
			put.line(tx, "s0", "coding", { kind: Session.name });
			put.member(tx, "s0", { kind: "person", person: "ada" });
			tx.update(tables.workspaces, { workspace: "s0" }, { touchedAt: 10 });
		});
		assert.deepEqual(view.rows.map(keyOfRef), ["s0"]);
		// The team taken out of Coding and put back makes Coding's views stale; commits chained on microtasks follow.
		for (let i = 0; i < 20; i++) {
			await write((tx) => tx.delete(tables.workspaceMembers, { workspace: "coding", partyKey: "group/team" }));
			await write((tx) => tx.update(tables.workspaces, { workspace: "s0" }, { touchedAt: 20 + i }));
			assert.equal(view.stale, false, `round ${i}`);
			await write((tx) => put.member(tx, "coding", { kind: "group", group: "team" }));
		}
		assert.deepEqual(view.rows.map(keyOfRef), ["s0"]);
	});

	it("a comparison allocates nothing: a change of one row decorates it alone and reads no mark from the cache", async (t) => {
		const { world, write, put, tables, caches } = await setUp(t);
		const n = 512;
		await write((tx) => {
			for (let i = 0; i < n; i++) {
				put.line(tx, `s${i}`, "p1", { kind: Session.name });
				put.member(tx, `s${i}`, { kind: "person", person: "ada" });
				tx.update(tables.workspaces, { workspace: `s${i}` }, { touchedAt: 100 + i });
				if (i % 3 === 0) tx.put(tables.marks, { person: "ada", row: `s${i}`, mark: Pinned.name, value: true });
			}
		});
		const view = world.views.open("project-ada", relevant("ada", "p1", 0, []));
		assert.equal(view.rows.length, n);
		const { decorated, compared } = view.counts;
		const marks = [t.mock.method(caches.marks, "get"), t.mock.method(caches.marks, "index")];
		await write((tx) => tx.update(tables.workspaces, { workspace: "s7" }, { touchedAt: 10_000 }));
		assert.equal(view.rows[0]!.workspace === "s7" || view.rows.some((ref) => ref.workspace === "s7"), true);
		// Found where it was (one order), its order now compared with that (one), placed anew (one).
		assert.ok(view.counts.decorated - decorated <= 3, `${view.counts.decorated - decorated} decorated`);
		assert.ok(
			view.counts.compared - compared <= 3 * Math.ceil(Math.log2(n + 1)),
			`${view.counts.compared - compared}`,
		);
		assert.deepEqual(
			marks.map((spy) => spy.mock.callCount()),
			[0, 0],
		);
	});

	it("a mass change settles in one pass over the view, a small one row by row (k log2 n against n)", async (t) => {
		const { world, write, put, tables } = await setUp(t);
		const n = 400;
		await write((tx) => {
			for (let i = 0; i < n; i++) {
				put.line(tx, `s${i}`, "p1", { kind: Session.name });
				put.member(tx, `s${i}`, { kind: "person", person: "ada" });
				tx.update(tables.workspaces, { workspace: `s${i}` }, { touchedAt: 100 + i });
			}
		});
		const view = world.views.open("project-ada", relevant("ada", "p1", 0, []));
		// Three touched: 3 * log2(401) < 400, row by row.
		await write((tx) => {
			for (const i of [1, 2, 3]) tx.update(tables.workspaces, { workspace: `s${i}` }, { touchedAt: 5000 + i });
		});
		assert.equal(view.counts.passes, 0);
		// 300 touched (an archive's batch, the team taken out): one pass, about a comparison a row, not 300 searches.
		const { compared } = view.counts;
		await write((tx) => {
			for (let i = 0; i < 300; i++) tx.delete(tables.workspaces, { workspace: `s${i}` });
		});
		assert.equal(view.counts.passes, 1);
		assert.equal(view.rows.length, n - 300);
		assert.ok(view.counts.compared - compared <= n, `${view.counts.compared - compared} comparisons`);
	});

	it("a row not migrated to its kind's summary in use shows none and sorts as missing until it is", async (t) => {
		const inUse = new Map<string, ReturnType<typeof defineSummary> | undefined>();
		const { world, write, put, tables } = await setUp(t, { ...KINDS, inUse });
		const NextSummary = defineSummary({
			version: 2,
			schema: obj({ answeredAt: opt(int()) }),
			fields: ["answeredAt"],
			migrate: (old) => old as never,
		});
		await write((tx) => {
			for (const [id, answeredAt] of [
				["old", 50],
				["new", 10],
			] as const) {
				put.line(tx, id, "p1", { kind: Session.name });
				put.member(tx, id, { kind: "person", person: "ada" });
				tx.update(
					tables.workspaces,
					{ workspace: id },
					{ summary: { answeredAt }, summaryVersion: id === "new" ? 2 : 1 },
				);
			}
		});
		inUse.set(Session.name, NextSummary);
		const view = world.views.open("answered", {
			viewer: { kind: "person", person: "ada" },
			of: { kind: "kinds", kinds: [Session.name] },
			under: "p1",
			depth: "here",
			sort: [{ by: "summary", field: "answeredAt", dir: "desc" }],
		});
		assert.deepEqual(view.rows.map(keyOfRef), ["new", "old"]);
		assert.deepEqual(
			view.rows.map((ref) => view.project(ref).summary),
			[{ answeredAt: 10 }, null],
		);
		await write((tx) => tx.update(tables.workspaces, { workspace: "old" }, { summaryVersion: 2 }));
		assert.deepEqual(view.rows.map(keyOfRef), ["old", "new"]);
	});

	it("views opened and closed leave nothing held: no viewer, party file, mark copy or path name, the views collected", async (t) => {
		const { world, write, put, tables } = await setUp(t);
		await write((tx) => {
			put.line(tx, "s0", "p1", { kind: Session.name });
			put.member(tx, "s0", { kind: "person", person: "ada" });
			tx.put(tables.marks, { person: "ada", row: "s0", mark: Pinned.name, value: true });
		});
		const refs: WeakRef<object>[] = [];
		// Opened and closed in a function of their own: nothing of the test's frame keeps them.
		const round = (n: number) => {
			for (const [id, spec] of specs(0)) refs.push(new WeakRef(world.views.open(`${id}-${n}`, spec)));
			assert.ok(world.views.held().viewers > 0 && world.views.held().marks > 0);
			for (const ref of refs.slice(-specs(0).size)) world.views.close(ref.deref() as View);
			assert.deepEqual(world.views.held(), { views: 0, viewers: 0, parties: 0, marks: 0, paths: 0 });
		};
		for (let n = 0; n < 3; n++) round(n);
		assert.ok(await collected(refs), "a closed view is still held");
	});

	it("an owner's Everything leaves out a thing whose every people tick is withheld from them at its link", async (t) => {
		const { world, write, put, tables } = await setUp(t);
		await write((tx) => put.board(tx, "b", "coding"));
		const view = world.views.open("everything", specs(0).get("everything")!);
		const holds = () => view.rows.some((ref) => isLink(ref) && ref.thing === "b");
		assert.ok(holds());
		const withheld = (tick: string) => ({
			workspace: "coding",
			thing: "b",
			partyKey: "person/owner",
			tick,
			sourceKey: "manual",
		});
		const people = ["read", "write", "draw", "moderate", "look"];
		await write((tx) => {
			for (const tick of people)
				tx.put(tables.ticks, {
					...withheld(tick),
					kind: Board.name,
					party: { kind: "person", person: "owner" },
					gives: false,
					version: Board.contract.version,
					source: { kind: "manual" },
				});
		});
		assert.equal(holds(), false);
		await write((tx) => tx.delete(tables.ticks, withheld("look")));
		assert.ok(holds());
	});
});
