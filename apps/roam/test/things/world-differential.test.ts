// The World against the reference over every write it follows (Mario, 2026-12-07: "world needs to be super solid"):
// random sequences, one per seed, of role rows at places and on things (None, groups, Admin from above, a None on a
// thing), Private on and off, a session's agents given a role outside it, makes by people and by agents, moves and
// removals of things and workspaces, archives and restores, hiding and showing and quiet places, invite links made,
// redeemed, revoked and expired, group memberships, renames, written through `ThingsStore`. After every write the dumb
// reference (`reference.ts`, reading the store's file) must say, for every party and every live workspace, what the
// World says: the rung there (`roleAt`), the answer on every thing and the workspace (rule (c)), whether each workspace
// is on their paths to presence, and every list's rows read afresh (`ThingsList`, the management listing, each row
// with the caller's ticks, `ShareList` on the workspace and on each thing, `Locate` of each thing, `InviteLinks`); and
// the holds opened at the start (lists, `Locate`, `ThingPlace`, `RolePlaces`, `Gives`, paths) must hold
// what a fresh read says (`ThingPlace`'s and `RolePlaces`' the reference's). A mismatch fails with its seed and the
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
	type GroupId,
	isChordError,
	type LocateAnswer,
	NO_KIND,
	NOT_ASKED,
	type Party,
	type PartyKey,
	type PersonId,
	type Reference,
	type Role,
	type RolePlaceRow,
	type SessionId,
	type Source,
	sessionOf,
	type ThingId,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import { ThingsStore } from "../../src/things/contract.server.ts";
import { partyOf } from "../../src/things/contract.ts";
import { inviteLinks } from "../../src/things/invite-links.ts";
import { managedList, shareList, thingsList } from "../../src/things/list-rows.ts";
import { locatedOf } from "../../src/things/located.ts";
import { NO_PARENT } from "../../src/things/tables.ts";
import { WorkspaceContractKind } from "../../src/things/workspace.ts";
import type { World as Engine } from "../../src/things/world.ts";
import { Board, Defaults, Guide, Kit, Login, TestArea, TestSession, Tools } from "./kinds.ts";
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
	shareListFrom,
	thingsListFrom,
} from "./reference.ts";
import { seeded } from "./seeded.ts";
import { type World, worldWithEngine } from "./world.ts";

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

/** The workspace kinds the writes make. */
const WORKSPACE_KINDS = [TestArea.name, TestArea.name, TestSession.name];

const ROLES: readonly (Role | "unset")[] = ["none", "viewer", "participant", "editor", "admin", "unset"];

const BY: Source = { kind: "plugin", plugin: ids.plugin("test.maker") };

/** A party a write names, by the index of what made it. */
type PartyRef =
	| { readonly kind: "person"; readonly i: number }
	| { readonly kind: "group"; readonly i: number }
	| { readonly kind: "agent"; readonly i: number };

/** One write of a sequence: what it names by index into what the sequence made, so a shorter one replays. */
type Op =
	| { readonly op: "workspace"; readonly parent: number; readonly kind: number; readonly by: PartyRef | null }
	| { readonly op: "thing"; readonly at: number; readonly kind: number; readonly by: PartyRef | null }
	| { readonly op: "person" }
	| { readonly op: "group"; readonly managedBy: number | null }
	| {
			readonly op: "role";
			readonly at: { readonly workspace: number } | { readonly thing: number; readonly from: number };
			readonly party: PartyRef;
			readonly role: Role | "unset";
	  }
	| { readonly op: "private"; readonly at: number; readonly on: boolean }
	| { readonly op: "switch"; readonly at: number; readonly thing: number; readonly shown: boolean | null }
	| { readonly op: "quiet"; readonly at: number; readonly shows: boolean }
	| { readonly op: "moveThing"; readonly thing: number; readonly to: number }
	| { readonly op: "removeThing"; readonly thing: number }
	| { readonly op: "moveWorkspace"; readonly workspace: number; readonly to: number }
	| { readonly op: "removeWorkspace"; readonly workspace: number }
	| { readonly op: "archive"; readonly workspace: number; readonly archived: boolean }
	| {
			readonly op: "invite";
			readonly at: number;
			readonly thing: number | null;
			readonly role: Role;
			readonly uses: number;
			readonly expired: boolean;
			readonly group: number | null;
			readonly by: number;
	  }
	| { readonly op: "redeem"; readonly invite: number; readonly person: number | null }
	| { readonly op: "revoke"; readonly invite: number; readonly removePeople: boolean }
	| { readonly op: "join"; readonly group: number; readonly person: number }
	| { readonly op: "leave"; readonly group: number; readonly person: number }
	| { readonly op: "rename"; readonly what: "person" | "group" | "thing" | "workspace"; readonly i: number };

/** What a sequence made, by index: the ids its writes name. */
type Made = {
	readonly workspaces: WorkspaceId[];
	readonly things: ThingId[];
	readonly persons: PersonId[];
	readonly groups: GroupId[];
	readonly invites: { readonly invite: string; readonly workspace: WorkspaceId; readonly link: string }[];
};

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

/** A sequence run against a fresh World (see the file's head). */
class Sequence {
	readonly w: World;
	readonly engine: Engine;
	readonly store: Reference<typeof ThingsStore>;
	readonly made: Made = { workspaces: [], things: [], persons: [], groups: [], invites: [] };
	#names = 0;

	constructor(w: World, engine: Engine, store: Reference<typeof ThingsStore>) {
		this.w = w;
		this.engine = engine;
		this.store = store;
	}

	static async open(): Promise<Sequence> {
		const { w, engine } = await worldWithEngine(context);
		const store = await w.host.get(ThingsStore, {}, context);
		const sequence = new Sequence(w, engine, store);
		const pi = (await store.workspaces.children.page({ parent: NO_PARENT }, 1, context)).items[0]!.workspace;
		sequence.made.workspaces.push(pi);
		sequence.made.persons.push((await store.machineOwner({}, context)).person);
		return sequence;
	}

	/** The party `ref` names, if what made it ran (an agent: a session's). */
	#party(ref: PartyRef): Party | undefined {
		switch (ref.kind) {
			case "person": {
				const person = this.made.persons[ref.i];
				return person === undefined ? undefined : { kind: "person", person };
			}
			case "group": {
				const group = this.made.groups[ref.i];
				return group === undefined ? undefined : { kind: "group", group };
			}
			case "agent": {
				const session = this.made.workspaces[ref.i];
				return session === undefined ? undefined : { kind: "agent", session: sessionOf(session) };
			}
		}
	}

	/** Who made something as `ref` (a person or a session's agents), the plugin for none. */
	#by(ref: PartyRef | null): Source {
		const party = ref === null ? undefined : this.#party(ref);
		if (party === undefined || party.kind === "group") return BY;
		return party;
	}

	/** The parent of workspace `workspace` as its line holds it, live or archived. */
	async #parent(workspace: WorkspaceId): Promise<WorkspaceId | undefined> {
		const [line] = (await this.store.workspaces.one.page({ workspace }, 1, context)).items;
		return line?.parent;
	}

	/** Runs `op`; a refusal of the store's (a structure the write may not take) is an answer, not a failure. */
	async run(op: Op): Promise<void> {
		try {
			await this.#run(op);
		} catch (error) {
			if (!isChordError(error) || (error.code !== "invalid" && error.code !== "forbidden")) throw error;
		}
	}

	async #run(op: Op): Promise<void> {
		const { store, made } = this;
		const name = () => `n${this.#names++}`;
		switch (op.op) {
			case "workspace": {
				const parent = made.workspaces[op.parent];
				if (parent === undefined) return;
				const kind = WORKSPACE_KINDS[op.kind]!;
				const workspace = await store.makeWorkspace(
					{ kind, workspace: parent, name: name(), input: {}, by: this.#by(op.by) },
					context,
				);
				made.workspaces.push(workspace);
				return;
			}
			case "thing": {
				const at = made.workspaces[op.at];
				if (at === undefined) return;
				const kind = THING_KINDS[op.kind]!;
				made.things.push(
					await store.make({ kind, workspace: at, name: name(), input: {}, by: this.#by(op.by) }, context),
				);
				return;
			}
			case "person":
				made.persons.push(await store.createPerson({ name: name(), madeBy: BY }, context));
				return;
			case "group": {
				const managing = op.managedBy === null ? undefined : made.workspaces[op.managedBy];
				made.groups.push(
					managing === undefined
						? await store.makeGroup({ name: name(), managedBy: { kind: "people" } }, context)
						: await store.makeWorkspaceGroup({ workspace: managing, name: name() }, context),
				);
				return;
			}
			case "role": {
				const party = this.#party(op.party);
				if (party === undefined) return;
				const at = op.at;
				const workspace = made.workspaces["workspace" in at ? at.workspace : at.from];
				const thing = "thing" in at ? made.things[at.thing] : undefined;
				if (workspace === undefined || ("thing" in at && thing === undefined)) return;
				const target = { workspace, ...(thing === undefined ? {} : { thing }) };
				if (op.role === "unset") await store.unsetRole({ ...target, party }, context);
				else await store.setRole({ ...target, party, role: op.role, source: BY, by: BY }, context);
				return;
			}
			case "private": {
				const workspace = made.workspaces[op.at];
				if (workspace !== undefined) await store.setPrivate({ workspace, private: op.on }, context);
				return;
			}
			case "switch": {
				const [workspace, thing] = [made.workspaces[op.at], made.things[op.thing]];
				if (workspace === undefined || thing === undefined) return;
				const item = { kind: "thing", thing } as const;
				await store.setSwitch({ workspace, item, ...(op.shown === null ? {} : { shown: op.shown }) }, context);
				return;
			}
			case "quiet": {
				const workspace = made.workspaces[op.at];
				if (workspace !== undefined) await store.setDefaults({ workspace, showsThings: op.shows }, context);
				return;
			}
			case "moveThing": {
				const [thing, to] = [made.things[op.thing], made.workspaces[op.to]];
				if (thing === undefined || to === undefined) return;
				const [place] = (await store.places.one.page({ thing }, 1, context)).items;
				if (place !== undefined) await store.move({ workspace: to, from: place.workspace, thing }, context);
				return;
			}
			case "removeThing": {
				const thing = made.things[op.thing];
				if (thing === undefined) return;
				const [place] = (await store.places.one.page({ thing }, 1, context)).items;
				if (place !== undefined) await store.remove({ workspace: place.workspace, thing }, context);
				return;
			}
			case "moveWorkspace": {
				const [workspace, to] = [made.workspaces[op.workspace], made.workspaces[op.to]];
				if (workspace === undefined || to === undefined) return;
				const parent = await this.#parent(workspace);
				if (parent !== undefined && parent !== NO_PARENT)
					await store.moveWorkspace({ parent, workspace, to }, context);
				return;
			}
			case "removeWorkspace": {
				const workspace = made.workspaces[op.workspace];
				if (workspace === undefined || op.workspace === 0) return;
				await store.removeWorkspace({ workspace }, context);
				return;
			}
			case "archive": {
				const workspace = made.workspaces[op.workspace];
				if (workspace === undefined) return;
				const parent = await this.#parent(workspace);
				if (parent !== undefined && parent !== NO_PARENT)
					await store.setArchived({ parent, workspace, archived: op.archived }, context);
				return;
			}
			case "invite": {
				const [workspace, by] = [made.workspaces[op.at], made.persons[op.by]];
				const target = op.thing === null ? undefined : made.things[op.thing];
				const group = op.group === null ? undefined : made.groups[op.group];
				if (workspace === undefined || by === undefined || (op.thing !== null && target === undefined)) return;
				const created = await store.createInvite(
					{
						workspace,
						...(target === undefined ? {} : { target }),
						...(group === undefined ? {} : { group }),
						role: op.role === "none" ? "viewer" : op.role,
						uses: op.uses,
						...(op.expired ? { expires: 1 } : {}),
						by: { kind: "person", person: by },
					},
					context,
				);
				made.invites.push({ invite: created.invite, workspace, link: created.link });
				return;
			}
			case "redeem": {
				const invite = made.invites[op.invite];
				if (invite === undefined) return;
				const person = op.person === null ? undefined : made.persons[op.person];
				const answer = await store.redeemInvite(
					person === undefined ? { link: invite.link, name: name() } : { link: invite.link, person },
					context,
				);
				if (answer.kind === "made") {
					if (!made.persons.includes(answer.person)) made.persons.push(answer.person);
					if (!answer.several) await store.spendInvite({ link: invite.link, person: answer.person }, context);
				}
				return;
			}
			case "revoke": {
				const invite = made.invites[op.invite];
				if (invite === undefined) return;
				await store.revokeInvite(
					{ workspace: invite.workspace, invite: invite.invite, removePeople: op.removePeople },
					context,
				);
				return;
			}
			case "join":
			case "leave": {
				const [group, person] = [made.groups[op.group], made.persons[op.person]];
				if (group === undefined || person === undefined) return;
				if (op.op === "join") await store.addToGroup({ group, person, source: BY }, context);
				else await store.removeFromGroup({ group, person, source: BY }, context);
				return;
			}
			case "rename": {
				const n = name();
				if (op.what === "person") {
					const person = made.persons[op.i];
					if (person !== undefined) await store.renamePerson({ person, name: n }, context);
				} else if (op.what === "thing") {
					const thing = made.things[op.i];
					if (thing !== undefined) await store.rename({ thing, name: n }, context);
				} else if (op.what === "workspace") {
					const workspace = made.workspaces[op.i];
					if (workspace !== undefined && op.i !== 0) await store.renameWorkspace({ workspace, name: n }, context);
				} else {
					// Groups keep their names: no write renames one (a group's name is its maker's).
				}
				return;
			}
		}
	}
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
	const sequence = await Sequence.open();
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

/** The shortest prefix-preserving sequence found that still fails: each write dropped in turn where it still fails. */
async function shrunk(ops: readonly Op[], from: number, step: number): Promise<{ ops: Op[]; outcome: Outcome }> {
	let kept = ops.slice(0, step);
	let outcome = await play(kept, from, async () => {});
	for (let i = kept.length - 1; i >= 0; i--) {
		const fewer = [...kept.slice(0, i), ...kept.slice(i + 1)];
		const tried = await play(fewer, Math.min(from, fewer.length), async () => {});
		if (tried !== undefined) {
			kept = fewer;
			outcome = tried;
		}
	}
	return { ops: kept, outcome };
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
			const { ops: minimal, outcome: last } = await shrunk(ops, setup, outcome.step);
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
