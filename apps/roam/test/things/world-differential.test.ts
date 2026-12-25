// The World against the reference over every write it follows (Mario, 2026-12-07: "world needs to be super solid"):
// random sequences, one per seed, of role rows at places and on things (None, groups, Admin from above, a None on a
// thing), Private on and off, a session's agents given a role outside it, makes by people and by agents, moves and
// removals of things and workspaces, archives and restores, hiding and showing and quiet places, invite links made,
// redeemed, revoked and expired, group memberships, renames, written through `ThingsStore`. After every write the dumb
// reference (`reference.ts`, reading the store's file) must say, for every party and every live workspace, what the
// World says: the rung there (`roleAt`), the answer on every thing and the workspace (rule (c)), whether each workspace
// is on their paths to presence, and every list's rows read afresh (`ThingsList`, the management listing, each row
// with the caller's ticks, `ShareList` on the workspace and on each thing, `Locate` of each thing, `InviteLinks`); and
// the holds opened at the start (lists, `Locate`, `ThingPlace`, `RolePlaces`, `Gives`, paths, Selections of things and
// workspaces) must hold what a fresh read says (`ThingPlace`'s, `RolePlaces`' and the Selections' the reference's; the
// Selections after every commit, with more writes and kinds: `selection-oracle.test.ts`). A mismatch fails with its seed and the
// shortest sequence of writes found that still fails. Once every hold is let go, the World holds nothing for them: no
// role memo, view, watch or path (the workspace memos of containers are kept by design, `world.ts`).
//
// `PI_ROAM_WORLD_SEEDS` sets how many seeds run (the suite's default is small; a full run takes 200 or more),
// `PI_ROAM_WORLD_SEED` runs one.

import assert from "node:assert/strict";
import { describe, it, type TestContext } from "node:test";
import {
	type Caller,
	BACKGROUND_CONTEXT as context,
	type FollowObserver,
	type LocateAnswer,
	NO_KIND,
	NOT_ASKED,
	type PartyKey,
	type PersonId,
	type Role,
	type RolePlaceRow,
	type SessionId,
	sessionOf,
	type ThingId,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { partyOf } from "../../src/things/contract.ts";
import { inviteLinks } from "../../src/things/invite-links.ts";
import { managedList, shareList, thingsList } from "../../src/things/list-rows.ts";
import { locatedOf } from "../../src/things/located.ts";
import { WorkspaceContractKind } from "../../src/things/workspace.ts";
import type { World as Engine } from "../../src/things/world.ts";
import { Board, Defaults, Guide, Kit, Login, TestArea, TestSession, Tools } from "./kinds.ts";
import { type Op, type PartyRef, ROLES, Sequence, shrunk, WORKSPACE_KINDS } from "./random-writes.ts";
import {
	answersFrom,
	type Everything,
	kindTicksOf,
	type ListRow,
	linksFrom,
	locateFrom,
	type MakeKinds,
	pathsFrom,
	placedFrom,
	type Caller as RefCaller,
	readEverything,
	roleAtFrom,
	rolePlacesFrom,
	type ShareRowSeen,
	selectionFrom,
	shareListFrom,
	thingsListFrom,
} from "./reference.ts";
import { seeded } from "./seeded.ts";

const KINDS = kindTicksOf([Board, WorkspaceContractKind, Defaults, Login, Kit, Guide, Tools]);

const make = (people: Role, agents: Role = people, of: "people" | "all" = "all") => ({ people, agents, for: of });

/** The kinds as `makes` reads them, written out: the test world's registered ones. */
const MAKE_KINDS: MakeKinds = [
	{ name: Board.name, make: make("editor"), agents: true },
	{ name: Defaults.name, make: make("editor", "admin"), agents: true, override: true },
	{ name: Guide.name, make: make("editor", "admin"), agents: true },
	{ name: Login.name, make: make("editor", "editor", "people"), agents: true },
	{ name: Kit.name, agents: true, override: true },
	{ name: Tools.name, agents: true },
	{ name: "test.seeded", make: make("editor"), agents: true },
	{ name: "pi.things.pi", agents: true, workspace: { leaf: false } },
	{ name: "test.leaf", make: make("editor"), agents: true, workspace: { leaf: true } },
	{ name: TestArea.name, make: make("editor"), agents: true, workspace: { leaf: false } },
	{ name: TestSession.name, make: make("editor"), agents: true, workspace: { leaf: true } },
];

/** The thing kinds the writes make: additive (Board twice, Guide in instructions' shape), override, agents only. */
const THING_KINDS = [Board.name, Board.name, Defaults.name, Guide.name, Kit.name];

/** The kinds the held Selections select, thing kinds and workspace kinds, and the leaf ones among these. */
const SELECTED = [Board.name, Defaults.name, Guide.name, Kit.name, TestArea.name, TestSession.name];
const LEAVES = [TestSession.name];

/** An observer keeping the last value it was told. */
function latest(first: unknown): { observer: FollowObserver<unknown>; value: () => unknown } {
	let value = first;
	return {
		observer: {
			advance: (change: { readonly kind: string; readonly value?: unknown }) => {
				if (change.kind === "value") value = change.value;
			},
			end: () => {},
		} as unknown as FollowObserver<unknown>,
		value: () => value,
	};
}

/** A sequence of `steps` writes for `seed`: a setup (places, people, groups, things, rows), then random writes. */
function sequenceOf(seed: number, steps: number): Op[] {
	const random = seeded(seed);
	const below = (n: number) => Math.floor(random() * n);
	const chance = (p: number) => random() < p;
	const ops: Op[] = [];
	// What the sequence will have made, by index (some writes may be refused: a later name of one is skipped).
	let workspaces = 1;
	let things = 0;
	let persons = 1;
	let groups = 0;
	let invites = 0;
	const sessions: number[] = [];
	const party = (): PartyRef => {
		const roll = random();
		if (roll < 0.6 || (groups === 0 && sessions.length === 0)) return { kind: "person", i: below(persons) };
		if (roll < 0.8 && groups > 0) return { kind: "group", i: below(groups) };
		if (sessions.length > 0) return { kind: "agent", i: sessions[below(sessions.length)]! };
		return { kind: "person", i: below(persons) };
	};
	const maker = (): PartyRef | null =>
		chance(0.4)
			? { kind: "person", i: below(persons) }
			: sessions.length > 0 && chance(0.5)
				? { kind: "agent", i: sessions[below(sessions.length)]! }
				: null;
	const workspace = (op: Op) => {
		ops.push(op);
		workspaces++;
	};
	const addWorkspace = () => {
		const kind = below(WORKSPACE_KINDS.length);
		// A session holds no workspaces: a parent among the places that may (the refusal answers otherwise).
		const parent = below(workspaces);
		if (kind === 2) sessions.push(workspaces);
		workspace({ op: "workspace", parent, kind, by: maker() });
	};
	for (let i = 0; i < 4; i++) addWorkspace();
	for (let i = 0; i < 3; i++) {
		ops.push({ op: "person" });
		persons++;
	}
	for (let i = 0; i < 2; i++) {
		ops.push({ op: "group", managedBy: chance(0.5) ? null : below(workspaces) });
		groups++;
		for (let j = 0; j < 2; j++) ops.push({ op: "join", group: groups - 1, person: 1 + below(persons - 1) });
	}
	for (let i = 0; i < 4; i++) {
		ops.push({ op: "thing", at: below(workspaces), kind: below(THING_KINDS.length), by: maker() });
		things++;
	}
	for (let i = 0; i < 6; i++)
		ops.push({ op: "role", at: { workspace: below(workspaces) }, party: party(), role: ROLES[1 + below(4)]! });
	for (let step = 0; step < steps; step++) {
		const roll = below(100);
		if (roll < 22) {
			const onThing = things > 0 && chance(0.35);
			const role = ROLES[below(ROLES.length)]!;
			ops.push({
				op: "role",
				at: onThing ? { thing: below(things), from: below(workspaces) } : { workspace: below(workspaces) },
				party: party(),
				role,
			});
		} else if (roll < 27) ops.push({ op: "private", at: below(workspaces), on: chance(0.5) });
		else if (roll < 33) {
			ops.push({ op: "thing", at: below(workspaces), kind: below(THING_KINDS.length), by: maker() });
			things++;
		} else if (roll < 37) addWorkspace();
		else if (roll < 42 && things > 0) ops.push({ op: "moveThing", thing: below(things), to: below(workspaces) });
		else if (roll < 44 && things > 0) ops.push({ op: "removeThing", thing: below(things) });
		else if (roll < 47)
			ops.push({ op: "moveWorkspace", workspace: 1 + below(workspaces - 1), to: below(workspaces) });
		else if (roll < 49) ops.push({ op: "removeWorkspace", workspace: 1 + below(workspaces - 1) });
		else if (roll < 54) ops.push({ op: "archive", workspace: 1 + below(workspaces - 1), archived: chance(0.6) });
		else if (roll < 60 && things > 0)
			ops.push({
				op: "switch",
				at: below(workspaces),
				thing: below(things),
				shown: chance(0.2) ? null : chance(0.5),
			});
		else if (roll < 63) ops.push({ op: "quiet", at: below(workspaces), shows: chance(0.5) });
		else if (roll < 69) {
			ops.push({
				op: "invite",
				at: below(workspaces),
				thing: things > 0 && chance(0.4) ? below(things) : null,
				role: (["viewer", "participant", "editor", "admin"] as const)[below(4)]!,
				uses: 1 + below(3),
				expired: chance(0.2),
				group: groups > 0 && chance(0.3) ? below(groups) : null,
				by: below(persons),
			});
			invites++;
		} else if (roll < 75 && invites > 0) {
			const fresh = chance(0.5);
			ops.push({ op: "redeem", invite: below(invites), person: fresh ? null : below(persons) });
			if (fresh) persons++;
		} else if (roll < 78 && invites > 0)
			ops.push({ op: "revoke", invite: below(invites), removePeople: chance(0.5) });
		else if (roll < 85 && groups > 0)
			ops.push({ op: chance(0.65) ? "join" : "leave", group: below(groups), person: below(persons) });
		else if (roll < 88) {
			ops.push({ op: "person" });
			persons++;
		} else if (roll < 90) {
			ops.push({ op: "group", managedBy: chance(0.5) ? null : below(workspaces) });
			groups++;
		} else {
			const what = (["person", "thing", "workspace"] as const)[below(3)]!;
			const n = what === "person" ? persons : what === "thing" ? things : workspaces;
			if (n > 0) ops.push({ op: "rename", what, i: below(n) });
		}
	}
	return ops;
}

/** What the World says and the reference says, compared; the first difference, named. */
type Mismatch = { readonly what: string; readonly world: unknown; readonly reference: unknown };

/** The callers a step compares: every person, and every live session's agents. */
function callersOf(all: Everything): RefCaller[] {
	const persons: RefCaller[] = all.persons.map(({ id }) => ({ kind: "person", person: id as PersonId }));
	const agents: RefCaller[] = all.workspaces
		.filter(({ kind }) => kind === TestSession.name)
		.map(({ id }) => ({ kind: "agent", session: id as SessionId }));
	return [...persons, ...agents];
}

/** The holds a sequence keeps open from its start, each read as its holder has it now. */
type Hold = {
	readonly what: string;
	readonly now: () => unknown;
	readonly fresh: (all: Everything) => unknown;
	readonly detach: () => void;
};

/** A things or management row as compared. */
function listRowOf(row: {
	thing: string;
	from: string | null;
	hidden: boolean;
	letIn?: boolean;
	ticks: readonly string[];
}): ListRow {
	return { thing: row.thing, from: row.from, hidden: row.hidden, letIn: row.letIn ?? true, ticks: row.ticks };
}

const byThing = (a: ListRow, b: ListRow) => (a.thing < b.thing ? -1 : 1);

/** A share row as compared. */
function shareRowOf(row: { partyKey: string; role: string; name: string }): ShareRowSeen {
	return { party: row.partyKey, role: row.role, name: row.name };
}

/** A located thing as compared: its placement, and whether its row lets the reader in. */
function locatedText(answer: LocateAnswer): string {
	if (answer.kind === "denied") return "denied";
	const letIn = "letIn" in answer.row ? answer.row.letIn !== false : true;
	return `${answer.placement}${letIn ? " let in" : ""}`;
}

/** The World's answers for `caller` in `workspace` read afresh: every thing's and the workspace's own. */
function answersNow(engine: Engine, all: Everything, workspace: WorkspaceId, caller: Caller) {
	const answers: Record<string, unknown> = {};
	for (const id of [...all.things.map(({ thing }) => thing), workspace]) {
		const answer = engine.rules.answer(workspace, id as ThingId, caller);
		if (answer !== undefined) answers[id] = answer;
	}
	return sortedEntries(answers);
}

const sortedEntries = (record: Readonly<Record<string, unknown>>) =>
	Object.entries(record).sort(([a], [b]) => (a < b ? -1 : 1));

/** The first difference between the World and the reference now, or none. */
async function compare(sequence: Sequence, holds: readonly Hold[]): Promise<Mismatch | undefined> {
	const { engine, w } = sequence;
	// No writes during a comparison: every hold checks the same fresh read of the file after the write.
	const all = readEverything(w.path);
	// One moment for both sides: a link's expiry is read against it.
	const now = engine.listReads().now();
	const reads = { ...engine.listReads(), now: () => now };
	const diff = (what: string, world: unknown, reference: unknown): Mismatch | undefined =>
		JSON.stringify(world) === JSON.stringify(reference) ? undefined : { what, world, reference };
	// What the writes keep stored (target §11): a session whose agents hold a live role outside it is Private.
	for (const row of all.roles) {
		if (!row.party.startsWith("agent/") || row.role === "none") continue;
		const session = all.workspaces.find(({ id }) => id === row.party.slice("agent/".length));
		const place = all.places.find(({ thing }) => thing === row.at)?.workspace ?? row.at;
		if (session !== undefined && place !== session.id && !session.private)
			return {
				what: `a session shared while its agents have a row outside it: ${row.party} at ${row.at}`,
				world: false,
				reference: true,
			};
	}
	for (const caller of callersOf(all)) {
		const as = caller as Caller;
		const who = engine.rules.who(as);
		const paths = pathsFrom(all, caller);
		for (const { id } of all.workspaces) {
			const workspace = id as WorkspaceId;
			const at = `${JSON.stringify(caller)} at ${workspace}`;
			const found =
				diff(`roleAt: ${at}`, engine.rules.roleAt(who, workspace).role, roleAtFrom(all, caller, workspace)) ??
				diff(
					`answers: ${at}`,
					answersNow(engine, all, workspace, as),
					sortedEntries(answersFrom(all, KINDS, MAKE_KINDS, workspace, caller)),
				) ??
				diff(
					`things list: ${at}`,
					thingsList(reads, workspace, as, { kind: NO_KIND, from: "" }).rows.map(listRowOf).sort(byThing),
					thingsListFrom(all, KINDS, workspace, caller, false),
				) ??
				diff(
					`managed list: ${at}`,
					managedList(reads, workspace, as, { kind: NO_KIND, from: "" }).rows.map(listRowOf).sort(byThing),
					thingsListFrom(all, KINDS, workspace, caller, true),
				) ??
				diff(
					`share list: ${at}`,
					shareList(reads, workspace, as, "")
						.rows.map(shareRowOf)
						.sort((a, b) => (a.party < b.party ? -1 : 1)),
					shareListFrom(all, KINDS, workspace, caller, ""),
				) ??
				diff(
					`invite links: ${at}`,
					inviteLinks(reads, { workspace, asker: as })
						.rows.map(({ invite }) => invite)
						.sort(),
					linksFrom(all, KINDS, workspace, caller, now),
				);
			if (found !== undefined) return found;
			const held = (await engine.attachOnPath(
				workspace,
				as as Caller & { kind: "person" | "agent" },
				latest(undefined).observer,
			))!;
			held.detach();
			const onPath = diff(`on a path: ${at}`, held.value, paths.has(workspace));
			if (onPath !== undefined) return onPath;
			for (const { thing } of all.things) {
				const one =
					diff(
						`share list of ${thing}: ${at}`,
						shareList(reads, workspace, as, thing as ThingId)
							.rows.map(shareRowOf)
							.sort((a, b) => (a.party < b.party ? -1 : 1)),
						shareListFrom(all, KINDS, workspace, caller, thing),
					) ??
					diff(
						`Locate ${thing}: ${at}`,
						locatedText(locatedOf(reads, { ...NOT_ASKED, workspace, thing: thing as ThingId, asker: as }).value),
						locateFrom(all, KINDS, workspace, caller, thing),
					);
				if (one !== undefined) return one;
			}
		}
	}
	for (const hold of holds) {
		const found = diff(`held ${hold.what}`, hold.now(), hold.fresh(all));
		if (found !== undefined) return found;
	}
	return undefined;
}

/** Opens the holds a sequence keeps: each person's lists, `Locate`s, `Gives`, `ThingPlace`s and `RolePlaces`. */
async function holdsOf(sequence: Sequence): Promise<Hold[]> {
	const { engine, made } = sequence;
	const holds: Hold[] = [];
	const reads = () => engine.listReads();
	const places = made.workspaces.slice(0, 5);
	const callers: Caller[] = [
		...made.persons.slice(0, 4).map((person): Caller => ({ kind: "person", person })),
		...made.workspaces.slice(1, 5).map((session): Caller => ({ kind: "agent", session: sessionOf(session) })),
	];
	for (const caller of callers) {
		for (const workspace of places) {
			const what = `${JSON.stringify(caller)} at ${workspace}`;
			for (const list of ["things", "managed", "share"] as const) {
				const source =
					list === "share"
						? ({ list, workspace, asker: caller, thing: "" } as const)
						: ({ list, workspace, asker: caller, kind: NO_KIND, from: "" } as const);
				const told = latest(undefined);
				const held = (await engine.attachList(source, told.observer))!;
				const first = held.value;
				const compute = () =>
					list === "things"
						? thingsList(reads(), workspace, caller, { kind: NO_KIND, from: "" })
								.rows.map(listRowOf)
								.sort(byThing)
						: list === "managed"
							? managedList(reads(), workspace, caller, { kind: NO_KIND, from: "" })
									.rows.map(listRowOf)
									.sort(byThing)
							: shareList(reads(), workspace, caller, "")
									.rows.map(shareRowOf)
									.sort((a, b) => (a.party < b.party ? -1 : 1));
				const rowsNow = () => (told.value() ?? first) as readonly Record<string, unknown>[];
				holds.push({
					what: `${list} list: ${what}`,
					now: () =>
						list === "share"
							? rowsNow()
									.map((row) => shareRowOf(row as never))
									.sort((a, b) => (a.party < b.party ? -1 : 1))
							: rowsNow()
									.map((row) => listRowOf(row as never))
									.sort(byThing),
					fresh: compute,
					detach: held.detach,
				});
			}
			// The agents picker's all-at-once offer against the keyed rule (`offers`, what `setRole` checks): every agent
			// party with a row, whose session puts in its agent.
			const agents = latest(undefined);
			const agentsHeld = (await engine.attachList(
				{ list: "agents", workspace, asker: caller, query: "" },
				agents.observer,
			))!;
			const firstAgents = agentsHeld.value;
			holds.push({
				what: `agents picker: ${what}`,
				now: () =>
					((agents.value() ?? firstAgents) as readonly { readonly partyKey: PartyKey }[])
						.map(({ partyKey: key }) => key)
						.sort(),
				fresh: () => offeredAgentsNow(engine, caller),
				detach: agentsHeld.detach,
			});
			const gives = latest(undefined);
			const attached = (await engine.attach(workspace, caller, gives.observer))!;
			const firstGives = attached.value;
			holds.push({
				what: `Gives: ${what}`,
				now: () => sortedEntries((gives.value() ?? firstGives) as Record<string, unknown>),
				fresh: (all) => sortedEntries(answersFrom(all, KINDS, MAKE_KINDS, workspace, caller as RefCaller)),
				detach: attached.detach,
			});
			for (const thing of made.things.slice(0, 2)) {
				const located = latest(undefined);
				const value = (await engine.attachValue(
					{ ...NOT_ASKED, kind: "locate", workspace, thing, asker: caller },
					located.observer,
				))!;
				const firstLocated = value.value;
				holds.push({
					what: `Locate ${thing}: ${what}`,
					now: () => locatedText((located.value() ?? firstLocated) as LocateAnswer),
					fresh: () => locatedText(locatedOf(reads(), { ...NOT_ASKED, workspace, thing, asker: caller }).value),
					detach: value.detach,
				});
			}
		}
		for (const thing of made.things.slice(0, 2)) {
			const placed = latest(undefined);
			const value = (await engine.attachValue({ kind: "place", thing, asker: caller }, placed.observer))!;
			const firstPlaced = value.value;
			holds.push({
				what: `ThingPlace ${thing}: ${JSON.stringify(caller)}`,
				now: () => placed.value() ?? firstPlaced,
				fresh: (all) => placedFrom(all, KINDS, thing, caller as RefCaller),
				detach: value.detach,
			});
		}
		for (const [i, under] of made.workspaces.slice(0, 3).entries()) {
			const selected = {
				under,
				depth: (["everything", "below", "here"] as const)[i]!,
				kinds: SELECTED,
				leaves: LEAVES,
			};
			const id = `${JSON.stringify(caller)} ${under}`;
			const view = engine.views.open(id, {
				viewer: caller as Exclude<Caller, { kind: "server" }>,
				under,
				depth: selected.depth,
				rows: { kind: "kinds", kinds: [...SELECTED] },
				group: "where",
				sort: [{ by: "where", dir: "asc" }],
			});
			holds.push({
				what: `Selection ${selected.depth} ${id}`,
				now: () =>
					view.rows
						.map((ref) => view.project(ref))
						.map(({ row, name, parent, g, t }) => ({ row, name, parent, where: g, order: t }))
						.sort((a, b) => (a.row < b.row ? -1 : 1)),
				fresh: (all) => selectionFrom(all, KINDS, selected, caller as RefCaller),
				detach: () => engine.views.close(view),
			});
		}
		for (const under of made.workspaces.slice(0, 2)) {
			const told = latest(undefined);
			const asker = caller as Caller & { kind: "person" | "agent" };
			const attached = (await engine.attachRolePlaces(
				{ under, asker, kind: undefined, containers: false, activity: false },
				told.observer,
			))!;
			const first = attached.value;
			const shownNow = () =>
				((told.value() ?? first) as readonly RolePlaceRow[])
					.map(
						({ workspace, role, path }) =>
							`${workspace}:${role} ${path.map((step) => `${step.workspace}=${step.name}`).join("/")}`,
					)
					.sort();
			holds.push({
				what: `RolePlaces under ${under}: ${JSON.stringify(caller)}`,
				now: shownNow,
				fresh: (all) => rolePlacesFrom(all, under, caller as RefCaller),
				detach: attached.detach,
			});
		}
	}
	return holds;
}

/**
 * The agents `caller` is offered now by the keyed rule: each agent party with a row whose session puts in its agent.
 */
function offeredAgentsNow(engine: Engine, caller: Caller): PartyKey[] {
	const offering = engine.rules.offering(engine.rules.who(caller));
	const keys = new Set<PartyKey>();
	for (const { partyKey: key } of engine.c.roles.rows()) {
		const party = partyOf(key);
		if (party.kind !== "agent" || keys.has(key)) continue;
		const line = engine.c.workspaces.get({ workspace: party.session as string as WorkspaceId });
		if (line === undefined || engine.rules.catalog().workspaceKind(line.kind)?.agent !== true) continue;
		if (engine.rules.offers(offering, key)) keys.add(key);
	}
	return [...keys].sort();
}

/** How far a run got: the first mismatch after the write at `step`, or none. */
type Outcome = { readonly step: number; readonly mismatch: Mismatch } | undefined;

/** Runs `ops` on a fresh World, comparing after each write past the setup's (`from`); closes it. */
async function play(ops: readonly Op[], from: number, check: (sequence: Sequence) => Promise<void>): Promise<Outcome> {
	const sequence = await Sequence.open(THING_KINDS);
	try {
		for (const op of ops.slice(0, from)) await sequence.run(op);
		const holds = await holdsOf(sequence);
		let outcome: Outcome;
		for (let step = from; step <= ops.length && outcome === undefined; step++) {
			if (step > from) await sequence.run(ops[step - 1]!);
			const mismatch = await compare(sequence, holds);
			if (mismatch !== undefined) outcome = { step, mismatch };
		}
		for (const hold of holds) hold.detach();
		if (outcome === undefined) await check(sequence);
		return outcome;
	} finally {
		await sequence.w.close(context);
	}
}

/** What a released World still holds for its callers: nothing but the memos of the containers. */
async function nothingHeld(sequence: Sequence): Promise<void> {
	const { roles, views, watched, paths, placed } = sequence.engine.held();
	assert.deepEqual({ roles, views, watched, paths, placed }, { roles: 0, views: 0, watched: 0, paths: 0, placed: 0 });
}

const SEEDS = process.env.PI_ROAM_WORLD_SEED
	? [Number(process.env.PI_ROAM_WORLD_SEED)]
	: Array.from({ length: Number(process.env.PI_ROAM_WORLD_SEEDS ?? 6) }, (_, i) => i + 1);
const STEPS = Number(process.env.PI_ROAM_WORLD_STEPS ?? 30);

describe("the World against the reference, every write it follows", () => {
	for (const seed of SEEDS) {
		it(`agrees after every write, and holds nothing once let go, seed ${seed}`, async (t: TestContext) => {
			const ops = sequenceOf(seed, STEPS);
			const setup = ops.length - STEPS;
			const outcome = await play(ops, setup, nothingHeld);
			if (outcome === undefined) return;
			const { ops: minimal, outcome: last } = await shrunk(ops, setup, outcome.step, (fewer, from) =>
				play(fewer, from, async () => {}),
			);
			t.diagnostic(`seed ${seed}: ${JSON.stringify(minimal)}`);
			assert.fail(
				`seed ${seed}, after write ${outcome.step}: ${outcome.mismatch.what}\n` +
					`world:     ${JSON.stringify(outcome.mismatch.world)}\nreference: ${JSON.stringify(outcome.mismatch.reference)}\n` +
					`shortest failing sequence (${minimal.length} writes): ${JSON.stringify(minimal)}\n` +
					`its mismatch: ${last === undefined ? "none" : `${last.mismatch.what}: ${JSON.stringify(last.mismatch.world)} vs ${JSON.stringify(last.mismatch.reference)}`}`,
			);
		});
	}
});
