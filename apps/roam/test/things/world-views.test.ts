// The World's views (`world-views.ts`, `world-view.ts`; target §14, "Views"), against two oracles: after every one of
// hundreds of random commits of every kind (a session made or removed, people put in and taken out, hides, a workspace
// made private, facts and summaries for one session or many at once, what no view reads, marks, group memberships, an
// owner flag, an elevation, renames, a board made, moved or removed, a role on one, a project or a session archived and
// restored, moved, removed and what is below it cleared after; a third of the commits several of these at once, mostly
// about one place; some names of an accent alone), every open view's rows equal a view built afresh over the same
// caches by a fresh World (nothing memoized) and are the current records, and the rows a view without `where` holds,
// workspaces and things, are those the reference model (`reference.ts`, reading the store's file) lets its viewer into,
// their places named as it says. The things a person's Selections hold, change by change, through the store:
// `selection-people.test.ts`. Then counted cases: a fact asks only the views that can hold its row, a mark only its
// person's; a chain of commits with no event between them leaves no view stale; a comparison decorates and allocates
// nothing (one row changed: three orders computed, no mark read from the cache); a mass change settles in one pass, a
// small one row by row; a row not migrated shows no summary; views opened and closed leave nothing held.

import assert from "node:assert/strict";
import { describe, it, type TestContext } from "node:test";
import {
	bool,
	BACKGROUND_CONTEXT as context,
	defineSummary,
	eq,
	foldName,
	int,
	isChordError,
	type KindName,
	obj,
	oneOf,
	opt,
	type PersonId,
	plugin,
	type SelectionRow,
	type SessionId,
	str,
	type ThingId,
	type Tx,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import type { WorkspaceLine } from "../../src/things/caches.ts";
import { managedByKey, partyKey, sourceKey } from "../../src/things/contract.ts";
import { type Condition, SelectionRowOrder, type ViewSpec } from "../../src/things/selection-spec.ts";
import { WorkspaceContractKind } from "../../src/things/workspace.ts";
import type { World as Engine } from "../../src/things/world.ts";
import { isThing, type Ref, type View, type ViewOp } from "../../src/things/world-view.ts";
import { collected } from "../until.ts";
import { Board, TestArea } from "./kinds.ts";
import { ALONE, aloneIn, type Caller, kindTicksOf, readEverything, selectionFrom } from "./reference.ts";
import { seeded } from "./seeded.ts";
import { probe, probeKinds } from "./world-probe.ts";

const testNames = plugin("test");

const Session = testNames.workspace("view-session", {
	leaf: true,
	make: { atLeast: "editor" },
	input: obj({}),
	summary: defineSummary({ version: 1, schema: obj({ answeredAt: opt(int()) }), fields: ["answeredAt"] }),
});
const Pinned = testNames.mark("pinned", bool(), false);
const ReadAt = testNames.mark("read-at", int(), 0);
const KINDS = probeKinds([Session], [Pinned, ReadAt]);
/** How many rows a window of the oracle's holds. */
const WINDOW = 20;
const REFERENCE_KINDS = kindTicksOf([WorkspaceContractKind, Board]);

const PERSONS = ["ada", "bo", "cy", "owner"].map(ids.person);
const PROJECTS = ["p0", "p1", "p2", "p3"].map(ids.workspace);

/** The probe clock's start: the time windows are measured from it. */
const START = 1000;

/** How long a session stays in the sidebar's recent window after its last activity: at the start, every row after 0. */
const RECENT_MS = START - 1;

/** How far the clock moves with each random commit: a window ends after about 25 steps without activity. */
const STEP_MS = 40;

/** The sidebar's relevant sessions right in `under` (recent, busy, pinned or unread), pinned first, then newest. */
function relevant(person: PersonId, under: WorkspaceId): ViewSpec {
	return {
		viewer: { kind: "person", person },
		rows: { kind: "kinds", kinds: [Session.name] },
		under,
		depth: "here",
		where: {
			op: "or",
			conditions: [
				{ op: "within", field: "touchedAt", ms: RECENT_MS },
				{ op: "attention", values: ["working", "needs-you", "failed"] },
				{ op: "mine", mark: Pinned.name, value: true },
				{ op: "before", mark: ReadAt.name, field: "touchedAt" },
			],
		},
		sort: [
			{ by: "mark", mark: Pinned.name, dir: "desc" },
			{ by: "touchedAt", dir: "desc" },
		],
	};
}

/** Every view the run keeps open, by id. */
function specs(): Map<string, ViewSpec> {
	const all = new Map<string, ViewSpec>();
	for (const person of PERSONS) {
		all.set(`sidebar-${person}`, relevant(person, ids.workspace("coding")));
		all.set(`project-${person}`, relevant(person, ids.workspace("p1")));
		all.set(`projects-${person}`, {
			viewer: { kind: "person", person },
			rows: { kind: "kinds", kinds: [TestArea.name] },
			under: ids.workspace("coding"),
			depth: "here",
			sort: [{ by: "name", dir: "asc" }],
		});
		// Grouped by where they are, named only where the person is present (their place key: the folded names of the workspaces they are present in).
		all.set(`places-${person}`, {
			viewer: { kind: "person", person },
			rows: { kind: "kinds", kinds: [Session.name] },
			under: ids.workspace("pi"),
			depth: "everything",
			group: "where",
			sort: [{ by: "name", dir: "asc" }],
		});
		all.set(`newest-${person}`, {
			viewer: { kind: "person", person },
			rows: { kind: "kinds", kinds: [Session.name] },
			under: ids.workspace("pi"),
			depth: "below",
			sort: [
				{ by: "summary", field: "answeredAt", dir: "desc" },
				{ by: "touchedAt", dir: "desc" },
			],
		});
		// The things they may see, with the workspaces and alone, by activity, by place and in one place.
		all.set(`all-${person}`, {
			viewer: { kind: "person", person },
			rows: { kind: "all" },
			under: ids.workspace("pi"),
			depth: "everything",
			sort: [{ by: "touchedAt", dir: "desc" }],
		});
		all.set(`boards-${person}`, {
			viewer: { kind: "person", person },
			rows: { kind: "kinds", kinds: [Board.name] },
			under: ids.workspace("coding"),
			depth: "everything",
			sort: [{ by: "where", dir: "asc" }],
		});
		all.set(`here-${person}`, {
			viewer: { kind: "person", person },
			rows: { kind: "kinds", kinds: [Board.name] },
			under: ids.workspace("p1"),
			depth: "here",
			sort: [{ by: "name", dir: "asc" }],
		});
		// Rows time takes out, beside those a lost role does.
		all.set(`recent-${person}`, {
			viewer: { kind: "person", person },
			rows: { kind: "kinds", kinds: [Board.name] },
			under: ids.workspace("pi"),
			depth: "everything",
			where: { op: "within", field: "touchedAt", ms: RECENT_MS },
			sort: [{ by: "touchedAt", dir: "desc" }],
		});
	}
	all.set("team-boards", {
		viewer: { kind: "group", group: ids.group("team") },
		rows: { kind: "kinds", kinds: [Board.name] },
		under: ids.workspace("pi"),
		depth: "below",
		group: "where",
		sort: [{ by: "name", dir: "asc" }],
	});
	all.set("team-projects", {
		viewer: { kind: "group", group: ids.group("team") },
		rows: { kind: "kinds", kinds: [Session.name] },
		under: ids.workspace("coding"),
		depth: "below",
		sort: [{ by: "name", dir: "asc" }],
	});
	all.set("team-newest", {
		viewer: { kind: "group", group: ids.group("team") },
		rows: { kind: "kinds", kinds: [Session.name] },
		under: ids.workspace("pi"),
		depth: "everything",
		sort: [{ by: "touchedAt", dir: "desc" }],
	});
	all.set("everything", {
		viewer: { kind: "person", person: ids.person("owner") },
		rows: { kind: "all" },
		under: ids.workspace("pi"),
		depth: "below",
		group: "where",
		sort: [{ by: "name", dir: "asc" }],
	});
	return all;
}

/** The key of a row a view holds. */
const keyOfRef = (ref: Ref) => (isThing(ref) ? `${ref.thing}@${ref.workspace}` : ref.workspace);

/** A world: Pi › Coding › four projects, four persons (one the owner), the team group (Ada, Bo) put into Coding. */
async function setUp(t: TestContext, kinds = KINDS) {
	const p = await probe(t, kinds, START);
	const { write, put, tables } = p;
	await write((tx) => {
		put.line(tx, ids.workspace("pi"));
		put.line(tx, ids.workspace("coding"), ids.workspace("pi"));
		for (const project of PROJECTS) put.line(tx, project, ids.workspace("coding"));
		for (const person of PERSONS) {
			tx.put(tables.persons, {
				person,
				name: person,
				owner: person === "owner" ? 1 : 0,
				madeBy: { kind: "plugin", plugin: ids.plugin("test.maker") },
				madeByKey: sourceKey({ kind: "plugin", plugin: ids.plugin("test.maker") }),
			});
		}
		// The owner's Admin row at Pi, as the store writes it with the owner flag.
		put.role(tx, ids.workspace("pi"), { kind: "person", person: ids.person("owner") }, "admin");
		tx.put(tables.groups, {
			group: ids.group("team"),
			name: "Team",
			managedBy: { kind: "people" },
			managedByKey: managedByKey({ kind: "people" }),
		});
		for (const person of ["ada", "bo"])
			tx.put(tables.groupMembers, {
				group: ids.group("team"),
				person: ids.person(person),
				source: { kind: "manual" },
				sourceKey: sourceKey({ kind: "manual" }),
				byKey: sourceKey({ kind: "manual" }),
			});
		put.role(tx, ids.workspace("coding"), { kind: "group", group: ids.group("team") }, "editor");
		put.role(tx, ids.workspace("pi"), { kind: "person", person: ids.person("cy") }, "editor");
	});
	return p;
}

/**
 * The random runs' seeds and commits each: more by `PI_ROAM_WORLD_SEEDS` and `PI_ROAM_WORLD_STEPS`, others from the first
 * by `PI_ROAM_WORLD_FIRST`.
 */
const FIRST = Number(process.env.PI_ROAM_WORLD_FIRST ?? 1);
const SEEDS = Array.from({ length: Number(process.env.PI_ROAM_WORLD_SEEDS ?? 3) }, (_, i) => FIRST + i);
const STEPS = Number(process.env.PI_ROAM_WORLD_STEPS ?? 400);

/** How many sessions a run makes before its random commits. */
const SESSIONS_FIRST = 16;

/** The random commits' places in their list, where another names them: a session removed, a board made, the archives, a move (before the removals). */
const SESSION_REMOVED = 11;
const BOARD_MADE = 12;
const ARCHIVED = 16;
const MOVED = 17;

describe("the views against a fresh build and the reference", () => {
	/** What the runs of every seed did, together: `rows` the most their views held after a commit. */
	const totals = { sessions: 0, archives: 0, restores: 0, moves: 0, together: 0, rows: 0 };
	for (const seed of SEEDS) {
		it(`random commits leave every view equal to one built afresh, seed ${seed}`, async (t) => {
			const { world, write: commit, put, tables, fresh, archive, file, owner, caches, clock } = await setUp(t);
			/** The writes collected for one commit (`undefined`: each commits by itself). */
			let batch: ((tx: Tx) => void)[] | undefined;
			const write = (fn: (tx: Tx) => void): Promise<unknown> => {
				if (batch === undefined) return commit(fn);
				batch.push(fn);
				return Promise.resolve();
			};
			// A view holds the cached records themselves, current: never one a commit replaced.
			const current = (ref: Ref) =>
				isThing(ref)
					? caches.places.get({ thing: ref.thing }) === ref
					: caches.workspaces.get({ workspace: ref.workspace }) === ref;
			const random = seeded(seed);
			const pick = <T>(list: readonly T[]): T => list[Math.floor(random() * list.length)]!;
			const chance = (p: number) => random() < p;
			/** The place the writes of one commit are mostly about (`undefined`: anywhere). */
			let focus: WorkspaceId | undefined;
			const near = <T>(list: readonly T[], there: (one: T) => boolean): T => {
				const close = focus === undefined ? [] : list.filter(there);
				return pick(close.length > 0 && chance(0.7) ? close : list);
			};
			const live = (id: WorkspaceId) => caches.workspaces.get({ workspace: id }) !== undefined;
			const aPlace = <W extends WorkspaceId>(list: readonly W[]) => near(list, (id) => id === focus);
			const aSession = (list: readonly SessionId[] = sessions) =>
				near(list, (id) => id === focus || caches.workspaces.get({ workspace: id })?.parent === focus);
			const aBoard = (list: readonly { readonly thing: ThingId; at: WorkspaceId }[] = boards) =>
				near(list, ({ at }) => at === focus);
			/** A name, now and then of an accent alone: folded, nothing is left of it. */
			const aName = () =>
				chance(0.12) ? "\u0301".repeat(1 + Math.floor(random() * 2)) : `n${Math.floor(random() * 100)}`;
			let now = ids.epochMs(START);
			const sessions: SessionId[] = [];
			// Each session's and project's parent (Coding's projects; a session's container).
			const parents = new Map<WorkspaceId, WorkspaceId>(
				PROJECTS.map((project) => [project, ids.workspace("coding")]),
			);
			const removed = new Set<WorkspaceId>();
			let boardsMade = 0;
			const boards: { thing: ThingId; at: WorkspaceId }[] = [];
			const open = new Map<string, View>();
			// Each view's rows as its observers are told them, projected as told (as a window takes them): each splice
			// applied to the rows told before, the rows whole replacing them.
			const windows = new Map<string, SelectionRow[]>();
			for (const [id, spec] of specs()) {
				const view = world.views.open(id, spec);
				open.set(id, view);
				windows.set(
					id,
					view.rows.map((ref) => view.project(ref)),
				);
				view.observers.add((op) => {
					if (op[0] === "r")
						windows.set(
							id,
							op[1].map((ref) => view.project(ref)),
						);
					else windows.get(id)!.splice(op[2], op[3], ...op[4].map((ref) => view.project(ref)));
				});
			}
			// Each person's children lists, their rows as told: who leads where, through what lives far below.
			const childrenOf = async (from: Engine) => {
				const lists: { readonly at: string; readonly rows: () => unknown }[] = [];
				for (const person of PERSONS)
					for (const workspace of ["pi", "coding"].map(ids.workspace)) {
						const source = { workspace, viewer: { kind: "person", person } } as const;
						const hold = (await from.attachChildren(source, { advance: () => {}, end: () => {} }))!;
						lists.push({
							at: `${person}'s children of ${workspace}`,
							rows: () => hold.view.rows.map((ref) => hold.projectChild(ref as WorkspaceLine)),
						});
					}
				return lists;
			};
			const children = await childrenOf(world);
			// The projects there are: one removed has another made in its stead.
			let projects: readonly WorkspaceId[] = PROJECTS;
			const containers = () => [ids.workspace("coding"), ...projects];
			const party = () =>
				chance(0.3)
					? ({ kind: "group", group: ids.group("team") } as const)
					: ({ kind: "person", person: pick(PERSONS) } as const);
			const commits: (() => Promise<unknown>)[] = [
				// A session made in a live place, with its maker put in (private: only them, else people from above too).
				() => {
					const container = aPlace(containers().filter(live));
					if (container === undefined) return Promise.resolve();
					const session = ids.session(`s${sessions.length}`);
					sessions.push(session);
					const maker = pick(PERSONS);
					parents.set(session, container);
					// A name apart from its id: a place key tells one from the other.
					const name = aName();
					return write((tx) => {
						put.line(tx, session, container, { kind: Session.name, private: chance(0.5) });
						put.role(tx, session, { kind: "person", person: maker }, "editor");
						now = ids.epochMs(Math.max(now, clock.now()) + 10);
						tx.update(
							tables.workspaces,
							{ workspace: session },
							{ touchedAt: now, attention: pick(["none", "working"]), name, sort: foldName(name) },
						);
					});
				},
				// Activity, attention, a summary: for one session, or for many in one commit (a settle in one pass).
				() => {
					if (sessions.length === 0) return Promise.resolve();
					const touched = chance(0.2) ? sessions.filter(() => chance(0.6)) : [pick(sessions)];
					return write((tx) => {
						for (const session of touched) {
							now = ids.epochMs(Math.max(now, clock.now()) + 10);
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
				// Many boards' facts in one commit (their links' records the same, what they show not), or many marks.
				() => {
					if (boards.length === 0 || sessions.length === 0) return Promise.resolve();
					return write((tx) => {
						if (chance(0.5)) {
							for (const { thing } of boards) {
								now = ids.epochMs(now + 1);
								if (chance(0.7)) tx.update(tables.things, { thing }, { touchedAt: now });
							}
						} else {
							const person = pick(PERSONS);
							for (const row of sessions) {
								if (chance(0.5)) tx.put(tables.marks, { person, row, mark: ReadAt.name, value: now - 5 });
							}
						}
					});
				},
				// What no view reads or shows changed (a line's view, its maker's key): the new record swapped in.
				() =>
					write((tx) =>
						tx.update(
							tables.workspaces,
							{ workspace: chance(0.7) && sessions.length > 0 ? pick(sessions) : pick(containers()) },
							{
								view: ids.view(`v${Math.floor(random() * 5)}`),
								madeByKey: sourceKey({ kind: "plugin", plugin: ids.plugin(pick(["a", "b"])) }),
							},
						),
					),
				// Someone given a role or their row removed, at a session, a container or where a board lives (one whose
				// place's name they read only now, or no more).
				() => {
					const at =
						focus !== undefined && chance(0.7)
							? focus
							: chance(0.4) && boards.length > 0
								? pick(boards).at
								: chance(0.6) && sessions.length > 0
									? pick(sessions)
									: pick(containers());
					// The store refuses a role at an archived place, and the paths a children list reads count on it.
					if (!live(at)) return Promise.resolve();
					const who = party();
					return write((tx: Tx) => {
						if (chance(0.4))
							tx.delete(tables.roles, {
								at,
								partyKey:
									who.kind === "group" ? partyKey({ kind: "group", group: ids.group("team") }) : partyKey(who),
							});
						else put.role(tx, at, who, pick(["viewer", "participant", "editor", "admin"] as const));
					});
				},
				// Someone elevated to Admin at a session or a container, or their elevation gone.
				() => {
					const elevated = [...caches.elevations.rows()];
					if (elevated.length > 0 && chance(0.6)) {
						const { at, partyKey: key } = pick(elevated);
						return write((tx) => tx.delete(tables.elevations, { at, partyKey: key }));
					}
					const at = aPlace([...containers(), ...sessions].filter(live));
					return at === undefined ? Promise.resolve() : write((tx) => put.elevation(tx, at, party()));
				},
				// A person's None row at a container (they are out there and below), or that row removed.
				() => {
					const at = aPlace(containers());
					const person = { kind: "person", person: pick(PERSONS) } as const;
					return write((tx) => {
						if (chance(0.3)) tx.delete(tables.roles, { at, partyKey: partyKey(person) });
						else put.role(tx, at, person, "none");
					});
				},
				// A workspace made private or shared again.
				() =>
					write((tx) =>
						tx.update(
							tables.workspaces,
							{ workspace: focus ?? (chance(0.5) && sessions.length > 0 ? pick(sessions) : pick(containers())) },
							{ private: chance(0.5) },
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
						if (chance(0.5))
							tx.delete(tables.groupMembers, {
								group: ids.group("team"),
								person,
								sourceKey: sourceKey({ kind: "manual" }),
							});
						else
							tx.put(tables.groupMembers, {
								group: ids.group("team"),
								person,
								source: { kind: "manual" },
								sourceKey: sourceKey({ kind: "manual" }),
								byKey: sourceKey({ kind: "manual" }),
							});
					});
				},
				// A rename (a container's changes `where`), of a workspace or a board.
				() => {
					const name = aName();
					if (chance(0.3) && boards.length > 0)
						return write((tx) => tx.update(tables.things, { thing: aBoard().thing }, { name }));
					const workspace = chance(0.5) && sessions.length > 0 ? aSession() : aPlace(projects);
					return write((tx) => tx.update(tables.workspaces, { workspace }, { name, sort: foldName(name) }));
				},
				// A session removed.
				() => {
					if (sessions.length === 0) return Promise.resolve();
					const session = aSession();
					removed.add(session);
					return write((tx) => {
						tx.delete(tables.workspaces, { workspace: session });
						tx.deleteWhere(tables.roles, (m) => eq(m.at, session));
					});
				},
				// A board made, in a project or a session (its id apart from its place's name in any order).
				() => {
					const board = {
						thing: ids.thing(`b${boardsMade++}`),
						at:
							chance(0.5) && sessions.length > 0
								? aSession(sessions.filter((id) => !removed.has(id)))
								: aPlace(containers()),
					};
					if (board.at === undefined || !live(board.at)) return Promise.resolve();
					boards.push(board);
					return write((tx) => put.board(tx, board.thing, board.at));
				},
				// A role on one board given, changed or taken, for a person or the team.
				() => {
					// The store refuses a role on a thing at an archived place.
					const placed = boards.filter(({ thing }) => caches.places.get({ thing }) !== undefined);
					if (placed.length === 0) return Promise.resolve();
					const { thing } = aBoard(placed);
					const who = party();
					return write((tx) => {
						if (chance(0.4)) tx.delete(tables.roles, { at: thing, partyKey: partyKey(who) });
						else put.role(tx, thing, who, pick(["none", "viewer", "editor", "admin"] as const));
					});
				},
				// A board moved to another live place, or removed, its role rows with it.
				() => {
					const placed = boards.filter(({ thing }) => caches.places.get({ thing }) !== undefined);
					const to = pick([...containers(), ...sessions].filter((id) => live(id) && !removed.has(id)));
					const board = aBoard(placed) as (typeof boards)[number] | undefined;
					if (board === undefined || to === undefined) return Promise.resolve();
					if (chance(0.7)) {
						board.at = to;
						return write((tx) => tx.update(tables.places, { thing: board.thing }, { workspace: to }));
					}
					boards.splice(boards.indexOf(board), 1);
					return write((tx) => {
						tx.delete(tables.places, { thing: board.thing });
						tx.delete(tables.things, { thing: board.thing });
						tx.deleteWhere(tables.roles, (r) => eq(r.at, board.thing));
					});
				},
				// A person made an owner, with their Admin row at Pi, or no longer (as the store's `setOwner` writes them).
				() => {
					const person = pick(PERSONS.filter((each) => each !== "owner"));
					const party = { kind: "person", person } as const;
					const owner = caches.persons.get({ person })!.owner === 1;
					if (!owner && chance(0.7)) return Promise.resolve();
					return write((tx) => {
						tx.update(tables.persons, { person }, { owner: owner ? 0 : 1 });
						if (owner) tx.delete(tables.roles, { at: ids.workspace("pi"), partyKey: partyKey(party) });
						else put.role(tx, ids.workspace("pi"), party, "admin");
					});
				},
				// A project or a session archived with its subtree, or an archived one restored through the nearest live
				// workspace above it (the store's archive writes).
				async () => {
					// Half as often as the other commits: an archive takes whole subtrees out of the views.
					if (chance(0.5)) return;
					const known = [...projects, ...sessions];
					const archived = known.filter((id) => !live(id) && !removed.has(id));
					// Restored once a few are archived (the tree stays mostly live), else now and then.
					if (archived.length > 2 || (archived.length > 0 && chance(0.5))) {
						const thing = pick(archived);
						let through = parents.get(thing)!;
						while (!live(through)) through = parents.get(through)!;
						await archive(through, thing, false);
						if (live(thing)) totals.restores++;
						return;
					}
					// A project now and then (its sessions with it), mostly a session.
					const thing = pick((chance(0.25) || sessions.length === 0 ? projects : sessions).filter(live));
					if (thing === undefined) return;
					await archive(parents.get(thing)!, thing, true);
					totals.archives++;
				},
				// A session or a project moved below another container (the store's move: its parent set and the path text
				// of its line and every line below it rewritten by one statement, archived lines included).
				() => {
					const candidates = (chance(0.4) || sessions.length === 0 ? projects : sessions).filter(
						(id) => live(id) && !removed.has(id),
					);
					const thing = near(
						candidates,
						(id) => id === focus || caches.workspaces.get({ workspace: id })?.parent === focus,
					) as WorkspaceId | undefined;
					const line = thing === undefined ? undefined : caches.workspaces.get({ workspace: thing });
					// Out of Coding now and then: out of what the lists there cover.
					const to = chance(0.25) ? ids.workspace("pi") : pick(containers().filter(live));
					const target = to === undefined ? undefined : caches.workspaces.get({ workspace: to });
					if (line === undefined || target === undefined || line.parent === to) return Promise.resolve();
					// Never into itself or below it.
					if (target.pathText.startsWith(line.pathText)) return Promise.resolve();
					parents.set(thing!, to!);
					totals.moves++;
					return write((tx) => put.move(tx, thing!, to!));
				},
				// A session or a project removed as the store does it: its line cut, the lines and boards below it still cached,
				// then each of these places cleared in a commit of its own.
				async () => {
					const at = pick((chance(0.3) ? projects.filter((id) => id !== "p1") : sessions).filter(live));
					const line = at === undefined ? undefined : caches.workspaces.get({ workspace: at });
					if (at === undefined || line === undefined) return;
					const below = (id: WorkspaceId | undefined): boolean =>
						id !== undefined && (id === at || below(parents.get(id)));
					for (const id of [...projects, ...sessions]) if (below(id)) removed.add(id);
					const under = [...caches.workspaces.index("under").get(line.pathText).values()].map(
						(each) => each.workspace,
					);
					await commit((tx) => tx.delete(tables.workspaces, { workspace: at }));
					await check(", a place cut");
					for (const workspace of under) {
						await commit((tx) => {
							for (const { thing } of caches.places.index("here").get(workspace).values()) {
								tx.delete(tables.places, { thing });
								tx.delete(tables.things, { thing });
								tx.deleteWhere(tables.roles, (m) => eq(m.at, thing));
								boards.splice(
									boards.findIndex((board) => board.thing === thing),
									1,
								);
							}
							tx.deleteWhere(tables.roles, (m) => eq(m.at, workspace));
							tx.delete(tables.workspaces, { workspace });
						});
					}
					const gone = projects.filter((id) => removed.has(id));
					if (gone.length === 0) return;
					projects = [...projects.filter((id) => !removed.has(id)), ...gone.map((id) => ids.workspace(`${id}n`))];
					await commit((tx) => {
						for (const id of gone) put.line(tx, ids.workspace(`${id}n`), ids.workspace("coding"));
					});
					for (const id of gone) parents.set(ids.workspace(`${id}n`), ids.workspace("coding"));
				},
			];
			/** Several writes in one commit, mostly about one place, a move the last of them (it rewrites paths below it). */
			const together = async () => {
				focus = pick([...containers(), ...sessions].filter((id) => live(id) && !removed.has(id)));
				batch = [];
				// Not the archives nor the removals: they commit by themselves.
				const singles = Array.from({ length: 1 + Math.floor(random() * 3) }, () =>
					Math.floor(random() * MOVED),
				).filter((which) => which !== ARCHIVED && which !== SESSION_REMOVED);
				for (const which of singles) await commits[which]!();
				if (chance(0.5)) await commits[MOVED]!();
				const writes = batch;
				batch = undefined;
				focus = undefined;
				made.push(-1, ...singles);
				totals.together++;
				await commit((tx) => {
					for (const each of writes) each(tx);
				});
			};
			// Enough rows from the start that a few touched are looked for one by one.
			for (let i = 0; i < SESSIONS_FIRST; i++) await commits[0]!();
			for (let i = 0; i < 40; i++) await commits[BOARD_MADE]!();
			// The commits made, by their place in `commits`: a failure names them, to replay.
			const made: number[] = [];
			let step = 0;
			/** Compares every view with one a fresh World opens and with the reference, after `what`. */
			const check = async (what = "") => {
				const at = `step ${step}${what}`;
				const other = fresh();
				try {
					const anew = await childrenOf(other);
					children.forEach((list, i) => {
						assert.deepEqual(list.rows(), anew[i]!.rows(), `${at}: ${list.at} after commits ${made.join()}`);
					});
					const all = readEverything(file, owner);
					for (const [id, view] of open) {
						const built = other.views.open(id, view.spec);
						assert.deepEqual(
							view.rows.map(keyOfRef),
							built.rows.map(keyOfRef),
							`${at}: view ${id} after commits ${made.join()}`,
						);
						assert.ok(view.rows.every(current), `${at}: view ${id} holds a replaced record`);
						// The order fields each row carries sort as the view does (what a kept end is compared by).
						const projected = view.rows.map((ref) => view.project(ref));
						assert.ok(
							projected.every((row, i) => i === 0 || SelectionRowOrder.compare(projected[i - 1]!, row) < 0),
							`${at}: view ${id}'s rows out of their declared order`,
						);
						const told = windows.get(id)!;
						assert.equal(told.length, built.rows.length, `${at}: view ${id}'s rows told`);
						assert.deepEqual(
							told.slice(0, WINDOW),
							built.rows.slice(0, WINDOW).map((ref) => built.project(ref)),
							`${at}: view ${id}'s window after commits ${made.join()}`,
						);
						// Without `where`, a view holds every line and thing of its scope its viewer is let into; a group
						// viewer sees as a person in that group alone would.
						const { viewer, rows, under, depth, where } = view.spec;
						if (where !== undefined) continue;
						const [seen, caller]: [typeof all, Caller] =
							viewer.kind === "person"
								? [all, viewer]
								: [aloneIn(all, viewer.kind === "group" ? viewer.group : ""), ALONE];
						const selected = rows.kind === "kinds" ? rows.kinds : [Session.name, TestArea.name, Board.name];
						const expected = selectionFrom(
							seen,
							REFERENCE_KINDS,
							{ kinds: selected, under, depth, leaves: [Session.name] },
							caller,
						);
						assert.deepEqual(
							projected.map(({ row, parent }) => ({ row: String(row), parent: String(parent) })).sort(byRow),
							expected.map(({ row, parent }) => ({ row, parent })),
							`${at}: view ${id} against the reference after commits ${made.join()}`,
						);
						if (view.spec.group !== "where") continue;
						assert.deepEqual(
							projected.map(({ row, g }) => ({ row: String(row), where: g })).sort(byRow),
							expected.map(({ row, where: at }) => ({ row, where: at })),
							`${at}: view ${id}'s places as the reference names them`,
						);
					}
				} finally {
					other.close();
				}
			};
			for (; step < STEPS; step++) {
				const which = Math.floor(random() * commits.length);
				if (chance(0.35)) await together();
				else {
					made.push(which);
					await commits[which]!();
				}
				// Time passes with every step: rows whose recent window ended leave the views holding them (their timer fires).
				clock.advance(STEP_MS);
				totals.rows = Math.max(
					totals.rows,
					[...open.values()].reduce((sum, view) => sum + view.rows.length, 0),
				);
				await check();
			}
			totals.sessions += sessions.length;
		});
	}

	it("made, archived, restored and moved enough over all its seeds to have proved something", () => {
		assert.ok(totals.sessions > SESSIONS_FIRST * SEEDS.length, "no session made after the start");
		assert.ok(totals.archives > 0 && totals.restores > 0, `${totals.archives} archives, ${totals.restores} restores`);
		assert.ok(totals.moves > 0, "nothing was moved");
		assert.ok(totals.together > 0, "no commit of several writes");
		assert.ok(totals.rows > 40, `the views held only ${totals.rows} rows at most`);
	});
});

/** Rows by their ids, as the reference orders them. */
const byRow = (a: { readonly row: string }, b: { readonly row: string }) => (a.row < b.row ? -1 : 1);

describe("what a view's upkeep costs", () => {
	it("an activity report re-checks the row in the views that can hold it only, and a mark only its person's", async (t) => {
		const { world, write, put, tables } = await setUp(t);
		await write((tx) => {
			put.line(tx, ids.workspace("s0"), ids.workspace("p1"), { kind: Session.name });
			put.role(tx, ids.workspace("s0"), { kind: "person", person: ids.person("ada") }, "editor");
		});
		const views = [...specs()].map(([id, spec]) => world.views.open(id, spec));
		const told = new Map<View, number>();
		for (const view of views) view.observers.add(() => told.set(view, (told.get(view) ?? 0) + 1));
		await write((tx) =>
			tx.update(tables.workspaces, { workspace: ids.workspace("s0") }, { touchedAt: ids.epochMs(5000) }),
		);
		// Only views whose scope holds s0 and that hold it: Ada's project view and newest, the team's and the owner's.
		for (const [view, n] of told)
			assert.ok(n > 0 && (view.spec.under === "p1" || view.spec.depth !== "here"), view.id);
		told.clear();
		await write((tx) =>
			tx.put(tables.marks, { person: ids.person("ada"), row: ids.thing("s0"), mark: Pinned.name, value: true }),
		);
		// Rows carry every mark their viewer has: each of Ada's views holding s0, and no one else's.
		assert.deepEqual([...told.keys()].map((view) => view.id).sort(), [
			"all-ada",
			"newest-ada",
			"places-ada",
			"project-ada",
		]);
		assert.equal(world.views.held().views, views.length);
	});

	it("a list leaving out what is in leaves checks nothing for a board in a session: its facts, a role on it", async (t) => {
		const { world, write, put, tables } = await setUp(t);
		const ada = { kind: "person", person: ids.person("ada") } as const;
		await write((tx) => {
			put.line(tx, ids.workspace("s0"), ids.workspace("p1"), { kind: Session.name });
			put.board(tx, ids.thing("inside"), ids.workspace("s0"));
			put.board(tx, ids.thing("beside"), ids.workspace("p1"));
		});
		const boards = (depth: "below" | "everything") =>
			world.views.open(depth, {
				viewer: ada,
				rows: { kind: "kinds", kinds: [Board.name] },
				under: ids.workspace("coding"),
				depth,
				sort: [{ by: "name", dir: "asc" }],
			});
		const lists = [boards("below"), boards("everything")];
		const before = lists.map((view) => view.counts.evaluated);
		const checked = () => lists.map((view, i) => view.counts.evaluated - before[i]!);
		await write((tx) => tx.update(tables.things, { thing: ids.thing("inside") }, { touchedAt: ids.epochMs(5000) }));
		assert.deepEqual(checked(), [0, 1], "a board in a session active");
		await write((tx) => put.role(tx, ids.thing("inside"), ada, "none"));
		assert.deepEqual(checked(), [0, 2], "a role on a board in a session");
		const star = (thing: string) => ({ person: ada.person, row: ids.thing(thing), mark: Pinned.name, value: true });
		await write((tx) => tx.put(tables.marks, star("inside")));
		assert.deepEqual(checked(), [0, 3], "a mark on a board in a session");
		await write((tx) => put.role(tx, ids.thing("beside"), ada, "none"));
		assert.deepEqual(checked(), [1, 4], "a role on one beside it");
	});

	it("a children list loses the crumb toward a board moved in the commit that took the viewer's role on it", async (t) => {
		const { world, write, put, tables } = await setUp(t);
		// Someone with a role on nothing else.
		const dee = { kind: "person", person: ids.person("dee") } as const;
		await write((tx) => {
			put.line(tx, ids.workspace("s1"), ids.workspace("p1"), { kind: Session.name });
			put.line(tx, ids.workspace("s2"), ids.workspace("p2"), { kind: Session.name });
			put.board(tx, ids.thing("board"), ids.workspace("s1"));
			put.role(tx, ids.thing("board"), dee, "viewer");
		});
		const list = (await world.attachChildren(
			{ workspace: ids.workspace("coding"), viewer: dee },
			{ advance: () => {}, end: () => {} },
		))!;
		const crumbs = () => list.value.map((ref) => String(list.project(ref).row));
		assert.deepEqual(crumbs(), ["p1"], "the crumb toward the board");
		await write((tx) => {
			tx.update(tables.places, { thing: ids.thing("board") }, { workspace: ids.workspace("s2") });
			tx.delete(tables.roles, { at: ids.thing("board"), partyKey: partyKey(dee) });
		});
		assert.deepEqual(crumbs(), [], "none without the role");
		list.detach();
	});

	it("a view a commit reaches whole is built again inside that commit, however commits chain", async (t) => {
		const { world, write, put, tables, fresh } = await setUp(t);
		const view = world.views.open("sidebar-ada", relevant(ids.person("ada"), ids.workspace("coding")));
		await write((tx) => {
			put.line(tx, ids.workspace("s0"), ids.workspace("coding"), { kind: Session.name });
			put.role(tx, ids.workspace("s0"), { kind: "person", person: ids.person("ada") }, "editor");
			tx.update(tables.workspaces, { workspace: ids.workspace("s0") }, { touchedAt: ids.epochMs(10) });
		});
		assert.deepEqual(view.rows.map(keyOfRef), ["s0"]);
		// The team taken out of Coding and put back makes Coding's views stale; commits chained on microtasks follow.
		for (let i = 0; i < 20; i++) {
			await write((tx) =>
				tx.delete(tables.roles, {
					at: ids.workspace("coding"),
					partyKey: partyKey({ kind: "group", group: ids.group("team") }),
				}),
			);
			await write((tx) =>
				tx.update(tables.workspaces, { workspace: ids.workspace("s0") }, { touchedAt: ids.epochMs(20 + i) }),
			);
			const other = fresh();
			assert.deepEqual(view.rows, other.views.open("sidebar-ada", view.spec).rows, `round ${i}`);
			other.close();
			await write((tx) =>
				put.role(tx, ids.workspace("coding"), { kind: "group", group: ids.group("team") }, "editor"),
			);
		}
		assert.deepEqual(view.rows.map(keyOfRef), ["s0"]);
	});

	it("a comparison allocates nothing: a change of one row decorates it alone and reads no mark from the cache", async (t) => {
		const { world, write, put, tables, caches } = await setUp(t);
		const n = 512;
		await write((tx) => {
			for (let i = 0; i < n; i++) {
				put.line(tx, ids.workspace(`s${i}`), ids.workspace("p1"), { kind: Session.name });
				put.role(tx, ids.workspace(`s${i}`), { kind: "person", person: ids.person("ada") }, "editor");
				tx.update(tables.workspaces, { workspace: ids.workspace(`s${i}`) }, { touchedAt: ids.epochMs(100 + i) });
				if (i % 3 === 0)
					tx.put(tables.marks, {
						person: ids.person("ada"),
						row: ids.thing(`s${i}`),
						mark: Pinned.name,
						value: true,
					});
			}
		});
		const view = world.views.open("project-ada", relevant(ids.person("ada"), ids.workspace("p1")));
		assert.equal(view.rows.length, n);
		const { decorated, compared } = view.counts;
		const marks = [t.mock.method(caches.marks, "get"), t.mock.method(caches.marks, "index")];
		await write((tx) =>
			tx.update(tables.workspaces, { workspace: ids.workspace("s7") }, { touchedAt: ids.epochMs(10_000) }),
		);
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
				put.line(tx, ids.workspace(`s${i}`), ids.workspace("p1"), { kind: Session.name });
				put.role(tx, ids.workspace(`s${i}`), { kind: "person", person: ids.person("ada") }, "editor");
				tx.update(tables.workspaces, { workspace: ids.workspace(`s${i}`) }, { touchedAt: ids.epochMs(100 + i) });
			}
		});
		const view = world.views.open("project-ada", relevant(ids.person("ada"), ids.workspace("p1")));
		// Three touched: 3 * log2(401) < 400, row by row.
		await write((tx) => {
			for (const i of [1, 2, 3])
				tx.update(tables.workspaces, { workspace: ids.workspace(`s${i}`) }, { touchedAt: ids.epochMs(5000 + i) });
		});
		assert.equal(view.counts.passes, 0);
		// 300 touched (an archive's batch, the team taken out): one pass, about a comparison a row, not 300 searches.
		const { compared } = view.counts;
		await write((tx) => {
			for (let i = 0; i < 300; i++) tx.delete(tables.workspaces, { workspace: ids.workspace(`s${i}`) });
		});
		assert.equal(view.counts.passes, 1);
		assert.equal(view.rows.length, n - 300);
		assert.ok(view.counts.compared - compared <= n, `${view.counts.compared - compared} comparisons`);
	});

	it("a row written below its kind's summary in use is read in that shape, migrated once per record", async (t) => {
		const { world, write, put, tables, summaries } = await setUp(t);
		let migrations = 0;
		const NextSummary = defineSummary({
			version: 2,
			schema: obj({ answeredAt: opt(int()) }),
			fields: ["answeredAt"],
			migrate: (old) => {
				migrations++;
				return { answeredAt: (old as { answeredAt: number }).answeredAt * 10 };
			},
		});
		await write((tx) => {
			for (const [id, answeredAt] of [
				["old", 50],
				["new", 10],
			] as const) {
				put.line(tx, ids.workspace(id), ids.workspace("p1"), { kind: Session.name });
				put.role(tx, ids.workspace(id), { kind: "person", person: ids.person("ada") }, "editor");
				tx.update(
					tables.workspaces,
					{ workspace: ids.workspace(id) },
					{ summary: { answeredAt }, summaryVersion: id === "new" ? 2 : 1 },
				);
			}
		});
		summaries.judge(Session.name, NextSummary, context);
		const view = world.views.open("answered", {
			viewer: { kind: "person", person: ids.person("ada") },
			rows: { kind: "kinds", kinds: [Session.name] },
			under: ids.workspace("p1"),
			depth: "here",
			sort: [{ by: "summary", field: "answeredAt", dir: "desc" }],
		});
		// "old" (50 at version 1) reads as 500 at version 2.
		assert.deepEqual(view.rows.map(keyOfRef), ["old", "new"]);
		assert.deepEqual(
			view.rows.map((ref) => view.project(ref).summary),
			[{ answeredAt: ids.epochMs(500) }, { answeredAt: ids.epochMs(10) }],
		);
		const once = migrations;
		view.project(view.rows[0]!);
		assert.equal(migrations, once);
		// Written again in the shape in use, it is read as written.
		await write((tx) =>
			tx.update(
				tables.workspaces,
				{ workspace: ids.workspace("old") },
				{ summary: { answeredAt: ids.epochMs(5) }, summaryVersion: 2 },
			),
		);
		assert.deepEqual(view.rows.map(keyOfRef), ["new", "old"]);
	});

	it("a migrated summary is held per record and declaration: a changed row and a new declaration let it go", async (t) => {
		const { write, put, tables, summaries, caches } = await setUp(t);
		const NextSummary = () =>
			defineSummary({
				version: 2,
				schema: obj({ answeredAt: opt(int()) }),
				fields: ["answeredAt"],
				migrate: (old) => old as never,
			});
		await write((tx) => {
			put.line(tx, ids.workspace("s"), ids.workspace("p1"), { kind: Session.name });
			tx.update(
				tables.workspaces,
				{ workspace: ids.workspace("s") },
				{ summary: { answeredAt: ids.epochMs(1) }, summaryVersion: 1 },
			);
		});
		const declared = (() => {
			const next = NextSummary();
			summaries.judge(Session.name, next, context);
			return new WeakRef(next);
		})();
		const record = (() => {
			const line = caches.workspaces.get({ workspace: ids.workspace("s") })!;
			assert.deepEqual(summaries.summaryOf(line, context), { answeredAt: ids.epochMs(1) });
			return new WeakRef(line);
		})();
		// The row changed, the declaration still in use: the old record's memo goes with it.
		await write((tx) =>
			tx.update(tables.workspaces, { workspace: ids.workspace("s") }, { name: "renamed", sort: "renamed" }),
		);
		assert.ok(await collected([record]), "a changed row's record is held by its migrated summary");
		assert.ok(declared.deref() !== undefined);
		// Another declaration of the same shape (a reloaded plugin's): the one before goes, with its memo.
		summaries.judge(Session.name, NextSummary(), context);
		assert.ok(await collected([declared]), "a declaration no longer in use is held");
	});

	it("views opened and closed leave nothing held: no viewer, party file, mark copy or path name, the views collected", async (t) => {
		const { world, write, put, tables } = await setUp(t);
		await write((tx) => {
			put.line(tx, ids.workspace("s0"), ids.workspace("p1"), { kind: Session.name });
			put.role(tx, ids.workspace("s0"), { kind: "person", person: ids.person("ada") }, "editor");
			tx.put(tables.marks, { person: ids.person("ada"), row: ids.thing("s0"), mark: Pinned.name, value: true });
		});
		const refs: WeakRef<object>[] = [];
		// Opened and closed in a function of their own: nothing of the test's frame keeps them.
		const round = (n: number) => {
			for (const [id, spec] of specs()) refs.push(new WeakRef(world.views.open(`${id}-${n}`, spec)));
			assert.ok(world.views.held().viewers > 0 && world.views.held().marks > 0);
			for (const ref of refs.slice(-specs().size)) world.views.close(ref.deref() as View);
			assert.deepEqual(world.views.held(), { views: 0, viewers: 0, parties: 0, marks: 0, paths: 0, expiring: 0 });
		};
		for (let n = 0; n < 3; n++) round(n);
		assert.ok(await collected(refs), "a closed view is still held");
	});
});

/** Sessions `idList` right in `under`, each with Ada put in, touched at `at(i)`. */
function sessionsIn(
	put: Awaited<ReturnType<typeof setUp>>["put"],
	tx: Tx,
	under: WorkspaceId,
	idList: readonly string[],
) {
	for (const id of idList) {
		put.line(tx, ids.workspace(id), under, { kind: Session.name });
		put.role(tx, ids.workspace(id), { kind: "person", person: ids.person("ada") }, "editor");
	}
}

describe("views, fixed cases", () => {
	// Astra, round 9: target §14's example sorts by a summary's text field (`title`).
	it("sorts by a summary's text field ascending, folded as names are, a missing one last; the folded text held per summary", async (t) => {
		const Titled = testNames.workspace("titled", {
			leaf: true,
			make: { atLeast: "editor" },
			input: obj({}),
			summary: defineSummary({ version: 1, schema: obj({ title: opt(str()) }), fields: ["title"] }),
		});
		const { world, write, tables, put, caches } = await setUp(t, probeKinds([Titled]));
		await write((tx) => {
			for (const [id, title] of [
				["a", "Zebra"],
				["b", "apple"],
				["c", undefined],
				["d", "Ärger"],
			] as const) {
				put.line(tx, ids.workspace(id), ids.workspace("coding"), { kind: Titled.name });
				tx.update(
					tables.workspaces,
					{ workspace: ids.workspace(id) },
					{ summaryVersion: 1, summary: title === undefined ? {} : { title } },
				);
			}
		});
		const view = world.views.open("title", {
			viewer: { kind: "person", person: ids.person("owner") },
			under: ids.workspace("coding"),
			rows: { kind: "kinds", kinds: [Titled.name] },
			depth: "here",
			sort: [{ by: "summary", field: "title", dir: "asc" }],
		});
		assert.deepEqual(view.rows.map(keyOfRef), ["b", "d", "a", "c"]);
		// Projected inside a function: a projected row holds its summary.
		(() => {
			const projected = view.rows.map((ref) => view.project(ref));
			assert.deepEqual(
				projected.map(({ m1, s1 }) => [m1, s1]),
				[
					[false, "apple"],
					[false, foldName("Ärger")],
					[false, "zebra"],
					[true, ""],
				],
			);
		})();
		// A title written again moves its row; the summary it replaced, folded once, is let go of with its record.
		const old = (() => new WeakRef(caches.workspaces.get({ workspace: ids.workspace("a") })!.summary as object))();
		await write((tx) =>
			tx.update(tables.workspaces, { workspace: ids.workspace("a") }, { summary: { title: "aardvark" } }),
		);
		assert.deepEqual(view.rows.map(keyOfRef), ["a", "b", "d", "c"]);
		assert.ok(await collected([old]), "a replaced summary is held by its folded text");
	});

	// Astra, round 10: a field of texts in any form the schema allows (`oneOf`, `lit`) is a text.
	it("sorts by a summary field declared as a `oneOf` of texts by its text", async (t) => {
		const Titled = testNames.workspace("titled", {
			leaf: true,
			make: { atLeast: "editor" },
			input: obj({}),
			summary: defineSummary({ version: 1, schema: obj({ title: oneOf("Zebra", "Apple") }), fields: ["title"] }),
		});
		const { world, write, tables, put } = await setUp(t, probeKinds([Titled]));
		await write((tx) => {
			for (const [id, title] of [
				["a", "Zebra"],
				["b", "Apple"],
			] as const) {
				put.line(tx, ids.workspace(id), ids.workspace("coding"), { kind: Titled.name });
				tx.update(tables.workspaces, { workspace: ids.workspace(id) }, { summaryVersion: 1, summary: { title } });
			}
		});
		const view = world.views.open("title", {
			viewer: { kind: "person", person: ids.person("owner") },
			under: ids.workspace("coding"),
			rows: { kind: "kinds", kinds: [Titled.name] },
			depth: "here",
			sort: [{ by: "summary", field: "title", dir: "asc" }],
		});
		assert.deepEqual(view.rows.map(keyOfRef), ["b", "a"]);
	});

	it("refuses a descending sort by a summary's text field, and a field that is a text in one kind and a number in another", async (t) => {
		const Titled = testNames.workspace("titled", {
			leaf: true,
			make: { atLeast: "editor" },
			input: obj({}),
			summary: defineSummary({ version: 1, schema: obj({ title: str() }), fields: ["title"] }),
		});
		const Numbered = testNames.workspace("numbered", {
			leaf: true,
			make: { atLeast: "editor" },
			input: obj({}),
			summary: defineSummary({ version: 1, schema: obj({ title: int() }), fields: ["title"] }),
		});
		const { world } = await setUp(t, probeKinds([Titled, Numbered]));
		const open = (kinds: KindName[], dir: "asc" | "desc") =>
			world.views.open(`title-${dir}-${kinds.length}`, {
				viewer: { kind: "person", person: ids.person("owner") },
				under: ids.workspace("coding"),
				rows: { kind: "kinds", kinds },
				depth: "here",
				sort: [{ by: "summary", field: "title", dir }],
			});
		assert.throws(() => open([Titled.name], "desc"), /is a text: it sorts ascending/);
		assert.throws(() => open([Titled.name, Numbered.name], "asc"), /holds texts and numbers/);
		assert.equal(open([Numbered.name], "desc").rows.length, 0);
	});

	it("orders by the folded name: case and accents dropped, the id breaking ties", async (t) => {
		const { world, write, put } = await setUp(t);
		await write((tx) => {
			for (const name of ["Zebra", "apple", "Ärger", "Arm"]) put.line(tx, ids.workspace(name), ids.workspace("p2"));
		});
		const view = world.views.open("by-name", {
			viewer: { kind: "person", person: ids.person("owner") },
			under: ids.workspace("p2"),
			depth: "here",
			rows: { kind: "kinds", kinds: [TestArea.name] },
			sort: [{ by: "name", dir: "asc" }],
		});
		assert.deepEqual(view.rows.map(keyOfRef), ["apple", "Ärger", "Arm", "Zebra"]);
	});

	it("a group viewer sees what a person in that group alone would: a private session it is put in, not another", async (t) => {
		const { world, write, put } = await setUp(t);
		await write((tx) => {
			put.line(tx, ids.workspace("shared"), ids.workspace("p1"), { kind: Session.name, private: true });
			put.role(tx, ids.workspace("shared"), { kind: "group", group: ids.group("team") }, "editor");
			put.line(tx, ids.workspace("private"), ids.workspace("p1"), { kind: Session.name, private: true });
			put.role(tx, ids.workspace("private"), { kind: "person", person: ids.person("cy") }, "editor");
		});
		const view = world.views.open("team", specs().get("team-projects")!);
		assert.deepEqual(view.rows.map(keyOfRef), ["shared"]);
	});

	it("a mass change of what rows show tells their windows, though their records are the same", async (t) => {
		const { world, write, put, tables } = await setUp(t);
		await write((tx) => {
			for (let i = 0; i < 16; i++) put.board(tx, ids.thing(`b${i}`), ids.workspace("p1"));
		});
		const view = world.views.open("everything", specs().get("everything")!);
		const told: ViewOp[] = [];
		view.observers.add((op) => told.push(op));
		await write((tx) => {
			for (let i = 0; i < 16; i++)
				tx.update(tables.things, { thing: ids.thing(`b${i}`) }, { touchedAt: ids.epochMs(9000 + i) });
		});
		assert.ok(view.counts.passes > 0);
		// One pass, the rows told whole: the same records, what they show changed.
		assert.deepEqual(
			told.map((op) => op[0]),
			["r"],
		);
	});

	it("a summary's meaning changing re-resolves and rebuilds the views reading it", async (t) => {
		const { world, write, put, tables, summaries } = await setUp(t);
		await write((tx) => {
			sessionsIn(put, tx, ids.workspace("p1"), ["aa", "bb", "cc"]);
			for (const id of ["aa", "bb", "cc"])
				tx.update(
					tables.workspaces,
					{ workspace: ids.workspace(id) },
					{ summary: { answeredAt: ids.epochMs(5) }, summaryVersion: 1 },
				);
		});
		const answered: ViewSpec = {
			viewer: { kind: "person", person: ids.person("ada") },
			rows: { kind: "kinds", kinds: [Session.name] },
			under: ids.workspace("p1"),
			depth: "here",
			// Answered after 0 (the clock at its start).
			where: { op: "within", field: "summary.answeredAt", ms: RECENT_MS },
			sort: [{ by: "name", dir: "asc" }],
		};
		const view = world.views.open("answered", answered);
		assert.deepEqual(view.rows.map(keyOfRef), ["aa", "bb", "cc"]);
		// The kind's next summary judged: every row reads migrated (answeredAt 5 becomes 0), the view built again at once.
		summaries.judge(
			Session.name,
			defineSummary({
				version: 2,
				schema: obj({ answeredAt: opt(int()) }),
				fields: ["answeredAt"],
				migrate: () => ({ answeredAt: ids.epochMs(0) }),
			}),
			context,
		);
		world.views.redeclared();
		assert.deepEqual(view.rows.map(keyOfRef), []);
		await write((tx) =>
			tx.update(
				tables.workspaces,
				{ workspace: ids.workspace("aa") },
				{ summary: { answeredAt: ids.epochMs(9) }, summaryVersion: 2 },
			),
		);
		assert.deepEqual(view.rows.map(keyOfRef), ["aa"]);
	});

	it("a container that lost its last child is ordered by its own name again; removed subtrees keep no names", async (t) => {
		const { world, write, put, tables } = await setUp(t);
		await write((tx) => {
			put.line(tx, ids.workspace("a"), ids.workspace("p1"));
			put.line(tx, ids.workspace("child"), ids.workspace("a"));
			put.board(tx, ids.thing("in-a"), ids.workspace("a"));
			put.board(tx, ids.thing("in-child"), ids.workspace("child"));
			put.line(tx, ids.workspace("m"), ids.workspace("p1"));
			put.board(tx, ids.thing("in-m"), ids.workspace("m"));
		});
		const view = world.views.open("everything", {
			...specs().get("everything")!,
			rows: { kind: "kinds", kinds: [Board.name] },
		});
		const paths = world.views.held().paths;
		await write((tx) => {
			tx.delete(tables.workspaces, { workspace: ids.workspace("child") });
			tx.delete(tables.places, { thing: ids.thing("in-child") });
		});
		await write((tx) => tx.update(tables.workspaces, { workspace: ids.workspace("a") }, { name: "z", sort: "z" }));
		assert.deepEqual(view.rows.map(keyOfRef), ["in-m@m", "in-a@a"]);
		assert.ok(world.views.held().paths <= paths, `${world.views.held().paths} names kept, ${paths} before`);
	});

	it("a commit's tables are applied together, once: a session made and its person put in reach the view in it", async (t) => {
		const { world, write, put, tables } = await setUp(t);
		const view = world.views.open("project-ada", relevant(ids.person("ada"), ids.workspace("p1")));
		let told = 0;
		view.observers.add(() => told++);
		const apply = t.mock.method(world, "apply");
		await write((tx) => {
			put.line(tx, ids.workspace("s-new"), ids.workspace("p1"), { kind: Session.name });
			put.role(tx, ids.workspace("s-new"), { kind: "person", person: ids.person("ada") }, "editor");
			tx.update(tables.workspaces, { workspace: ids.workspace("s-new") }, { touchedAt: ids.epochMs(10) });
		});
		assert.equal(apply.mock.callCount(), 1);
		assert.equal(told, 1);
		assert.ok(view.rows.map(keyOfRef).includes("s-new"));
	});

	it("sorts every number, the largest safe one and negatives too, and missing ones last either way", async (t) => {
		const { world, write, put, tables } = await setUp(t);
		const values: Record<string, number | undefined> = {
			none: undefined,
			one: 1,
			big: Number.MAX_SAFE_INTEGER,
			low: -Number.MAX_SAFE_INTEGER,
		};
		await write((tx) => {
			sessionsIn(put, tx, ids.workspace("p1"), Object.keys(values));
			for (const [id, answeredAt] of Object.entries(values))
				tx.update(
					tables.workspaces,
					{ workspace: ids.workspace(id) },
					{ summary: answeredAt === undefined ? {} : { answeredAt }, summaryVersion: 1 },
				);
		});
		const by = (dir: "asc" | "desc") =>
			world.views
				.open(`n-${dir}`, {
					viewer: { kind: "person", person: ids.person("ada") },
					rows: { kind: "kinds", kinds: [Session.name] },
					under: ids.workspace("p1"),
					depth: "here",
					sort: [{ by: "summary", field: "answeredAt", dir }],
				})
				.rows.map(keyOfRef);
		assert.deepEqual(by("desc"), ["big", "one", "low", "none"]);
		assert.deepEqual(by("asc"), ["low", "one", "big", "none"]);
	});

	it("refuses a summary field a selected kind doesn't declare, a kind with no summary too", async (t) => {
		const { world } = await setUp(t);
		assert.throws(
			() =>
				world.views.open("plain", {
					viewer: { kind: "person", person: ids.person("ada") },
					rows: { kind: "kinds", kinds: [TestArea.name] },
					under: ids.workspace("coding"),
					depth: "here",
					sort: [{ by: "summary", field: "fictional", dir: "asc" }],
				}),
			(error) => isChordError(error, "invalid"),
		);
	});

	it("unread (a read-at before its activity, none stored) and pinned at its fallback mean what they say", async (t) => {
		const { world, write, put, tables } = await setUp(t);
		await write((tx) => {
			sessionsIn(put, tx, ids.workspace("p1"), ["read", "unread", "never"]);
			for (const id of ["read", "unread", "never"])
				tx.update(tables.workspaces, { workspace: ids.workspace(id) }, { touchedAt: ids.epochMs(100) });
			tx.put(tables.marks, { person: ids.person("ada"), row: ids.thing("read"), mark: ReadAt.name, value: 150 });
			tx.put(tables.marks, { person: ids.person("ada"), row: ids.thing("unread"), mark: ReadAt.name, value: 50 });
			tx.put(tables.marks, { person: ids.person("ada"), row: ids.thing("read"), mark: Pinned.name, value: true });
		});
		const base: Omit<ViewSpec, "where"> = {
			viewer: { kind: "person", person: ids.person("ada") },
			rows: { kind: "kinds", kinds: [Session.name] },
			under: ids.workspace("p1"),
			depth: "here",
			sort: [{ by: "name", dir: "asc" }],
		};
		const unread = world.views.open("unread", {
			...base,
			where: { op: "before", mark: ReadAt.name, field: "touchedAt" },
		});
		assert.deepEqual(unread.rows.map(keyOfRef), ["unread"]);
		const notPinned = world.views.open("not-pinned", {
			...base,
			where: { op: "mine", mark: Pinned.name, value: false },
		});
		assert.deepEqual(notPinned.rows.map(keyOfRef), ["never", "unread"]);
	});
});

describe("views, counted", () => {
	for (const [n, held] of [
		[16, false],
		[32, false],
		[32, true],
	] as const) {
		it(`${n} lines made at once (place names held: ${held}) walk no subtree for their names`, async (t) => {
			const { world, caches, put, write } = await setUp(t);
			if (held)
				await write((tx) =>
					put.line(tx, ids.workspace("other-session"), ids.workspace("p2"), { kind: Session.name }),
				);
			world.views.open("other", {
				viewer: { kind: "person", person: ids.person("owner") },
				under: ids.workspace("p2"),
				depth: "here",
				rows: { kind: "kinds", kinds: [Session.name] },
				sort: [],
				...(held ? { group: "where" as const } : {}),
			});
			assert.equal(world.views.held().paths > 0, held);
			// Every row read through index `under` (a subtree's lines).
			const under = caches.workspaces.index("under");
			const get = under.get.bind(under);
			let visited = 0;
			t.mock.method(under, "get", (...args: Parameters<typeof get>) => {
				const rows = get(...args);
				visited += rows.size;
				return rows;
			});
			// A chain of `n` lines, each below the one before, in one commit (a nested subtree put back).
			await write((tx) => {
				let parent = ids.workspace("p1");
				for (let i = 0; i < n; i++) {
					put.line(tx, ids.workspace(`d${i}`), parent);
					parent = ids.workspace(`d${i}`);
				}
			});
			assert.equal(visited, 0);
		});
	}

	it("a summary changed asks each view's spec whether it selects the kind: no walk of the kinds per view", async (t) => {
		const extras = Array.from({ length: 64 }, (_, i) =>
			testNames.workspace(`extra-${i}`, { leaf: true, make: { atLeast: "editor" }, input: obj({}) }),
		);
		const kinds = probeKinds([Session, ...extras], [Pinned, ReadAt]);
		let visited = 0;
		const listed = kinds.catalog.kinds;
		const counted = new Proxy(listed, {
			get: (target, key) => {
				if (key !== Symbol.iterator) return Reflect.get(target, key);
				return function* () {
					for (const kind of target) {
						visited++;
						yield kind;
					}
				};
			},
		});
		const { world, summaries } = await setUp(t, { ...kinds, catalog: { ...kinds.catalog, kinds: counted } });
		for (const [i, kind] of extras.slice(0, 32).entries()) {
			world.views.open(`v${i}`, {
				viewer: { kind: "person", person: ids.person("owner") },
				under: ids.workspace("p1"),
				depth: "here",
				rows: { kind: "kinds", kinds: [kind.name] },
				sort: [],
			});
		}
		visited = 0;
		const next = defineSummary({
			...Session.info.summary!,
			version: 2,
			migrate: () => ({ answeredAt: ids.epochMs(0) }),
		});
		world.views.redeclaredFor(summaries.notify(new Map([[Session.name, next]]), context));
		assert.equal(visited, 0);
	});

	// The kept-end order (a row carries its order as fields): a key compares as its projected id does, `<thing>@<workspace>` for a link.
	it("orders rows of equal fields by their ids, code unit by code unit", async (t) => {
		const { world, write, put, tables } = await setUp(t);
		await write((tx) => {
			for (const thing of ["t1-", "t10", "t1"]) {
				put.board(tx, ids.thing(thing), ids.workspace("p1"));
				tx.update(tables.things, { thing: ids.thing(thing) }, { name: "same" });
			}
		});
		const view = world.views.open("same", {
			...specs().get("everything")!,
			depth: "everything",
			group: undefined,
			rows: { kind: "kinds", kinds: [Board.name] },
		});
		// A prefix first, then '-' before '0'.
		assert.deepEqual(
			view.rows.map((ref) => view.project(ref).row),
			["t1", "t1-", "t10"],
		);
		// More placed by a settle's search (no build): "t1-a" after "t1-", "t1@" last ('@' after '0').
		await write((tx) => {
			for (const thing of ["t1@", "t1-a"]) {
				put.board(tx, ids.thing(thing), ids.workspace("p1"));
				tx.update(tables.things, { thing: ids.thing(thing) }, { name: "same" });
			}
		});
		assert.deepEqual(
			view.rows.map((ref) => view.project(ref).row),
			["t1", "t1-", "t1-a", "t10", "t1@"],
		);
	});

	// A missing number is its own order field, so it sorts last either way.
	it("carries a missing number as its own field: last ascending, and so in its projected order too", async (t) => {
		const { world, write, put, tables } = await setUp(t);
		await write((tx) => {
			sessionsIn(put, tx, ids.workspace("p1"), ["aa", "bb", "cc"]);
			tx.update(
				tables.workspaces,
				{ workspace: ids.workspace("aa") },
				{ summary: { answeredAt: ids.epochMs(5) }, summaryVersion: 1 },
			);
			tx.update(
				tables.workspaces,
				{ workspace: ids.workspace("cc") },
				{ summary: { answeredAt: ids.epochMs(1) }, summaryVersion: 1 },
			);
		});
		const view = world.views.open("answered-asc", {
			viewer: { kind: "person", person: ids.person("owner") },
			rows: { kind: "kinds", kinds: [Session.name] },
			under: ids.workspace("p1"),
			depth: "here",
			sort: [{ by: "summary", field: "answeredAt", dir: "asc" }],
		});
		const projected = view.rows.map((ref) => view.project(ref));
		assert.deepEqual(
			projected.map(({ row, m1, n1 }) => [row, m1, n1]),
			[
				["cc", false, 1],
				["aa", false, 5],
				["bb", true, 0],
			],
		);
		assert.ok(projected.every((row, i) => i === 0 || SelectionRowOrder.compare(projected[i - 1]!, row) < 0));
	});

	// The place key per viewer (round 4, Opus S2): a person's comparisons read their memoized key of a container.
	it("a comparison over a person's view grouped by place builds no place key: a row changed reads the memo", async (t) => {
		const { world, write, put, tables } = await setUp(t);
		await write((tx) => {
			for (let i = 0; i < 64; i++) put.line(tx, ids.workspace(`s${i}`), PROJECTS[i % 4]!, { kind: Session.name });
		});
		const view = world.views.open("places-cy", specs().get("places-cy")!);
		assert.equal(view.rows.length, 64);
		const pathNames = t.mock.method(world.views, "pathNames");
		const { compared } = view.counts;
		await write((tx) =>
			tx.update(
				tables.workspaces,
				{ workspace: ids.workspace("s9") },
				{ name: "zz", sort: "zz", touchedAt: ids.epochMs(1) },
			),
		);
		assert.ok(view.counts.compared - compared >= 6, `${view.counts.compared - compared} comparisons`);
		assert.equal(pathNames.mock.callCount(), 0);
		// Last in its place's group (p1), by its new name.
		const p1 = view.rows.filter((ref) => !isThing(ref) && ref.parent === "p1");
		assert.equal(keyOfRef(p1.at(-1)!), "s9");
	});

	it("names a container in a person's place key only while they are present there, and tells of it no other way", async (t) => {
		const { world, write, put, tables } = await setUp(t);
		await write((tx) => {
			put.line(tx, ids.workspace("s0"), ids.workspace("p1"), { kind: Session.name });
			put.role(tx, ids.workspace("s0"), { kind: "person", person: ids.person("cy") }, "editor");
			tx.update(
				tables.workspaces,
				{ workspace: ids.workspace("p1") },
				{ name: "Project One", sort: foldName("Project One") },
			);
		});
		const view = world.views.open("places-cy", specs().get("places-cy")!);
		const key = () => view.project(view.rows.find((ref) => keyOfRef(ref) === "s0")!).g;
		assert.equal(key(), ["coding", "project one"].join("\u0001"));
		// Cy's None row at p1 (she comes from Pi): present in s0 alone (her own row there), which stands in Coding now.
		await write((tx) => put.role(tx, ids.workspace("p1"), { kind: "person", person: ids.person("cy") }, "none"));
		assert.equal(key(), "coding");
		assert.ok(world.views.held().paths > 0);
	});

	it("a comparison builds no lookup key: things in leaves, grouped by place, read their places by one reused key", async (t) => {
		const { world, write, put, tables, caches } = await setUp(t);
		await write((tx) => {
			for (let i = 0; i < 128; i++) {
				put.line(tx, ids.workspace(`leaf${i}`), ids.workspace("pi"), { kind: Session.name });
				put.board(tx, ids.thing(`b${i}`), ids.workspace(`leaf${i}`));
			}
		});
		const view = world.views.open("everything", {
			...specs().get("everything")!,
			depth: "everything",
			rows: { kind: "kinds", kinds: [Board.name] },
		});
		assert.equal(view.rows.length, 128);
		const keys = new Set<object>();
		const get = caches.workspaces.get.bind(caches.workspaces);
		t.mock.method(caches.workspaces, "get", (key: { readonly workspace: WorkspaceId }) => {
			if (key.workspace.startsWith("leaf")) keys.add(key);
			return get(key);
		});
		const { compared } = view.counts;
		await write((tx) => tx.update(tables.things, { thing: ids.thing("b7") }, { name: "b7-renamed" }));
		const comparisons = view.counts.compared - compared;
		// The flush's and the evaluation's own reads of the changed row's place (a few, once each), the comparisons'
		// one reused key, and the role walk's (who is present where: `AccessRules`' reused key): no key made per
		// comparison.
		assert.ok(comparisons >= 7 && keys.size <= 5, `${keys.size} keys for ${comparisons} comparisons`);
	});

	it("an empty view filled by many rows at once is one sorted batch, and every comparison is counted", async (t) => {
		const { world, write, put, tables } = await setUp(t);
		const view = world.views.open("project-ada", relevant(ids.person("ada"), ids.workspace("p1")));
		await write((tx) =>
			sessionsIn(
				put,
				tx,
				ids.workspace("p1"),
				Array.from({ length: 512 }, (_, i) => `s${511 - i}`),
			),
		);
		assert.equal(view.rows.length, 0);
		const { passes, sorted } = view.counts;
		await write((tx) => {
			for (let i = 0; i < 512; i++)
				tx.put(tables.marks, {
					person: ids.person("ada"),
					row: ids.thing(`s${i}`),
					mark: Pinned.name,
					value: true,
				});
		});
		assert.equal(view.rows.length, 512);
		// One pass: the 512 sorted once (about n log2 n comparisons, counted), no splice per row.
		assert.equal(view.counts.passes - passes, 1);
		const sorting = view.counts.sorted - sorted;
		assert.ok(sorting > 512 && sorting < 512 * 12, `${sorting} sorted`);
	});

	it("an `and` plans through one of its conditions: 2 of 512 evaluated", async (t) => {
		const { world, write, put, tables } = await setUp(t);
		await write((tx) => {
			sessionsIn(
				put,
				tx,
				ids.workspace("p1"),
				Array.from({ length: 512 }, (_, i) => `s${i}`),
			);
			for (const id of ["s3", "s300"])
				tx.update(
					tables.workspaces,
					{ workspace: ids.workspace(id) },
					{ attention: "working", summary: { answeredAt: ids.epochMs(7) }, summaryVersion: 1 },
				);
		});
		const view = world.views.open("busy", {
			viewer: { kind: "person", person: ids.person("ada") },
			rows: { kind: "kinds", kinds: [Session.name] },
			under: ids.workspace("p1"),
			depth: "here",
			where: {
				op: "and",
				conditions: [
					// Answered after 0 (the clock at its start).
					{ op: "within", field: "summary.answeredAt", ms: RECENT_MS },
					{ op: "attention", values: ["working"] },
				],
			},
			sort: [{ by: "name", dir: "asc" }],
		});
		assert.deepEqual(view.rows.map(keyOfRef), ["s3", "s300"]);
		assert.equal(view.counts.evaluated, 2);
	});

	it("a presence change at a child of a view's scope re-checks its row, and builds nothing again", async (t) => {
		const { world, write, put } = await setUp(t);
		const view = world.views.open("projects-ada", specs().get("projects-ada")!);
		const { evaluated } = view.counts;
		await write((tx) => put.role(tx, ids.workspace("p2"), { kind: "person", person: ids.person("ada") }, "editor"));
		assert.equal(view.counts.evaluated - evaluated, 1);
	});

	it("a move rebuilds the views at and below it, reaches those above its two places by their rows, no other", async (t) => {
		const { world, write, put } = await setUp(t);
		await write((tx) => {
			put.line(tx, ids.workspace("s1"), ids.workspace("p0"), { kind: Session.name });
			put.line(tx, ids.workspace("s2"), ids.workspace("p3"), { kind: Session.name });
			put.role(tx, ids.workspace("coding"), { kind: "person", person: ids.person("ada") }, "editor");
		});
		const views = new Map<string, View>();
		const told = new Map<string, number>();
		const open = (id: string, spec: ViewSpec) => {
			const view = world.views.open(id, spec);
			views.set(id, view);
			told.set(id, 0);
			view.observers.add(() => told.set(id, told.get(id)! + 1));
		};
		const sessionsIn = (under: WorkspaceId, depth: ViewSpec["depth"] = "here"): ViewSpec => ({
			viewer: { kind: "person", person: ids.person("ada") },
			rows: { kind: "kinds", kinds: [Session.name] },
			under,
			depth,
			sort: [{ by: "name", dir: "asc" }],
		});
		open("old-parent", sessionsIn(ids.workspace("p0")));
		open("new-parent", sessionsIn(ids.workspace("p1")));
		open("elsewhere", sessionsIn(ids.workspace("p3")));
		open("coding", sessionsIn(ids.workspace("coding"), "below"));
		const evaluated = views.get("elsewhere")!.counts.evaluated;
		await write((tx) => put.move(tx, ids.workspace("s1"), ids.workspace("p1")));
		assert.deepEqual(
			views.get("old-parent")!.rows.map(keyOfRef),
			[],
			"the view at the old parent loses the moved session",
		);
		assert.deepEqual(views.get("new-parent")!.rows.map(keyOfRef), ["s1"]);
		assert.deepEqual([...views.get("coding")!.rows.map(keyOfRef)].sort(), ["s1", "s2"]);
		assert.ok(told.get("old-parent")! > 0 && told.get("new-parent")! > 0);
		// The view of the other project is neither told nor evaluated anything.
		assert.equal(told.get("elsewhere"), 0);
		assert.equal(views.get("elsewhere")!.counts.evaluated, evaluated);
	});

	it("a folder holding others renamed rebuilds the views ordering by places over or under it, no other (page audit)", async (t) => {
		const { world, write, put, tables } = await setUp(t);
		await write((tx) => {
			put.line(tx, ids.workspace("f0"), ids.workspace("p0"));
			put.line(tx, ids.workspace("s0"), ids.workspace("f0"), { kind: Session.name });
			put.line(tx, ids.workspace("s3"), ids.workspace("p3"), { kind: Session.name });
		});
		const views = new Map<string, View>();
		const told = new Map<string, number>();
		const open = (id: string, under: WorkspaceId) => {
			const view = world.views.open(id, {
				viewer: { kind: "person", person: ids.person("cy") },
				rows: { kind: "kinds", kinds: [Session.name] },
				under,
				depth: "below",
				sort: [{ by: "name", dir: "asc" }],
				group: "where",
			});
			views.set(id, view);
			told.set(id, 0);
			view.observers.add(() => told.set(id, told.get(id)! + 1));
		};
		open("above", ids.workspace("coding"));
		open("at", ids.workspace("f0"));
		open("elsewhere", ids.workspace("p3"));
		const evaluated = new Map([...views].map(([id, view]) => [id, view.counts.evaluated]));
		await write((tx) => tx.update(tables.workspaces, { workspace: ids.workspace("p0") }, { name: "zz", sort: "zz" }));
		// The views whose rows' place keys hold the renamed name are built again.
		assert.ok(views.get("above")!.counts.evaluated > evaluated.get("above")!, "the view above is built again");
		assert.deepEqual([...views.get("above")!.rows.map(keyOfRef)], ["s3", "s0"], "ordered by the new place name");
		assert.ok(views.get("at")!.counts.evaluated > evaluated.get("at")!, "the view below is built again");
		// One in a subtree the rename doesn't reach is neither told nor evaluated anything.
		assert.equal(told.get("elsewhere"), 0, "the view in another subtree is told nothing");
		assert.equal(views.get("elsewhere")!.counts.evaluated, evaluated.get("elsewhere"));
	});

	it("a World closed leaves no feed of its views on caches that outlive it: its views and itself collected", async (t) => {
		const { fresh } = await setUp(t);
		const worlds: WeakRef<object>[] = [];
		const round = () => {
			const other = fresh();
			other.views.open("one", relevant(ids.person("ada"), ids.workspace("p1")));
			worlds.push(new WeakRef(other));
			other.close();
		};
		for (let i = 0; i < 8; i++) round();
		assert.ok(await collected(worlds), "a closed World is still held by the caches' feeds");
	});
});

describe("a view ordered by places, where a commit reaches a few of its many rows", () => {
	/** Forty sessions in p0 and two in p1, named apart from their ids: Ada has a role of her own in each. */
	async function many(t: TestContext) {
		const p = await setUp(t);
		await p.write((tx) => {
			// Coding's team is out of it: Ada is present in the sessions alone.
			tx.delete(p.tables.roles, {
				at: ids.workspace("coding"),
				partyKey: partyKey({ kind: "group", group: ids.group("team") }),
			});
			for (let i = 0; i < 42; i++) {
				const id = ids.workspace(`s${i}`);
				sessionsIn(p.put, tx, ids.workspace(i < 40 ? "p0" : "p1"), [id]);
				tx.update(p.tables.workspaces, { workspace: id }, { name: `n${i}`, sort: `n${i}` });
			}
			// Before every id by name, after by none: a row looked for by the wrong one of the two is not found.
			tx.update(p.tables.workspaces, { workspace: ids.workspace("p1") }, { name: "a", sort: "a" });
		});
		const open = (person: string) =>
			p.world.views.open(person, {
				viewer: { kind: "person", person: ids.person(person) },
				rows: { kind: "kinds", kinds: [Session.name] },
				under: ids.workspace("pi"),
				depth: "everything",
				group: "where",
				sort: [{ by: "name", dir: "asc" }],
			});
		/** Whether `view`'s rows are those of one a fresh World opens. */
		const asAnew = (view: View, what: string) => {
			const other = p.fresh();
			const oracle = other.views.open("oracle", view.spec);
			// The ids first: a row left behind of a thing gone has nothing to project.
			assert.deepEqual(view.rows.map(keyOfRef), oracle.rows.map(keyOfRef), what);
			assert.deepEqual(
				view.rows.map((ref) => view.project(ref)),
				oracle.rows.map((ref) => oracle.project(ref)),
				what,
			);
			other.close();
		};
		return { ...p, open, asAnew };
	}
	const ADA = { kind: "person", person: ids.person("ada") } as const;

	it("places the rows below a place holding them anew once the viewer is present there, and once they aren't", async (t) => {
		const { write, put, tables, open, asAnew } = await many(t);
		const view = open("ada");
		assert.equal(view.rows.length, 42);
		await write((tx) => put.role(tx, ids.workspace("p1"), ADA, "viewer"));
		asAnew(view, "p1 by its name");
		await write((tx) => tx.delete(tables.roles, { at: ids.workspace("p1"), partyKey: partyKey(ADA) }));
		asAnew(view, "p1 by its id again");
	});

	it("takes out the sessions of a place cut before what is below it is cleared, a person's and an owner's", async (t) => {
		const { write, tables, open, asAnew } = await many(t);
		const views = [open("ada"), open("owner")];
		await write((tx) => tx.delete(tables.workspaces, { workspace: ids.workspace("p1") }));
		for (const view of views) {
			assert.equal(view.rows.length, 40, "the two below the cut line are gone");
			asAnew(view, "after the cut");
		}
	});

	it("finds the last row of a place that left in the commit taking the viewer's presence there: removed, moved", async (t) => {
		for (const [what, how] of [
			["session", "moved"],
			["board", "removed"],
			["board", "moved"],
		] as const) {
			const { world, write, put, tables, open, asAnew } = await many(t);
			await write((tx) => {
				put.line(tx, ids.workspace("p5"), ids.workspace("coding"));
				// First by its name, last by its id.
				tx.update(tables.workspaces, { workspace: ids.workspace("p5") }, { name: "0", sort: "0" });
				put.role(tx, ids.workspace("p5"), ADA, "viewer");
				if (what === "session") sessionsIn(put, tx, ids.workspace("p5"), ["only"]);
				else put.board(tx, ids.thing("only"), ids.workspace("p5"));
				// Names on both sides of its own.
				for (let i = 0; i < 40; i++) {
					const board = ids.thing(i % 2 === 0 ? `a${i}` : `z${i}`);
					put.board(tx, board, ids.workspace("p0"));
					put.role(tx, board, ADA, "viewer");
				}
			});
			const kinds = [what === "session" ? Session.name : Board.name];
			const list = world.views.open(what, { ...open("ada").spec, rows: { kind: "kinds", kinds } });
			assert.ok(list.rows.some((ref) => keyOfRef(ref).startsWith("only")));
			await write((tx) => {
				tx.delete(tables.roles, { at: ids.workspace("p5"), partyKey: partyKey(ADA) });
				if (what === "session") put.move(tx, ids.workspace("only"), ids.workspace("p2"));
				else if (how === "removed") {
					tx.delete(tables.places, { thing: ids.thing("only") });
					tx.delete(tables.things, { thing: ids.thing("only") });
				} else tx.update(tables.places, { thing: ids.thing("only") }, { workspace: ids.workspace("p2") });
			});
			asAnew(list, `the last ${what} ${how}`);
		}
	});

	it("takes out what is deleted in a place the same commit moves out of the list's workspace, and what moves on from it", async (t) => {
		const { world, write, put, tables, asAnew } = await many(t);
		await write((tx) => {
			put.role(tx, ids.workspace("coding"), ADA, "viewer");
			for (let i = 0; i < 40; i++) put.board(tx, ids.thing(`b${i}`), ids.workspace("p0"));
			put.board(tx, ids.thing("deleted"), ids.workspace("p1"));
			put.board(tx, ids.thing("moved on"), ids.workspace("s41"));
		});
		const spec = (sort: ViewSpec["sort"]): ViewSpec => ({
			viewer: ADA,
			rows: { kind: "kinds", kinds: [Board.name] },
			under: ids.workspace("coding"),
			depth: "everything",
			sort,
		});
		const views = [
			world.views.open("by name", spec([{ by: "name", dir: "asc" }])),
			world.views.open("by where", spec([{ by: "where", dir: "asc" }])),
		];
		for (const view of views) assert.equal(view.rows.length, 42);
		await write((tx) => {
			put.move(tx, ids.workspace("p1"), ids.workspace("pi"));
			tx.delete(tables.places, { thing: ids.thing("deleted") });
			tx.delete(tables.things, { thing: ids.thing("deleted") });
			tx.update(tables.places, { thing: ids.thing("moved on") }, { workspace: ids.workspace("pi") });
		});
		for (const view of views) {
			assert.equal(view.rows.length, 40, "the board deleted and the one moved on, out of the place moved");
			asAnew(view, "after the commit");
		}
	});

	it("takes out the sessions of a place archived with them in one commit, and puts them back", async (t) => {
		const { archive, open, asAnew } = await many(t);
		const views = [open("ada"), open("owner")];
		await archive(ids.workspace("coding"), ids.workspace("p1"), true);
		for (const view of views) {
			assert.equal(view.rows.length, 40, "the two archived with their place are gone");
			asAnew(view, "after the archive");
		}
		await archive(ids.workspace("coding"), ids.workspace("p1"), false);
		for (const view of views) asAnew(view, "after the restore");
	});
});

describe("views and what a commit removes or redeclares", () => {
	it("cutting a view's scope empties it in the cut's commit, as a fresh World builds it", async (t) => {
		const { world, fresh, write, tables } = await setUp(t);
		const spec = specs().get("projects-owner")!;
		const live = world.views.open("held", spec);
		const before = live.rows.length;
		let told = 0;
		live.observers.add(() => told++);
		// The container cut (its line gone; the lines below stay until the removal's clear sweeps them).
		await write((tx) => tx.delete(tables.workspaces, { workspace: ids.workspace("coding") }));
		const other = fresh();
		const built = other.views.open("oracle", spec).rows.length;
		other.close();
		assert.deepEqual([before, live.rows.length, built, told], [PROJECTS.length, 0, 0, 1]);
	});

	it("cutting a leaf takes the things linked there out of every view above it in the cut's commit", async (t) => {
		const { world, fresh, write, tables, put } = await setUp(t);
		await write((tx) => put.board(tx, ids.thing("board"), ids.workspace("p1")));
		const spec: ViewSpec = {
			viewer: { kind: "person", person: ids.person("owner") },
			under: ids.workspace("pi"),
			depth: "everything",
			rows: { kind: "kinds", kinds: [Board.name] },
			sort: [],
		};
		const live = world.views.open("held", spec);
		let told = 0;
		live.observers.add(() => told++);
		const before = live.rows.length;
		await write((tx) => tx.delete(tables.workspaces, { workspace: ids.workspace("p1") }));
		const other = fresh();
		const built = other.views.open("oracle", spec).rows.length;
		other.close();
		assert.deepEqual([before, live.rows.length, built, told], [1, 0, 0, 1]);
	});

	it("a workspace kinds' change rebuilds the open views with the new catalog", async (t) => {
		const kinds: { -readonly [K in keyof typeof KINDS]: (typeof KINDS)[K] } = { ...KINDS };
		const { world, fresh, write, put } = await setUp(t, kinds);
		await write((tx) => put.line(tx, ids.workspace("s"), ids.workspace("p1"), { kind: Session.name }));
		const spec: ViewSpec = {
			viewer: { kind: "person", person: ids.person("owner") },
			under: ids.workspace("p1"),
			depth: "here",
			rows: { kind: "kinds", kinds: [Session.name] },
			sort: [],
		};
		const live = world.views.open("held", spec);
		const before = live.rows.length;
		// The session kind's plugin gone: the catalog without it.
		kinds.catalog = probeKinds([], [Pinned, ReadAt]).catalog;
		world.catalogChanged([]);
		const other = fresh();
		const built = other.views.open("oracle", spec).rows.length;
		other.close();
		assert.deepEqual([before, live.rows.length, built], [1, 0, 0]);
	});

	it("a summary's change reaches a view that no longer resolved: the change restoring its field rebuilds it", async (t) => {
		const { world, fresh, write, put, summaries } = await setUp(t);
		await write((tx) => put.line(tx, ids.workspace("s"), ids.workspace("p1"), { kind: Session.name }));
		const spec: ViewSpec = {
			viewer: { kind: "person", person: ids.person("owner") },
			under: ids.workspace("p1"),
			depth: "here",
			rows: { kind: "kinds", kinds: [Session.name] },
			sort: [{ by: "summary", field: "answeredAt", dir: "desc" }],
		};
		const live = world.views.open("held", spec);
		let told = 0;
		live.observers.add(() => told++);
		t.mock.method(console, "error", () => {});
		const before = live.rows.length;
		// The kind declares no summary: `answeredAt` is no field of it, the view holds nothing.
		summaries.judge(Session.name, undefined, context);
		world.views.redeclaredFor([Session.name]);
		const during = live.rows.length;
		summaries.judge(Session.name, Session.info.summary, context);
		world.views.redeclaredFor([Session.name]);
		const other = fresh();
		const built = other.views.open("oracle", spec).rows.length;
		other.close();
		assert.deepEqual([before, during, live.rows.length, built, told], [1, 0, 1, 1, 2]);
	});

	it("a workspace kind's summary changed, the catalog alike: only the views selecting that kind are rebuilt", async (t) => {
		const kinds: { -readonly [K in keyof typeof KINDS]: (typeof KINDS)[K] } = { ...KINDS };
		const { world, write, put, summaries } = await setUp(t, kinds);
		await write((tx) => {
			for (let i = 0; i < 8; i++) {
				put.line(tx, ids.workspace(`s${i}`), ids.workspace("p1"), { kind: Session.name });
				put.board(tx, ids.thing(`b${i}`), ids.workspace("p1"));
			}
		});
		const spec = (kind: KindName): ViewSpec => ({
			viewer: { kind: "person", person: ids.person("owner") },
			under: ids.workspace("p1"),
			depth: "here",
			rows: { kind: "kinds", kinds: [kind] },
			sort: [],
		});
		const sessions = world.views.open("sessions", spec(Session.name));
		const boards = world.views.open("boards", spec(Board.name));
		const told = [0, 0];
		sessions.observers.add(() => told[0]!++);
		boards.observers.add(() => told[1]!++);
		const evaluated = boards.counts.evaluated;
		const next = defineSummary({
			...Session.info.summary!,
			version: 2,
			migrate: () => ({ answeredAt: ids.epochMs(0) }),
		});
		kinds.catalog = probeKinds(
			[
				testNames.workspace("view-session", {
					leaf: true,
					make: { atLeast: "editor" },
					input: obj({}),
					summary: next,
				}),
			],
			[Pinned, ReadAt],
		).catalog;
		// What the store's workspace kinds' handler does: the summaries judged, the catalog built again.
		world.catalogChanged(summaries.notify(new Map([[Session.name, next]]), context));
		assert.deepEqual([told, boards.counts.evaluated - evaluated], [[1, 0], 0]);
	});

	it("a view whose mark is no longer declared keeps no copy of it", async (t) => {
		const marks = new Map(KINDS.marks);
		const { world, write, tables, put } = await setUp(t, { ...KINDS, marks });
		await write((tx) => {
			for (let i = 0; i < 32; i++) {
				put.line(tx, ids.workspace(`s${i}`), ids.workspace("p1"), { kind: Session.name });
				tx.put(tables.marks, {
					person: ids.person("owner"),
					row: ids.thing(`s${i}`),
					mark: Pinned.name,
					value: true,
				});
			}
		});
		const view = world.views.open("pinned", {
			viewer: { kind: "person", person: ids.person("owner") },
			under: ids.workspace("p1"),
			depth: "here",
			rows: { kind: "kinds", kinds: [Session.name] },
			where: { op: "mine", mark: Pinned.name, value: true },
			sort: [],
		});
		const before = world.views.held().marks;
		marks.delete(Pinned.name);
		t.mock.method(console, "error", () => {});
		world.views.redeclared();
		assert.deepEqual([before, view.readsMark(Pinned.name), world.views.held().marks], [32, false, 0]);
	});
});

describe("a children list's level and its rows (Astra, round 1)", () => {
	const asker = { kind: "person", person: ids.person("ann") } as const;
	const by = { kind: "plugin", plugin: ids.plugin("test.maker") } as const;
	const ann = {
		person: ids.person("ann"),
		name: "Ann",
		owner: 1,
		madeBy: by,
		madeByKey: sourceKey({ kind: "plugin", plugin: ids.plugin("test.maker") }),
	} as const;
	const quiet = { advance() {}, end() {} };

	// Astra 3: projecting walked the mark registry and put each fallback on every row.
	it("carries on each row only the marks its viewer has stored, however many marks are declared", async (t) => {
		const marks = [
			plugin("coding").mark("pin", bool(), false),
			plugin("coding").mark("read", bool(), false),
			plugin("notes").mark("star", bool(), false),
		];
		const { world, put, write, tables } = await probe(t, probeKinds([], marks));
		await write((tx) => {
			put.line(tx, ids.workspace("pi"));
			tx.put(tables.persons, ann);
			// The owner's Admin row at Pi, as the store writes it with the owner flag.
			put.role(tx, ids.workspace("pi"), asker, "admin");
		});
		for (let batch = 0; batch < 10; batch++) {
			await write((tx) => {
				for (let i = 1000 * batch; i < 1000 * (batch + 1); i++)
					put.line(tx, ids.workspace(`w${i}`), ids.workspace("pi"));
			});
		}
		await write((tx) =>
			tx.put(tables.marks, { person: ids.person("ann"), row: ids.thing("w0"), mark: "coding.pin", value: true }),
		);
		const held = (await world.attachChildren({ viewer: asker, workspace: ids.workspace("pi") }, quiet))!;
		assert.equal(held.value.length, 10_000);
		let entries = 0;
		for (const ref of held.value) {
			assert.ok(!isThing(ref));
			const { presence } = held.projectChild(ref);
			if (presence.kind === "present") entries += Object.keys(presence.marks).length;
		}
		held.detach();
		assert.equal(entries, 1);
	});

	// Astra 6: a pin evaluated its row in every view of its person, wherever it sat.
	it("evaluates a mark's row only in its person's views whose scope can hold it", async (t) => {
		const pin = testNames.mark("pinned", bool(), false);
		const { world, put, write, tables } = await probe(t, probeKinds([], [pin]));
		await write((tx) => {
			put.line(tx, ids.workspace("pi"));
			tx.put(tables.persons, ann);
			// The owner's Admin row at Pi, as the store writes it with the owner flag.
			put.role(tx, ids.workspace("pi"), asker, "admin");
			for (let i = 0; i < 12; i++) {
				put.line(tx, ids.workspace(`p${i}`), ids.workspace("pi"));
				put.line(tx, ids.workspace(`s${i}`), ids.workspace(`p${i}`));
			}
		});
		const holds = await Promise.all(
			Array.from(
				{ length: 12 },
				async (_, i) => (await world.attachChildren({ viewer: asker, workspace: ids.workspace(`p${i}`) }, quiet))!,
			),
		);
		const before = holds.map((hold) => hold.view.counts.evaluated);
		await write((tx) =>
			tx.put(tables.marks, { person: ids.person("ann"), row: ids.thing("s0"), mark: pin.name, value: true }),
		);
		assert.deepEqual(
			holds.map((hold, i) => hold.view.counts.evaluated - before[i]!),
			[1, ...Array(11).fill(0)],
		);
		for (const hold of holds) hold.detach();
	});

	it("is built again when a registered workspace kind's summary in use changes (its rows' summaries read anew)", async (t) => {
		const { world, put, write, tables } = await probe(t);
		await write((tx) => {
			put.line(tx, ids.workspace("pi"));
			put.line(tx, ids.workspace("a"), ids.workspace("pi"));
			tx.put(tables.persons, ann);
			// The owner's Admin row at Pi, as the store writes it with the owner flag.
			put.role(tx, ids.workspace("pi"), asker, "admin");
		});
		let told = 0;
		const held = (await world.attachChildren(
			{ viewer: asker, workspace: ids.workspace("pi") },
			{
				advance: () => {
					told++;
				},
				end() {},
			},
		))!;
		world.views.redeclaredFor([TestArea.name]);
		assert.equal(told, 1);
		held.detach();
	});

	// Astra 4: a workspace whose kind no plugin registers dropped out of its parent's level.
	it("keeps a workspace of a kind no plugin registers in its parent's level, the way to what is below it", async (t) => {
		const { world, put, write, tables } = await probe(t);
		await write((tx) => {
			put.line(tx, ids.workspace("pi"));
			put.line(tx, ids.workspace("project"), ids.workspace("pi"), { kind: ids.kind("absent.project") });
			put.line(tx, ids.workspace("notes"), ids.workspace("project"));
			tx.put(tables.persons, ann);
			// The owner's Admin row at Pi, as the store writes it with the owner flag.
			put.role(tx, ids.workspace("pi"), asker, "admin");
		});
		const level = async (workspace: WorkspaceId) => {
			const held = (await world.attachChildren({ viewer: asker, workspace }, quiet))!;
			const names = held.value.map((ref) => held.project(ref).name);
			held.detach();
			return names;
		};
		assert.deepEqual(await level(ids.workspace("project")), ["notes"]);
		assert.deepEqual(await level(ids.workspace("pi")), ["project"]);
	});
});

describe("a move's reach (Astra, ERNDL-1343 round 1)", () => {
	it("reaches a session-only view above once, reading none of the moved session's links", async (t) => {
		const { world, write, put } = await setUp(t);
		await write((tx) => {
			put.line(tx, ids.workspace("s"), ids.workspace("p0"), { kind: Session.name });
			for (let i = 0; i < 32; i++) put.board(tx, ids.thing(`b${i}`), ids.workspace("s"));
		});
		const v = world.views.open("sessionsOnly", specs().get("newest-owner")!);
		const selects = t.mock.method(v, "selects");
		await write((tx) => put.move(tx, ids.workspace("s"), ids.workspace("p1")));
		assert.ok(v.rows.some((ref) => keyOfRef(ref) === "s"));
		assert.equal(
			selects.mock.calls.filter(({ arguments: args }) => args[0] === "thing").length,
			0,
			"a sessions-only view reads no boards",
		);
	});
});

describe("a view's time windows", () => {
	/** The owner's view of the sessions right in p1 passing `where`, newest first (the owner sees every line). */
	const windowed = (where: ViewSpec["where"]): ViewSpec => ({
		viewer: { kind: "person", person: ids.person("owner") },
		rows: { kind: "kinds", kinds: [Session.name] },
		under: ids.workspace("p1"),
		depth: "here",
		where,
		sort: [{ by: "touchedAt", dir: "desc" }],
	});
	/** A window of 300 ms: at the clock's start (1000), rows touched after 700. */
	const WINDOW_MS = 300;
	const recent = windowed({ op: "within", field: "touchedAt", ms: WINDOW_MS });

	/** Sessions in p1, each touched at its time (and with its attention, when given). */
	async function touched(
		p: Awaited<ReturnType<typeof setUp>>,
		sessions: Readonly<Record<string, number>>,
		attention: Readonly<Record<string, "working">> = {},
	) {
		await p.write((tx) => {
			sessionsIn(p.put, tx, ids.workspace("p1"), Object.keys(sessions));
			for (const [id, at] of Object.entries(sessions))
				tx.update(
					p.tables.workspaces,
					{ workspace: ids.workspace(id) },
					{ touchedAt: ids.epochMs(at), attention: attention[id] ?? "none" },
				);
		});
	}

	it("lists a row inside its window, and takes it out as the window ends, told as one splice", async (t) => {
		const p = await setUp(t);
		// At 1000, a window of 300: 900 and 750 in, 650 out.
		await touched(p, { s1: 900, s2: 750, s3: 650 });
		const view = p.world.views.open("recent", recent);
		assert.deepEqual(view.rows.map(keyOfRef), ["s1", "s2"], "inside the window at 1000: 900 and 750");
		assert.equal(p.world.views.held().expiring, 2, "the two rows kept through the window are queued");
		const told: ViewOp[] = [];
		view.observers.add((op) => told.push(op));
		p.clock.advance(49);
		assert.deepEqual(view.rows.map(keyOfRef), ["s1", "s2"], "s2's window ends at 1050");
		p.clock.advance(1);
		assert.deepEqual(view.rows.map(keyOfRef), ["s1"], "s2 left as its window ended at 1050");
		assert.deepEqual(told, [["p", [], 1, 1, []]]);
		assert.equal(p.world.views.held().expiring, 1);
		p.clock.advance(150);
		assert.deepEqual(view.rows.map(keyOfRef), []);
		assert.equal(p.world.views.held().expiring, 0);
		assert.equal(p.clock.armed, 0);
	});

	it("keeps a row touched again, its time moved, not added", async (t) => {
		const p = await setUp(t);
		await touched(p, { s1: 900, s2: 750 });
		const view = p.world.views.open("recent", recent);
		await p.write((tx) =>
			tx.update(p.tables.workspaces, { workspace: ids.workspace("s2") }, { touchedAt: ids.epochMs(1000) }),
		);
		assert.equal(p.world.views.held().expiring, 2);
		p.clock.advance(250);
		assert.deepEqual(view.rows.map(keyOfRef), ["s2"], "s1's window ended at 1200, s2's is at 1300");
		p.clock.advance(50);
		assert.deepEqual(view.rows.map(keyOfRef), []);
	});

	it("evaluates the whole where again: a row an `or` keeps otherwise stays, one an `and` needs leaves", async (t) => {
		const p = await setUp(t);
		await touched(p, { s1: 900, s2: 900 }, { s1: "working" });
		const window: Condition = { op: "within", field: "touchedAt", ms: WINDOW_MS };
		const busy: Condition = { op: "attention", values: ["working"] };
		const either = p.world.views.open("either", windowed({ op: "or", conditions: [window, busy] }));
		const both = p.world.views.open("both", windowed({ op: "and", conditions: [window, busy] }));
		assert.deepEqual(either.rows.map(keyOfRef), ["s1", "s2"]);
		assert.deepEqual(both.rows.map(keyOfRef), ["s1"]);
		p.clock.advance(200);
		assert.deepEqual(either.rows.map(keyOfRef), ["s1"], "still working");
		assert.deepEqual(both.rows.map(keyOfRef), []);
		// Kept by `attention` alone: nothing left to age out.
		assert.equal(p.world.views.held().expiring, 0);
	});

	it("ages out by a summary's field, and a thing's row at its link", async (t) => {
		const p = await setUp(t);
		await p.write((tx) => {
			sessionsIn(p.put, tx, ids.workspace("p1"), ["s1"]);
			tx.update(
				p.tables.workspaces,
				{ workspace: ids.workspace("s1") },
				{ summary: { answeredAt: ids.epochMs(950) }, summaryVersion: 1 },
			);
			p.put.board(tx, ids.thing("board"), ids.workspace("p1"));
			tx.update(p.tables.things, { thing: ids.thing("board") }, { touchedAt: ids.epochMs(900) });
		});
		const answered = p.world.views.open(
			"answered",
			windowed({ op: "within", field: "summary.answeredAt", ms: WINDOW_MS }),
		);
		const boards = p.world.views.open("boards", {
			...recent,
			rows: { kind: "kinds", kinds: [Board.name] },
		});
		assert.deepEqual([answered.rows.map(keyOfRef), boards.rows.map(keyOfRef)], [["s1"], ["board@p1"]]);
		p.clock.advance(200);
		assert.deepEqual([answered.rows.map(keyOfRef), boards.rows.map(keyOfRef)], [["s1"], []]);
		p.clock.advance(50);
		assert.deepEqual(answered.rows.map(keyOfRef), []);
	});

	it("queues nothing for views without a window, and leaves nothing for one closed or built again", async (t) => {
		const p = await setUp(t);
		await touched(p, { s1: 900, s2: 800 });
		p.world.views.open("projects-ada", specs().get("projects-ada")!);
		p.world.views.open("newest-ada", specs().get("newest-ada")!);
		assert.equal(p.world.views.held().expiring, 0);
		assert.equal(p.clock.armed, 0);
		const view = p.world.views.open("recent", recent);
		assert.equal(p.world.views.held().expiring, 2);
		p.world.views.redeclared();
		assert.equal(p.world.views.held().expiring, 2, "built again: its rows' times anew, none twice");
		p.world.views.close(view);
		assert.equal(p.world.views.held().expiring, 0);
	});

	it("measures from now when a World opens its view: one made after the window ended lists the row not", async (t) => {
		const p = await setUp(t);
		await touched(p, { s1: 900, s2: 750 });
		p.clock.advance(100);
		const later = p.fresh();
		try {
			assert.deepEqual(later.views.open("recent", recent).rows.map(keyOfRef), ["s1"]);
		} finally {
			later.close();
		}
	});

	it("plans a `here` window through the newest lines, down to the window's start", async (t) => {
		const p = await setUp(t);
		await touched(p, { s1: 900, s2: 800, s3: 600, s4: 500, s5: 400, s6: 300 });
		const view = p.world.views.open("recent", recent);
		assert.deepEqual(view.rows.map(keyOfRef), ["s1", "s2"]);
		assert.equal(view.counts.evaluated, 2, "only the lines inside the window are evaluated");
	});

	it("arms one timer for a build, however many rows it queues (Astra, round 1)", async (t) => {
		const p = await setUp(t);
		const sessions: Record<string, number> = {};
		// 100 distinct times inside the window, the newest first in the plan's walk: each a new earliest entry.
		for (let i = 0; i < 100; i++) sessions[`s${i}`] = 801 + i;
		await touched(p, sessions);
		const armed = t.mock.method(p.clock, "setTimer");
		const view = p.world.views.open("recent", recent);
		assert.equal(view.rows.length, 100);
		assert.equal(armed.mock.callCount(), 1, "one timer armed for the build");
	});

	it("disarms its timer when the World closes", async (t) => {
		const p = await setUp(t);
		await touched(p, { s1: 900 });
		const other = p.fresh();
		other.views.open("recent", recent);
		assert.equal(p.clock.armed, 1);
		other.close();
		assert.equal(p.clock.armed, 0);
	});
});

describe("the server's views, and a viewer who sees every line", () => {
	it("shows the server every line and thing below, with no marks: a person's pin reaches it not", async (t) => {
		const p = await setUp(t);
		await p.write((tx) => {
			sessionsIn(p.put, tx, ids.workspace("p1"), ["s1", "s2"]);
			p.put.board(tx, ids.thing("board"), ids.workspace("p2"));
			tx.put(p.tables.marks, {
				person: ids.person("ada"),
				row: ids.workspace("s1"),
				mark: Pinned.name,
				value: true,
			});
		});
		const everything = p.world.views.open("server-everything", {
			viewer: { kind: "server" },
			rows: { kind: "all" },
			under: ids.workspace("coding"),
			depth: "everything",
			sort: [],
		});
		assert.deepEqual(everything.rows.map(keyOfRef).sort(), ["board@p2", "p0", "p1", "p2", "p3", "s1", "s2"]);
		const pinned = p.world.views.open("server-pinned", {
			viewer: { kind: "server" },
			rows: { kind: "kinds", kinds: [Session.name] },
			under: ids.workspace("p1"),
			depth: "here",
			where: { op: "mine", mark: Pinned.name, value: true },
			sort: [],
		});
		assert.deepEqual(pinned.rows.map(keyOfRef), []);
		const unpinned = p.world.views.open("server-unpinned", {
			viewer: { kind: "server" },
			rows: { kind: "kinds", kinds: [Session.name] },
			under: ids.workspace("p1"),
			depth: "here",
			where: { op: "mine", mark: Pinned.name, value: false },
			sort: [],
		});
		assert.deepEqual(unpinned.rows.map(keyOfRef), ["s1", "s2"]);
		assert.deepEqual(unpinned.project(unpinned.rows[0]!).marks, {});
	});

	it("rebuilds no view of one who sees every line (the server, an owner) for a member change; a person's", async (t) => {
		const p = await setUp(t);
		await p.write((tx) => sessionsIn(p.put, tx, ids.workspace("p1"), ["s1", "s2", "s3"]));
		const spec = (viewer: ViewSpec["viewer"]): ViewSpec => ({
			viewer,
			rows: { kind: "kinds", kinds: [Session.name] },
			under: ids.workspace("pi"),
			depth: "everything",
			sort: [],
		});
		const server = p.world.views.open("server", spec({ kind: "server" }));
		const owner = p.world.views.open("owner", spec({ kind: "person", person: ids.person("owner") }));
		const cy = p.world.views.open("cy", spec({ kind: "person", person: ids.person("cy") }));
		const before = [server, owner, cy].map((view) => view.counts.evaluated);
		await p.write((tx) =>
			p.put.role(tx, ids.workspace("coding"), { kind: "person", person: ids.person("cy") }, "viewer"),
		);
		const after = [server, owner, cy].map((view, i) => view.counts.evaluated - before[i]!);
		assert.deepEqual(after.slice(0, 2), [0, 0], "the server's and the owner's views are not built again");
		assert.ok(after[2]! > 0, "a person's view is built again");
		assert.deepEqual(server.rows.map(keyOfRef), ["s1", "s2", "s3"]);
	});
});
