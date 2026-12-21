// The World's access against the reference model (the differential test, main's randomized proof ported
// from the access index): random trees (workspaces and leaves), things (some of an `override` kind), persons (the
// machine's owner among them), groups, agents and sources, written through `ThingsStore`; watchers holding `Gives`;
// then random writes (role rows at places and on things, Private, hiding, moves and removals), renames, archives and
// restores among them. After every write the dumb reference
// (`reference.ts`, reading the store's file) must say what every watcher was last told and what a sample of fresh
// questions answer; a watcher told what it already had fails the run; after the run the store's next object (a reload)
// answers the same. Every answer read as data equals the ticks a reference held as that caller is granted (Chord's
// closure: Write given alone answers Read too), after random writes. The World's own mechanics follow, counted: what a
// change asks (a rename only the views showing the thing, a write deciding no access nothing), what is memoized
// (containers and watched workspaces, never a leaf nobody watches), group views asked only by the commits that touch
// them, answers that never change once handed out, the end of an attempt. Under a lock from `pi.json` (the lamp,
// `lamp.ts`): random writes against the reference given the locks installed (in force, gated); a seed bound after the
// views at a quiet project were asked comes down there once in force (the bind drops the access memos, the list's base
// is asked again), and a registration is answered under the lock installed with it (nothing offered ungated between);
// a lock entering the set asks every view once, applying → locked judges only the seed (no view asked whole, no access
// computed, no offer made again), and a bind of values or a generation with unchanged locks asks nothing.

import assert from "node:assert/strict";
import { mkdtemp, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it, type TestContext } from "node:test";
import { isDeepStrictEqual } from "node:util";
import {
	type CallerKey,
	callerKeyOf,
	BACKGROUND_CONTEXT as context,
	defineFacet,
	type FollowObserver,
	foldName,
	Group,
	type GroupId,
	isChordError,
	type KindName,
	type Party,
	type PersonId,
	PI_WORKSPACE,
	type PiRoamPrincipal,
	plugin,
	type Reference,
	type Role,
	RUNGS,
	type SessionId,
	type Source,
	sessionOf,
	type ThingId,
	ticksOf,
	until,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { Gives, OneThing, serveSelections } from "@earendil-works/pi-roam/v1/server";
import { ids, within } from "@earendil-works/pi-roam/v1/testing";
import { PolicySnapshots, ThingsStore } from "../../src/things/contract.server.ts";
import { type CleanupSource, managedByKey, NO_KIND, partyKey, sourceKey } from "../../src/things/contract.ts";
import { EVERY_THING, hereOf, thingAt } from "../../src/things/list-rows.ts";
import { ThingsList } from "../../src/things/lists.ts";
import { thingsPlugin } from "../../src/things/plugin.ts";
import type { PolicyNow } from "../../src/things/policy.ts";
import type { Reach } from "../../src/things/rungs.ts";
import { NO_PARENT } from "../../src/things/tables.ts";
import { WorkspaceContractKind } from "../../src/things/workspace.ts";
import { type Answers, World as TheWorld } from "../../src/things/world.ts";
import { eventually } from "../until.ts";
import {
	BOARD_PATH,
	BOARD_PLUGIN,
	Board,
	Defaults,
	Guide,
	Login,
	Seeded,
	TestArea,
	TestLeaf,
	TestSession,
	Tools,
} from "./kinds.ts";
import { LAMP, LAMP_HOLDS, LAMP_OFF, LAMP_PATH, Lamp, lampFacet, resetLamp } from "./lamp.ts";
import {
	answersFrom,
	type Caller,
	type KindLock,
	type KindTicks,
	kindTicksOf,
	lockedKinds,
	type MakeKinds,
	readEverything,
} from "./reference.ts";
import { seeded } from "./seeded.ts";
import { type World, world, worldWithEngine } from "./world.ts";
import { NO_FACTS, probe } from "./world-probe.ts";

const KINDS: KindTicks = kindTicksOf([Board, WorkspaceContractKind, Defaults, Login]);

/** A make as the reference reads it: a rung per party kind, and whom it is for. */
const make = (people: Role, agents: Role = people, of: "people" | "all" = "all") => ({ people, agents, for: of });

/** The kinds as `makes` reads them, written out (no code of the plugin): the world's registered ones. */
const MAKE_KINDS: MakeKinds = [
	{ name: Board.name, make: make("editor"), agents: true },
	{ name: Defaults.name, make: make("editor", "admin"), agents: true, override: true },
	{ name: Guide.name, make: make("editor", "admin"), agents: true },
	{ name: Login.name, make: make("editor", "editor", "people"), agents: true },
	{ name: Tools.name, agents: true },
	{ name: Seeded.name, make: make("editor"), agents: true },
	{ name: "pi.things.pi", agents: true, workspace: { leaf: false } },
	{ name: TestLeaf.name, make: make("editor"), agents: true, workspace: { leaf: true } },
	{ name: TestArea.name, make: make("editor"), agents: true, workspace: { leaf: false } },
	{ name: TestSession.name, make: make("editor"), agents: true, workspace: { leaf: true } },
];
const MAX_DEPTH = 6;

/** The roles a random row gives (`none` among them: a party removed there). */
const ROLES: readonly Role[] = ["none", ...RUNGS, ...RUNGS];

/** The answers in a stable order, for comparing. */
const sorted = (answers: Readonly<Record<string, unknown>>) =>
	Object.entries(answers).sort(([a], [b]) => (a < b ? -1 : 1));

/** A caller as `Gives` names it. */
function callerKey(caller: Caller): CallerKey {
	return callerKeyOf(caller.kind === "person" ? caller : { kind: "agent", session: caller.session });
}

/** One watcher: what it holds, what it was told last and how often. */
type Watcher = { workspace: WorkspaceId; caller: Caller; last: Answers; calls: number; stop: () => void };

/** One random world and its run. */
class Run {
	readonly random: () => number;
	readonly workspaces: WorkspaceId[] = [];
	readonly parents = new Map<WorkspaceId, WorkspaceId>();
	readonly depth = new Map<WorkspaceId, number>();
	readonly things: ThingId[] = [];
	readonly persons: PersonId[] = [];
	readonly groups: GroupId[] = [];
	readonly sources: Source[];
	readonly w: World;
	store!: Reference<typeof ThingsStore>;
	renames = 0;
	/** Whether the random writes archive and restore workspaces too (the differential run's). */
	readonly archiving: boolean;
	/** Archives and restores that took or brought back a workspace. */
	archives = 0;
	restores = 0;

	constructor(w: World, seed: number, writes: { readonly archiving: boolean } = { archiving: false }) {
		this.w = w;
		this.archiving = writes.archiving;
		this.random = seeded(seed);
		this.sources = [
			{ kind: "plugin", plugin: BOARD_PLUGIN },
			{ kind: "thing", thing: ids.thing("share-one") },
			{ kind: "thing", thing: ids.thing("share-two") },
			{ kind: "manual" },
		];
	}

	below = (n: number) => Math.floor(this.random() * n);
	pick = <T>(list: readonly T[]): T => list[this.below(list.length)] as T;
	chance = (p: number) => this.random() < p;
	/** A workspace, more often one made early (near the root). */
	nearTheRoot = () => this.pick(this.workspaces.slice(0, 1 + this.below(1 + this.below(this.workspaces.length))));

	someParty(): Party {
		const roll = this.random();
		if (roll < 0.45) return { kind: "person", person: this.pick(this.persons) };
		if (roll < 0.75) return { kind: "group", group: this.pick(this.groups) };
		return { kind: "agent", session: sessionOf(this.pick(this.workspaces)) };
	}

	someCaller(): Caller {
		const roll = this.random();
		if (roll < 0.65) return { kind: "person", person: this.pick(this.persons) };
		if (roll < 0.7) return { kind: "person", person: ids.person("nobody-made-this-person") };
		return { kind: "agent", session: sessionOf(this.pick(this.workspaces)) };
	}

	/** A thing and the place it lives (often), or any place and thing (a write the store may refuse). */
	async someThing(): Promise<{ workspace: WorkspaceId; thing: ThingId }> {
		const thing = this.pick(this.things);
		const [place] = (await this.store.places.one.page({ thing }, 1, context)).items;
		return place !== undefined && this.chance(0.85)
			? { workspace: place.workspace, thing }
			: { workspace: this.pick(this.workspaces), thing };
	}

	/** A workspace at or below `workspace`, often. */
	atOrBelow(workspace: WorkspaceId): WorkspaceId {
		const under = this.workspaces.filter((w) => this.isAtOrBelow(w, workspace));
		return this.chance(0.8) ? this.pick(under) : this.pick(this.workspaces);
	}

	isAtOrBelow(w: WorkspaceId, above: WorkspaceId): boolean {
		for (let at: WorkspaceId | undefined = w; at !== undefined; at = this.parents.get(at))
			if (at === above) return true;
		return false;
	}

	async setUp(): Promise<void> {
		this.store = await this.w.host.get(ThingsStore, {}, context);
		const [pi] = (await this.store.workspaces.children.page({ parent: NO_PARENT }, 1, context)).items;
		this.workspaces.push(pi!.workspace);
		this.depth.set(pi!.workspace, 0);
		const plugin: Source = { kind: "plugin", plugin: ids.plugin("test.maker") };
		for (let i = 0; i < 7; i++)
			this.persons.push(await this.store.createPerson({ name: `p${i}`, madeBy: plugin }, context));
		// The machine's owner, the one person with the owner flag (Admin at Pi by the system's row).
		this.persons.push((await this.store.machineOwner({}, context)).person);
		for (let i = 0; i < 5; i++) {
			const managedBy =
				i === 3 ? ({ kind: "workspace", workspace: pi!.workspace } as const) : ({ kind: "people" } as const);
			this.groups.push(await this.store.makeGroup({ name: `g${i}`, managedBy }, context));
		}
		for (let i = 0; i < 10; i++) this.things.push(await this.make(Board.name, `t${i}`, pi!.workspace, plugin));
		// One of an `override` kind (one per place: a second there is refused); the random writes make more nearer.
		this.things.push(await this.make(Defaults.name, "d0", pi!.workspace, plugin));
		await this.capCase(pi!.workspace);
	}

	/** The cap's case, for every seed: the session whose agents see board t0 from Pi, and the board. */
	cap!: { readonly session: SessionId; readonly board: ThingId };

	/**
	 * A thing from above, written for every seed (the random writes seldom line it up): session S right below V, its own
	 * agents Editors there, see board t0 of Pi capped at Participant (rule (c)): Read, Write, Bash.
	 */
	async capCase(pi: WorkspaceId): Promise<void> {
		const plugin: Source = { kind: "plugin", plugin: ids.plugin("test.maker") };
		const v = await this.store.makeWorkspace(
			{ kind: TestArea.name, workspace: pi, name: "V", input: {}, by: plugin },
			context,
		);
		// A leaf with its agents an Editor there (a session made by the session kind shows nothing from above).
		const session = await this.store.makeWorkspace(
			{ kind: TestLeaf.name, workspace: v, name: "S", input: {}, by: plugin },
			context,
		);
		const agents = { kind: "agent", session: sessionOf(session) } as const;
		await this.store.setRole(
			{ workspace: session, party: agents, role: "editor", source: plugin, by: plugin },
			context,
		);
		for (const [id, parent, depth] of [
			[v, pi, 1],
			[session, v, 2],
		] as const) {
			this.workspaces.push(id);
			this.parents.set(id, parent);
			this.depth.set(id, depth);
		}
		this.cap = { session: sessionOf(session), board: this.things[0]! };
		// An override thing no random write names (in no list of the run's): which ones apply is compared all along.
		await this.make(Defaults.name, "d-fixed", v, { kind: "thing", thing: ids.thing("cap-case") });
	}

	/** The run's workspaces an archive took (`Things.archivedOf`). */
	async archived(): Promise<ReadonlySet<string>> {
		const answers = await this.store.archivedOf({ workspaces: this.workspaces }, context);
		return new Set(answers.filter((a) => a.archived).map((a) => a.workspace));
	}

	make(kind: KindName, name: string, workspace: WorkspaceId, by: Source): Promise<ThingId> {
		return this.store.make({ kind, name, workspace, input: {}, by }, context);
	}

	/** One random write; one the store refuses (`invalid`) leaves the disk as it was. */
	async write(): Promise<void> {
		try {
			await this.#write();
		} catch (error) {
			if (!isChordError(error, "invalid")) throw error;
		}
	}

	async #write(): Promise<void> {
		const s = this.store;
		const roll = this.below(100);
		if (roll < 8) {
			const parent = this.pick(this.workspaces.filter((w) => (this.depth.get(w) ?? 0) < MAX_DEPTH));
			const by: Source = { kind: "plugin", plugin: ids.plugin("test.maker") };
			// Some are leaves (sessions: their own agents' row written with them): a workspace under one is refused.
			const roll = this.below(100);
			const kind = roll < 15 ? TestSession.name : roll < 30 ? TestLeaf.name : TestArea.name;
			const id = await s.makeWorkspace({ kind, workspace: parent, name: "w", input: {}, by }, context);
			this.workspaces.push(id);
			this.parents.set(id, parent);
			this.depth.set(id, (this.depth.get(parent) ?? 0) + 1);
			if (this.chance(0.1)) await s.setDefaults({ workspace: id, showsThings: false }, context);
			if (this.chance(0.1)) await s.setPrivate({ workspace: id, private: true }, context);
		} else if (roll < 12 && this.archiving && this.chance(0.6)) {
			// Archived with its subtree (no workspace of anyone's until restored; below the first level, so most of the
			// tree stays asked), or an archived one restored through the nearest live workspace above it.
			const archived = await this.archived();
			if (this.chance(0.5)) {
				const thing = this.pick(this.workspaces.filter((w) => (this.depth.get(w) ?? 0) >= 2 && !archived.has(w)));
				const parent = this.parents.get(thing);
				if (thing !== undefined && parent !== undefined) {
					await s.setArchived({ parent, workspace: thing, archived: true }, context);
					this.archives++;
				}
			} else {
				const thing = this.pick(this.workspaces.filter((w) => archived.has(w)));
				let parent = this.parents.get(thing);
				while (parent !== undefined && archived.has(parent)) parent = this.parents.get(parent);
				if (thing !== undefined && parent !== undefined) {
					await s.setArchived({ parent, workspace: thing, archived: false }, context);
					this.restores++;
				}
			}
		} else if (roll < 12) {
			const workspace = this.pick(this.workspaces);
			if (this.chance(0.5)) await s.setDefaults({ workspace, showsThings: this.chance(0.7) }, context);
			else await s.setPrivate({ workspace, private: this.chance(0.4) }, context);
		} else if (roll < 22) {
			// A thing made somewhere (an override kind's second at one place is refused), by a person or an agent.
			const index = this.below(this.things.length);
			const workspace = this.nearTheRoot();
			const by: Source = this.chance(0.6)
				? { kind: "person", person: this.pick(this.persons) }
				: { kind: "agent", session: sessionOf(this.pick(this.workspaces)) };
			this.things[index] = await this.make(this.chance(0.3) ? Defaults.name : Board.name, "t", workspace, by);
		} else if (roll < 25) {
			// Moved to a place below or elsewhere, or removed (removing is deleting).
			const { workspace, thing } = await this.someThing();
			if (this.chance(0.6)) await s.move({ workspace: this.pick(this.workspaces), from: workspace, thing }, context);
			else await s.remove({ workspace, thing }, context);
		} else if (roll < 28) {
			// A rename: a fact that decides no access, patched by key (decision 176).
			const name = `n${this.below(1000)}`;
			if (this.chance(0.3)) await s.renameWorkspace({ workspace: this.pick(this.workspaces), name }, context);
			else await s.rename({ thing: this.pick(this.things), name }, context);
			this.renames++;
		} else if (roll < 48) {
			// A party's row at a place: near the root often, with plugin roles never (the test kinds name none).
			await s.setRole(
				{
					workspace: this.chance(0.7) ? this.nearTheRoot() : this.pick(this.workspaces),
					party: this.someParty(),
					role: this.pick(ROLES),
					source: this.pick(this.sources),
					by: this.pick(this.sources),
				},
				context,
			);
		} else if (roll < 56) {
			// A party's row on a thing, where it lives or below.
			const { workspace, thing } = await this.someThing();
			await s.setRole(
				{
					workspace: this.atOrBelow(workspace),
					thing,
					party: this.someParty(),
					role: this.pick(ROLES),
					source: this.pick(this.sources),
					by: this.pick(this.sources),
				},
				context,
			);
		} else if (roll < 62) {
			const party = this.someParty();
			if (this.chance(0.5)) await s.unsetRole({ workspace: this.pick(this.workspaces), party }, context);
			else {
				const { workspace, thing } = await this.someThing();
				await s.unsetRole({ workspace, thing, party }, context);
			}
		} else if (roll < 72) {
			await s.setSwitch(
				{
					workspace: this.pick(this.workspaces),
					item: { kind: "thing", thing: this.pick(this.things) },
					...(this.chance(0.2) ? {} : { shown: this.chance(0.5) }),
				},
				context,
			);
		} else if (roll < 84) {
			await s.addToGroup(
				{ group: this.pick(this.groups), person: this.pick(this.persons), source: this.pick(this.sources) },
				context,
			);
		} else if (roll < 90) {
			await s.removeFromGroup(
				{ group: this.pick(this.groups), person: this.pick(this.persons), source: this.pick(this.sources) },
				context,
			);
		} else if (roll < 91) {
			// An automated source: what was done by hand (`manual`) is no cleanup's.
			const automated = this.sources.filter((source): source is CleanupSource => source.kind !== "manual");
			await s.deleteEverythingFrom({ source: this.pick(automated) }, context);
		} else {
			this.things.push(
				await this.make(
					Board.name,
					"t",
					this.pick(this.workspaces),
					this.chance(0.5)
						? { kind: "person", person: this.pick(this.persons) }
						: { kind: "agent", session: sessionOf(this.pick(this.workspaces)) },
				),
			);
		}
	}
}

/** The store's answers for (`workspace`, `caller`) now: a `Gives` held for the question and released. */
async function asked(w: World, workspace: WorkspaceId, caller: Caller): Promise<Answers> {
	const gives = await w.host.get(Gives, { workspace, callerKey: callerKey(caller) }, context);
	try {
		return gives.answers.value;
	} finally {
		gives.release();
	}
}

/** A watcher of `Gives`: checks each call tells something new. */
async function watch(w: World, workspace: WorkspaceId, caller: Caller): Promise<Watcher> {
	const gives = await w.host.get(Gives, { workspace, callerKey: callerKey(caller) }, context);
	const watching = await gives.answers.watch(context);
	const watcher: Watcher = { workspace, caller, last: watching.value, calls: 0, stop: () => {} };
	watching.start(async (call) => {
		if (call.kind !== "value") return;
		assert.notDeepEqual(sorted(call.value), sorted(watcher.last), "told the answers it already had");
		watcher.last = call.value;
		watcher.calls++;
	});
	watcher.stop = () => {
		void watching.stop();
		gives.release();
	};
	return watcher;
}

/** A turn for followed values to reach their watches. */
const settle = () => new Promise((resolve) => setImmediate(resolve));

/** Runs seed `seed`: `writes` random writes after the setup. */
async function run(t: TestContext, seed: number, writes: number): Promise<void> {
	// This run compares answers, never counters. Don't retain every measurement across the writes.
	const w = await world(context, [], { recording: "none" });
	t.after(() => w.close(context));
	const r = new Run(w, seed, { archiving: true });
	await r.setUp();
	// The cap's case, before any random write: the agents of S get Participant's ticks on t0 of Pi, as the reference.
	const agentsOfS: Caller = { kind: "agent", session: r.cap.session };
	const capped = await watch(w, r.cap.session, agentsOfS);
	assert.deepEqual(capped.last[r.cap.board]?.ticks, ["bash", "read", "write"]);
	assert.deepEqual(
		answersFrom(readEverything(w.path), KINDS, MAKE_KINDS, r.cap.session, agentsOfS)[r.cap.board]?.ticks,
		["bash", "read", "write"],
	);
	for (let i = 0; i < 250; i++) await r.write();
	// Kept for the whole run: checked after every write as the others are.
	const watchers = new Set<Watcher>([capped]);
	const startWatcher = async () => watchers.add(await watch(w, r.pick(r.workspaces), r.someCaller()));
	for (let i = 0; i < 40; i++) await startWatcher();
	let sampled = 0;
	let nearest = 0;
	let withTicks = 0;
	let withOwn = 0;
	let sampledLive = 0;
	for (let step = 0; step < writes; step++) {
		await r.write();
		await settle();
		if (r.chance(0.1)) {
			const stopped = r.pick([...watchers].filter((watcher) => watcher !== capped));
			stopped.stop();
			watchers.delete(stopped);
			await startWatcher();
		}
		const all = readEverything(w.path);
		if (all.places.filter((link) => link.kind === Defaults.name).length > 2) nearest++;
		for (const watcher of watchers) {
			assert.deepEqual(
				sorted(watcher.last),
				sorted(answersFrom(all, KINDS, MAKE_KINDS, watcher.workspace, watcher.caller)),
				`step ${step}: a watcher is behind`,
			);
		}
		for (let i = 0; i < 5; i++) {
			const [workspace, caller] = [r.pick(r.workspaces), r.someCaller()];
			const answers = await asked(w, workspace, caller);
			assert.deepEqual(
				sorted(answers),
				sorted(answersFrom(all, KINDS, MAKE_KINDS, workspace, caller)),
				`step ${step}: a question`,
			);
			sampled++;
			// An archived workspace is asked too (it answers nothing); the own ticks are counted over live ones.
			if (all.workspaces.some(({ id }) => id === workspace)) sampledLive++;
			if (Object.entries(answers).some(([thing]) => thing !== workspace)) withTicks++;
			if ((answers[workspace]?.ticks.length ?? 0) > 0) withOwn++;
		}
	}
	// A fresh World (the store's next object, after a reload) answers the same, for every workspace and caller.
	await w.reload("pi.things", context);
	const all = readEverything(w.path);
	for (const workspace of r.workspaces) {
		for (const caller of [
			...r.persons.map((person) => ({ kind: "person", person }) as const),
			{ kind: "agent", session: sessionOf(workspace) } as const,
		]) {
			assert.deepEqual(
				sorted(await asked(w, workspace, caller)),
				sorted(answersFrom(all, KINDS, MAKE_KINDS, workspace, caller)),
			);
		}
	}
	const calls = [...watchers].reduce((sum, watcher) => sum + watcher.calls, 0);
	for (const watcher of watchers) watcher.stop();
	assert.ok(withTicks / sampled > 0.1, `only ${withTicks} of ${sampled} questions gave things`);
	// The world had leaves and things of a `nearest` kind (their stacking) in it, and renames.
	const leaves = w.rows("workspaces").some((row) => row.kind === TestLeaf.name);
	assert.ok(leaves, "no leaf was made");
	assert.ok(nearest > 0, "no nearest thing was linked while the watchers were checked");
	assert.ok(r.renames > 0, "no rename");
	assert.ok(r.archives > 0 && r.restores > 0, `${r.archives} archives, ${r.restores} restores`);
	assert.ok(withOwn / sampledLive > 0.05, `only ${withOwn} of ${sampledLive} questions gave a workspace's own ticks`);
	assert.ok(calls > 30, `watchers were told only ${calls} times`);
	assert.deepEqual(w.errors, []);
	t.diagnostic(
		`seed ${seed}: ${r.workspaces.length} workspaces, ${sampled} questions (${Math.round((100 * withTicks) / sampled)}% with things, ${Math.round((100 * withOwn) / sampled)}% with own ticks), ${r.renames} renames, ${r.archives} archives, ${r.restores} restores, ${calls} watcher calls`,
	);
}

/** The reference's kinds with the lamp, a seeded kind a lock may take. */
const LOCK_KINDS: KindTicks = kindTicksOf([Board, WorkspaceContractKind, Defaults, Login, Lamp]);

/** The kinds as `makes` reads them with the lamp's (made at Editor). */
const LOCK_MAKE_KINDS: MakeKinds = [...MAKE_KINDS, { name: Lamp.name, make: make("editor"), agents: true }];

/** The locks of the installed snapshot `now`, as the reference takes them (the lamp withholds Edit). */
function locksOf(now: PolicyNow): ReadonlyMap<string, KindLock> {
	const locks = new Map<string, KindLock>();
	for (const [kind, { seed }] of now.gates) locks.set(kind, { seed, state: "gated", withholds: ["edit"] });
	for (const [kind, { seed }] of now.locked) locks.set(kind, { seed, state: "inForce", withholds: ["edit"] });
	return locks;
}

/**
 * Runs seed `seed` with the lamp beside the test kinds: random writes (the seed and other lamps among the things they
 * hide, move, remove and give roles on), while the Pi's own `pi.json` locks the lamp (in force), changes the locked
 * value while its conversion is held (gated), and lets it apply again; after every write every watcher and a sample of
 * fresh questions agree with the reference given the locks installed.
 */
async function runLocked(t: TestContext, seed: number, writes: number): Promise<void> {
	resetLamp();
	const admin = await realpath(await mkdtemp(join(tmpdir(), "pi-roam-admin-")));
	const w = await world(context, [LAMP], { admin: { folder: admin }, recording: "none" });
	t.after(async () => {
		await w.close(context);
		await rm(admin, { recursive: true, force: true });
	});
	const snapshot = await w.host.registry(PolicySnapshots, context);
	let written = 0;
	const file = async (on: boolean) => {
		const content = { kinds: { [Lamp.name]: { value: { on }, lock: true } }, n: ++written };
		await writeFile(join(w.configDir, "pi.json"), JSON.stringify(content), { mode: 0o600 });
	};
	const policyUntil = (done: (now: PolicyNow) => boolean, what: string) =>
		until(
			snapshot as Parameters<typeof until>[0],
			(now) => now !== undefined && done(now as PolicyNow),
			within(what, context),
		);
	const r = new Run(w, seed);
	await r.setUp();
	const one = await w.host.get(OneThing, { kind: Lamp.name }, context);
	const lamp = (await until(one.thing, (id) => id !== "", within("the seeded lamp", context))) as ThingId;
	one.release();
	r.things.push(lamp);
	const by: Source = { kind: "plugin", plugin: ids.plugin("test.maker") };
	for (let i = 0; i < 3; i++) r.things.push(await r.make(Lamp.name, `l${i}`, r.pick(r.workspaces), by));
	for (let i = 0; i < 150; i++) await r.write();
	const watchers = new Set<Watcher>();
	for (let i = 0; i < 30; i++) watchers.add(await watch(w, r.pick(r.workspaces), r.someCaller()));
	const converting = Promise.withResolvers<void>();
	let seedAnswered = 0;
	for (let step = 0; step < writes; step++) {
		if (step === Math.floor(writes / 4)) {
			await file(true);
			await policyUntil((now) => now.locked.has(Lamp.name), "in force");
		} else if (step === Math.floor(writes / 2)) {
			const started = Promise.withResolvers<void>();
			LAMP_HOLDS.converting = converting.promise;
			LAMP_HOLDS.started = { converting: started.resolve };
			await file(false);
			await started.promise;
			assert.equal(snapshot.value!.gates.get(Lamp.name)?.kind, "applying");
		} else if (step === Math.floor((3 * writes) / 4)) {
			converting.resolve();
			await policyUntil((now) => now.locked.has(Lamp.name), "in force again");
		}
		await r.write();
		await settle();
		const all = readEverything(w.path);
		const kinds = lockedKinds(LOCK_KINDS, locksOf(snapshot.value!));
		for (const watcher of watchers)
			assert.deepEqual(
				sorted(watcher.last),
				sorted(answersFrom(all, kinds, LOCK_MAKE_KINDS, watcher.workspace, watcher.caller)),
				`step ${step}: a watcher is behind`,
			);
		for (let i = 0; i < 5; i++) {
			const [workspace, caller] = [r.pick(r.workspaces), r.someCaller()];
			const answers = await asked(w, workspace, caller);
			assert.deepEqual(
				sorted(answers),
				sorted(answersFrom(all, kinds, LOCK_MAKE_KINDS, workspace, caller)),
				`step ${step}: a question`,
			);
			if (answers[lamp] !== undefined) seedAnswered++;
		}
	}
	for (const watcher of watchers) watcher.stop();
	assert.ok(seedAnswered > 0, "the seed was never answered");
	assert.deepEqual(w.errors, []);
}

describe("the World against the reference", () => {
	for (const seed of [1, 2, 3, 4, 5, 6, 7, 8]) {
		it(`random writes agree with the reference, seed ${seed}`, (t) => run(t, seed, 150));
	}
	for (const seed of [11, 12]) {
		it(`random writes under a lock agree with the reference, seed ${seed}`, (t) => runLocked(t, seed, 120));
	}
});

/** The ticks of `Board` (`granted` holds them beside the members they give). */
const BOARD_TICKS: ReadonlySet<string> = new Set(ticksOf(Board.contract).map(({ name }) => name));

/** The principal behind `caller`. */
function principalOf(caller: Caller): PiRoamPrincipal {
	return caller.kind === "person"
		? { kind: "person", person: caller.person, name: caller.person }
		: { kind: "worker", session: caller.session };
}

/** The ticks a reference to board `thing` in `workspace`, held as `principal`, is granted: Chord's closure. */
function grantedTicks(w: World, principal: PiRoamPrincipal, workspace: WorkspaceId, thing: ThingId): Promise<string[]> {
	return w.host.root(
		async (ctx) => {
			const ref = await ctx.get(Board.contract, { workspace, thing }, { readyTimeout: 2000 });
			try {
				return [...ref.granted].filter((name) => BOARD_TICKS.has(name)).sort();
			} finally {
				ref.release();
			}
		},
		context,
		{ principal },
	);
}

describe("answers read as data against a reference's granted ticks", () => {
	it("lists a tick and every tick it gives: Write (Participant) answers Read too, as the reference is granted", async (t) => {
		const w = await world(context);
		t.after(() => w.close(context));
		const store = await w.host.get(ThingsStore, {}, context);
		const pi = (await store.workspaces.children.page({ parent: NO_PARENT }, 1, context)).items[0]!.workspace;
		const by: Source = { kind: "plugin", plugin: ids.plugin("test.maker") };
		const bob = await store.createPerson({ name: "Bob", madeBy: by }, context);
		const party = { kind: "person", person: bob } as const;
		await store.setRole({ workspace: pi, party, role: "participant", source: by, by }, context);
		const board = await store.make({ kind: Board.name, name: "B", workspace: pi, input: {}, by }, context);
		const answer = await store.answerOf(
			{ workspace: pi, thing: board, callerKey: callerKeyOf({ kind: "person", person: bob }) },
			context,
		);
		assert.deepEqual(answer?.ticks, ["look", "read", "write"]);
		const principal: PiRoamPrincipal = { kind: "person", person: bob, name: "Bob" };
		assert.deepEqual(await grantedTicks(w, principal, pi, board), ["look", "read", "write"]);
	});

	for (const seed of [1, 2, 3]) {
		it(`equal for every person's and agent's answer on a board after random writes, seed ${seed}`, async (t) => {
			const w = await world(context);
			t.after(() => w.close(context));
			const r = new Run(w, seed, { archiving: true });
			await r.setUp();
			for (let i = 0; i < 200; i++) await r.write();
			const live = new Set(readEverything(w.path).workspaces.map(({ id }) => id));
			let compared = 0;
			let closed = 0;
			for (let i = 0; i < 60; i++) {
				const workspace = r.pick(r.workspaces.filter((id) => live.has(id)));
				const caller = r.someCaller();
				const principal = principalOf(caller);
				const answers = await asked(w, workspace, caller);
				for (const [thing, answer] of Object.entries(answers)) {
					if (answer.kind !== Board.name) continue;
					assert.deepEqual(
						[...answer.ticks],
						await grantedTicks(w, principal, workspace, ids.thing(thing)),
						`${callerKey(caller)} on ${thing} at ${workspace}`,
					);
					compared++;
					if (answer.ticks.includes("write")) closed++;
				}
			}
			// Enough answers compared, some through a tick that gives another (Write giving Read).
			assert.ok(compared > 50, `only ${compared} answers compared`);
			assert.ok(closed > 0, "no answer held Write");
			t.diagnostic(`seed ${seed}: ${compared} answers compared, ${closed} with Write`);
		});
	}
});

describe("an uninstalled kind's things against the reference", () => {
	/** The kinds to make while the board's plugin is uninstalled: the board can't be made. */
	const makeKinds = MAKE_KINDS.filter(({ name }) => name !== Board.name);
	/** `answers` (the reference's) as they are while the board's plugin is uninstalled: its things at version 0. */
	const uninstalled = (answers: ReturnType<typeof answersFrom>) =>
		Object.fromEntries(
			Object.entries(answers).map(([thing, answer]) => [
				thing,
				answer !== undefined && answer.kind === Board.name ? { ...answer, version: 0 } : answer,
			]),
		);

	/** The reference's answers at `workspace` for `caller` over the store as it is, the board's plugin uninstalled. */
	const expectedOf = (w: World) => {
		const all = readEverything(w.path);
		return (workspace: WorkspaceId, caller: Caller) =>
			sorted(uninstalled(answersFrom(all, KINDS, makeKinds, workspace, caller)));
	};

	/** Once `watcher`'s answers are `expected`'s. */
	const agreed = (watcher: Watcher, expected: ReturnType<typeof expectedOf>) =>
		eventually(
			() => Promise.resolve(sorted(watcher.last)),
			(last) => isDeepStrictEqual(last, expected(watcher.workspace, watcher.caller)),
		);

	/** Uninstalls the board's plugin from `w`'s host. */
	const uninstall = (w: World) =>
		w.reload(
			BOARD_PATH,
			context,
			defineFacet(() => {}),
		);

	// The kind's ticks, rungs and stacking recorded at its registration answer its things while it is gone.
	it("keeps the cap: the agents of S keep Participant's ticks on t0 of Pi, as the reference says", async (t) => {
		const w = await world(context);
		t.after(() => w.close(context));
		const r = new Run(w, 11);
		await r.setUp();
		const capped = await watch(w, r.cap.session, { kind: "agent", session: r.cap.session });
		const ticks = ["bash", "read", "write"];
		assert.deepEqual(capped.last[r.cap.board]?.ticks, ticks);
		await uninstall(w);
		await agreed(capped, expectedOf(w));
		assert.deepEqual(capped.last[r.cap.board], { ...capped.last[r.cap.board], version: 0, ticks });
		capped.stop();
	});

	it("answers them by the kind's recorded ticks as before it went, at version 0; also after a restart with it still gone", async (t) => {
		const w = await world(context);
		t.after(() => w.close(context));
		const r = new Run(w, 11);
		await r.setUp();
		for (let i = 0; i < 200; i++) await r.write();
		const watchers: Watcher[] = [];
		for (let i = 0; i < 20; i++) watchers.push(await watch(w, r.pick(r.workspaces), r.someCaller()));
		await uninstall(w);
		const expected = expectedOf(w);
		let boards = 0;
		let agents = 0;
		for (const watcher of watchers) {
			await agreed(watcher, expected);
			const held = Object.values(watcher.last).filter((answer) => answer?.kind === Board.name).length;
			boards += held;
			if (watcher.caller.kind !== "person") agents += held;
		}
		assert.ok(boards > 0 && agents > 0, `boards held: ${boards}, to agents: ${agents}`);
		for (const watcher of watchers) watcher.stop();
		const questions = r.workspaces.slice(0, 30).map((workspace) => [workspace, r.someCaller()] as const);
		for (const [workspace, caller] of questions)
			assert.deepEqual(sorted(await asked(w, workspace, caller)), expected(workspace, caller));
		// A restart with the kind's plugin still gone: the same answers, from the recorded ticks the store loaded.
		await w.stop(context);
		const next = await world(context, [], { at: w.path, without: [BOARD_PATH] });
		t.after(() => next.close(context));
		for (const [workspace, caller] of questions)
			assert.deepEqual(sorted(await asked(next, workspace, caller)), expected(workspace, caller));
		assert.deepEqual(next.errors, []);
	});
});

describe("what a change asks", () => {
	const BY: Source = { kind: "plugin", plugin: ids.plugin("test.maker") };

	/** A world with Ada present in Team and Club (each a workspace under Pi), a board in each. */
	async function teamAndClub(w: World) {
		const store = await w.host.get(ThingsStore, {}, context);
		const pi = (await store.workspaces.children.page({ parent: NO_PARENT }, 1, context)).items[0]!.workspace;
		const ada = await store.createPerson({ name: "Ada", madeBy: BY }, context);
		const plain = (name: string) =>
			store.makeWorkspace({ kind: TestArea.name, workspace: pi, name, input: {}, by: BY }, context);
		const [team, club] = [await plain("Team"), await plain("Club")];
		for (const at of [team, club])
			await store.setRole(
				{ workspace: at, party: { kind: "person", person: ada }, role: "editor", source: BY, by: BY },
				context,
			);
		const board = (workspace: WorkspaceId, name: string) =>
			store.make({ kind: Board.name, name, workspace, input: {}, by: BY }, context);
		const [plan, log] = [await board(team, "Plan"), await board(club, "Log")];
		return { store, pi, ada, team, club, plan, log };
	}

	it("a rename patches only the views where the thing is available, asks none again, and keeps the other answers", async (t) => {
		const w = await world(context);
		t.after(() => w.close(context));
		const { store, pi, ada, team, club, plan, log } = await teamAndClub(w);
		// Plan comes down to Shop below Team, where Ada is too.
		const shop = await store.makeWorkspace(
			{ kind: TestArea.name, workspace: team, name: "Shop", input: {}, by: BY },
			context,
		);
		const views = await Promise.all(
			[pi, team, club, shop].map((workspace) => watch(w, workspace, { kind: "person", person: ada })),
		);
		const [team0, club0] = [views[1]!.last, views[2]!.last];
		const [asks, renames] = [w.count(thingsPlugin.id("world-asks")), w.count(thingsPlugin.id("world-renames"))];
		await store.rename({ thing: plan, name: "Plan B" }, context);
		await settle();
		// Two views patched by key (Team's, Shop's), none computed again; Pi's view shows nothing of it (Ada is not present
		// in Pi), Club's neither (it doesn't come down there).
		assert.deepEqual(
			[w.count(thingsPlugin.id("world-asks")) - asks, w.count(thingsPlugin.id("world-renames")) - renames],
			[0, 2],
		);
		assert.equal(views[1]!.last[plan]?.name, "Plan B");
		assert.equal(views[3]!.last[plan]?.name, "Plan B");
		assert.deepEqual(
			views.map(({ calls }) => calls),
			[0, 1, 0, 1],
		);
		assert.equal(views[2]!.last[log], club0[log]);
		assert.notEqual(views[1]!.last[plan], team0[plan]);
		for (const view of views) view.stop();
	});

	it("a write that decides no access asks no view; a role row asks only its party's views at and below its place", async (t) => {
		const w = await world(context);
		t.after(() => w.close(context));
		const { store, ada, team, club, plan } = await teamAndClub(w);
		const views = await Promise.all(
			[team, club].map((workspace) => watch(w, workspace, { kind: "person", person: ada })),
		);
		let asks = w.count(thingsPlugin.id("world-asks"));
		await store.setView({ thing: plan, view: ids.view("board.big") }, context);
		await settle();
		assert.equal(w.count(thingsPlugin.id("world-asks")) - asks, 0);
		asks = w.count(thingsPlugin.id("world-asks"));
		const bo = await store.createPerson({ name: "Bo", madeBy: BY }, context);
		await store.setRole(
			{ workspace: team, party: { kind: "person", person: bo }, role: "editor", source: BY, by: BY },
			context,
		);
		await settle();
		// Bo holds no view: nobody else's rung changed.
		assert.equal(w.count(thingsPlugin.id("world-asks")) - asks, 0);
		asks = w.count(thingsPlugin.id("world-asks"));
		await store.setRole(
			{ workspace: team, party: { kind: "person", person: ada }, role: "viewer", source: BY, by: BY },
			context,
		);
		await settle();
		// Ada's view in Team only: Club's is not below Team.
		assert.equal(w.count(thingsPlugin.id("world-asks")) - asks, 1);
		for (const view of views) view.stop();
	});

	it("memoizes a workspace with workspaces below it and a watched one; a leaf nobody watches is computed each time", async (t) => {
		const w = await world(context);
		t.after(() => w.close(context));
		const { store, ada, team } = await teamAndClub(w);
		const leaf = await store.makeWorkspace(
			{ kind: TestLeaf.name, workspace: team, name: "s", input: {}, by: BY },
			context,
		);
		const callerKey = callerKeyOf({ kind: "person", person: ada });
		const computes = () => w.count(thingsPlugin.id("world-computes"));
		// Team (a workspace below it) is memoized: asking twice computes nothing the second time.
		await store.answerOf({ workspace: team, thing: team, callerKey }, context);
		let before = computes();
		await store.answerOf({ workspace: team, thing: team, callerKey }, context);
		assert.equal(computes() - before, 0);
		// The leaf, watched by nobody, is computed for each question and kept nowhere.
		before = computes();
		for (let i = 0; i < 3; i++) await store.answerOf({ workspace: leaf, thing: leaf, callerKey }, context);
		assert.equal(computes() - before, 3);
		// Watched, it is memoized while the view lasts; released, computed again.
		const view = await watch(w, leaf, { kind: "person", person: ada });
		before = computes();
		await store.answerOf({ workspace: leaf, thing: leaf, callerKey }, context);
		assert.equal(computes() - before, 0);
		view.stop();
		await settle();
		before = computes();
		await store.answerOf({ workspace: leaf, thing: leaf, callerKey }, context);
		assert.equal(computes() - before, 1);
	});

	it("an answer handed out never changes; an unchanged thing's answer keeps its object", async (t) => {
		const w = await world(context);
		t.after(() => w.close(context));
		const { store, ada, team, plan } = await teamAndClub(w);
		const view = await watch(w, team, { kind: "person", person: ada });
		const old = view.last;
		const copy = structuredClone(old);
		await store.make({ kind: Board.name, name: "More", workspace: team, input: {}, by: BY }, context);
		await settle();
		assert.deepEqual(old, copy);
		assert.notEqual(view.last, old);
		assert.equal(view.last[plan], old[plan]);
		view.stop();
	});

	it("a person renamed is a label: patched by key in each list and each Locate, none asked anew", async (t) => {
		// ERNDL-1273 (moved from ERNDL-1247): names decide no access.
		const { w, engine } = await worldWithEngine(context);
		t.after(() => w.close(context));
		const { store, ada, team, club } = await teamAndClub(w);
		const leo = await store.createPerson({ name: "Leo", madeBy: BY }, context);
		await store.setRole(
			{ workspace: team, party: { kind: "person", person: leo }, role: "editor", source: BY, by: BY },
			context,
		);
		await store.setRole(
			{ workspace: club, party: { kind: "agent", session: sessionOf(club) }, role: "editor", source: BY, by: BY },
			context,
		);
		const asker = { kind: "person", person: ada } as const;
		const told: string[] = [];
		const observer = (name: string) => ({ advance: () => void told.push(name), end: () => {} });
		const attached = [
			await engine.attachList({ list: "share", workspace: team, asker, thing: "" }, observer("people")),
			await engine.attachList({ list: "share", workspace: club, asker, thing: "" }, observer("club")),
			await engine.attachList({ list: "picker", workspace: team, asker, purpose: "people" }, observer("picker")),
			await engine.attachValue(
				{
					kind: "locate",
					workspace: team,
					asker,
					thing: ids.thing(""),
					person: leo,
					group: ids.group(""),
					under: ids.workspace(""),
				},
				observer("locate"),
			),
		];
		const [lists, patches] = [w.count(thingsPlugin.id("world-lists")), w.count(thingsPlugin.id("world-patches"))];
		await store.renamePerson({ person: leo, name: "Leonardo" }, context);
		await settle();
		// Each source showing Leo patched once (Club's list shows him not); none asked again, no agent re-rowed.
		assert.deepEqual(told.sort(), ["locate", "people", "picker"]);
		assert.deepEqual(
			[w.count(thingsPlugin.id("world-lists")) - lists, w.count(thingsPlugin.id("world-patches")) - patches],
			[0, 3],
		);
		// The same name tells nothing.
		told.length = 0;
		await store.renamePerson({ person: leo, name: "Leonardo" }, context);
		await settle();
		assert.deepEqual(told, []);
		// A membership still decides presence: the people lists and the picker are asked again.
		const kids = await store.makeGroup({ name: "Kids", managedBy: { kind: "people" } }, context);
		const asked = w.count(thingsPlugin.id("world-lists"));
		await store.addToGroup({ group: kids, person: leo, source: BY }, context);
		await settle();
		assert.ok(w.count(thingsPlugin.id("world-lists")) - asked >= 1);
		for (const each of attached) each?.detach();
	});

	it("a group view is asked only by the commits that touch where it looked or whom it names", async (t) => {
		const w = await world(context);
		t.after(() => w.close(context));
		const { store, ada, team, club } = await teamAndClub(w);
		const kids = await store.makeGroup({ name: "Kids", managedBy: { kind: "people" } }, context);
		await store.setRole(
			{ workspace: team, party: { kind: "group", group: kids }, role: "editor", source: BY, by: BY },
			context,
		);
		const principal = { kind: "person", person: ada, name: "Ada" } as const;
		await w.host.root(
			async (ctx) => {
				const group = await ctx.get(Group, { group: kids }, { readyTimeout: 500 });
				const asks = () => w.count(thingsPlugin.id("world-group-asks"));
				let before = asks();
				await store.setRole(
					{
						workspace: club,
						party: { kind: "agent", session: sessionOf(club) },
						role: "editor",
						source: BY,
						by: BY,
					},
					context,
				);
				await settle();
				assert.equal(asks() - before, 0, "a commit elsewhere asks no group view");
				before = asks();
				await store.unsetRole({ workspace: team, party: { kind: "group", group: kids } }, context);
				await settle();
				assert.ok(asks() - before >= 1);
				await until(group.state, (state) => state.kind !== "live", within("Ada no longer sees Kids", context));
			},
			context,
			{ principal },
		);
	});
});

/** An observer that keeps what it is told. */
function told(into: Answers[], ended: string[] = []): FollowObserver<unknown> {
	return {
		advance: (call) => void (call.kind === "value" && into.push(call.value as Answers)),
		end: (end) => void ended.push(end.kind),
	};
}

const ADA = { kind: "person", person: ids.person("ada") } as const;

/** A tick's reach at Viewer, for people and agents. */
const VIEWER_REACH: Reach = { people: { rung: "viewer", roles: [] }, agents: { rung: "viewer", roles: [] } };

describe("the World's own mechanics, on its caches", () => {
	// A kind's record landing after its plugin went (the registration's commit behind others) answers its things.
	it("answers a kind no plugin registers once its recorded ticks land, at version 0", async (t) => {
		const { world: w, write, put, tables } = await probe(t);
		const GONE = ids.kind("test.gone");
		const by = { kind: "plugin", plugin: ids.plugin("test.maker") } as const;
		await write((tx) => {
			put.line(tx, ids.workspace("pi"));
			put.role(tx, ids.workspace("pi"), ADA, "editor");
			tx.put(tables.things, {
				thing: ids.thing("relic"),
				kind: GONE,
				name: "relic",
				view: ids.view(""),
				madeBy: by,
				madeByKey: sourceKey(by),
				madeAt: ids.epochMs(0),
				fixed: false,
				...NO_FACTS,
			});
			tx.put(tables.places, { workspace: ids.workspace("pi"), thing: ids.thing("relic"), kind: GONE });
		});
		const heard: Answers[] = [];
		const attached = await w.attach(ids.workspace("pi"), ADA, told(heard));
		// Never recorded: its rows count for nobody.
		assert.equal(attached?.value.relic, undefined);
		await write((tx) =>
			tx.put(tables.kindForms, {
				kind: GONE,
				version: 0,
				fingerprint: "",
				ticks: {
					version: 3,
					ticks: [{ name: "use", for: "all", atLeast: VIEWER_REACH, here: false, gives: [] }],
					override: false,
					placeAtLeast: null,
				},
			}),
		);
		assert.deepEqual(heard.at(-1)?.relic, { ...heard.at(-1)?.relic, kind: GONE, version: 0, ticks: ["use"] });
		attached?.detach();
	});

	it("a workspace watched before it exists answers nothing; made, its view is told what it gives", async (t) => {
		const { world: w, write, put } = await probe(t);
		await write((tx) => {
			put.line(tx, ids.workspace("pi"));
			put.board(tx, ids.thing("sketch"), ids.workspace("pi"));
		});
		const heard: Answers[] = [];
		const attached = await w.attach(ids.workspace("later"), ADA, told(heard));
		assert.deepEqual(attached?.value, {});
		await write((tx) => {
			put.line(tx, ids.workspace("later"), ids.workspace("pi"));
			put.role(tx, ids.workspace("later"), { kind: "person", person: ids.person("ada") }, "editor");
		});
		assert.deepEqual(Object.keys(heard.at(-1) ?? {}).sort(), ["later", "sketch"]);
		// Pi's board, through Later: Ada's Editor there capped at Participant (rule (c)).
		assert.deepEqual(heard.at(-1)?.sketch?.ticks, ["look", "read", "write"]);
		// An Editor there, Ada is present with the workspace ticks an Editor has, and may make (the board).
		assert.deepEqual(heard.at(-1)?.later?.ticks, ["hide", "make", "move", "present", "rename", "request"]);
	});

	it("a watcher detached by another's advance is not told; one that throws keeps no other from being told", async (t) => {
		const { world: w, write, put } = await probe(t);
		await write((tx) => {
			put.line(tx, ids.workspace("pi"));
			put.role(tx, ids.workspace("pi"), { kind: "person", person: ids.person("ada") }, "editor");
		});
		let detachSecond = () => {};
		let [second, third] = [0, 0];
		const bad: FollowObserver<unknown> = {
			advance: () => {
				detachSecond();
				throw new Error("observer failed");
			},
			end() {},
		};
		await w.attach(ids.workspace("pi"), ADA, bad);
		const attached = await w.attach(ids.workspace("pi"), ADA, { advance: () => void second++, end() {} });
		await w.attach(ids.workspace("pi"), ADA, { advance: () => void third++, end() {} });
		detachSecond = attached!.detach;
		const reported = t.mock.method(console, "error", () => {});
		await write((tx) => put.board(tx, ids.thing("sketch"), ids.workspace("pi")));
		reported.mock.restore();
		assert.deepEqual([second, third], [0, 1]);
		assert.equal(reported.mock.callCount(), 1);
	});

	it("a write deciding no access visits no memo and asks no view", async (t) => {
		const { world: w, write, put, tables, count } = await probe(t);
		await write((tx) => {
			put.line(tx, ids.workspace("pi"));
			put.role(tx, ids.workspace("pi"), { kind: "person", person: ids.person("ada") }, "editor");
			put.board(tx, ids.thing("sketch"), ids.workspace("pi"));
			for (let i = 0; i < 64; i++) put.line(tx, ids.workspace(`w${i}`), ids.workspace("pi"));
		});
		for (let i = 0; i < 64; i++) await w.attach(ids.workspace(`w${i}`), ADA, told([]));
		const asks = count(thingsPlugin.id("world-asks"));
		// Every memo is a Map entry: a walk would visit them.
		const iterate = Map.prototype[Symbol.iterator];
		let visited = 0;
		Map.prototype[Symbol.iterator] = function (this: Map<unknown, unknown>) {
			visited += this.size;
			return iterate.call(this);
		};
		try {
			await write((tx) =>
				tx.update(tables.things, { thing: ids.thing("sketch") }, { view: ids.view("test.board.full") }),
			);
		} finally {
			Map.prototype[Symbol.iterator] = iterate;
		}
		assert.ok(visited < 16, `${visited} Map entries visited`);
		assert.equal(count(thingsPlugin.id("world-asks")) - asks, 0);
	});

	it("a link among 50 watched workspaces asks the one view there", async (t) => {
		const { world: w, write, put, count } = await probe(t);
		await write((tx) => {
			put.line(tx, ids.workspace("pi"));
			put.role(tx, ids.workspace("pi"), { kind: "person", person: ids.person("ada") }, "editor");
			for (let i = 0; i < 50; i++) put.line(tx, ids.workspace(`w${i}`), ids.workspace("pi"));
		});
		for (let i = 0; i < 50; i++) await w.attach(ids.workspace(`w${i}`), ADA, told([]));
		const asks = count(thingsPlugin.id("world-asks"));
		await write((tx) => put.board(tx, ids.thing("sketch"), ids.workspace("w17")));
		assert.equal(count(thingsPlugin.id("world-asks")) - asks, 1);
	});

	it("a burst of held callers at leaves released leaves only the containers' memos", async (t) => {
		const { world: w, write, put } = await probe(t);
		await write((tx) => {
			put.line(tx, ids.workspace("pi"));
			for (let i = 0; i < 256; i++) put.line(tx, ids.workspace(`s${i}`), ids.workspace("pi"));
		});
		const held = [];
		for (let i = 0; i < 256; i++)
			held.push(await w.attach(ids.workspace(`s${i}`), { kind: "person", person: ids.person(`p${i}`) }, told([])));
		assert.equal(w.held().memos, 257);
		for (const attached of held) attached?.detach();
		assert.deepEqual(w.held(), { memos: 1, roles: 0, views: 0, watched: 0, paths: 0, placed: 0 });
	});

	it("a group put in where its caller is present tells their group view (a new line of the party's)", async (t) => {
		const { world: w, write, put, tables } = await probe(t);
		await write((tx) => {
			put.line(tx, ids.workspace("pi"));
			put.line(tx, ids.workspace("team"), ids.workspace("pi"));
			put.role(tx, ids.workspace("team"), { kind: "person", person: ids.person("ada") }, "editor");
			tx.put(tables.groups, {
				group: ids.group("kids"),
				name: "Kids",
				managedBy: { kind: "people" },
				managedByKey: managedByKey({ kind: "people" }),
			});
		});
		const heard: string[] = [];
		const attached = await w.attachGroup(ids.group("kids"), ADA, {
			advance: (call) => void (call.kind === "value" && heard.push(call.value as string)),
			end() {},
		});
		// Kids is put in nowhere: nothing is where Ada and Kids meet.
		assert.equal(attached?.value, "none");
		await write((tx) => put.role(tx, ids.workspace("team"), { kind: "group", group: ids.group("kids") }, "editor"));
		assert.deepEqual(heard, ["see"]);
	});

	it("a group view's detach releases its caller: the last hold gone, no role memo of theirs stays", async (t) => {
		// Astra, ERNDL-1787 round 1: `attachGroup` held its caller and its detach never released them.
		const { world: w, write, put, tables } = await probe(t);
		await write((tx) => {
			put.line(tx, ids.workspace("pi"));
			put.line(tx, ids.workspace("team"), ids.workspace("pi"));
			put.role(tx, ids.workspace("team"), { kind: "person", person: ids.person("ada") }, "editor");
			tx.put(tables.groups, {
				group: ids.group("kids"),
				name: "Kids",
				managedBy: { kind: "workspace", workspace: ids.workspace("pi") },
				managedByKey: managedByKey({ kind: "workspace", workspace: ids.workspace("pi") }),
			});
		});
		const before = w.held();
		const attached = await w.attachGroup(ids.group("kids"), ADA, { advance() {}, end() {} });
		assert.ok(w.held().roles > 0, "Ada's role at Pi read for the manager check, memoized while held");
		attached?.detach();
		assert.deepEqual(w.held(), before, "nothing of Ada's held after the detach");
	});

	it("a group view detached by another's advance in the same flush is not told", async (t) => {
		const { world: w, write, put, tables } = await probe(t);
		await write((tx) => {
			put.line(tx, ids.workspace("pi"));
			put.role(tx, ids.workspace("pi"), { kind: "person", person: ids.person("ada") }, "editor");
			tx.put(tables.groups, {
				group: ids.group("kids"),
				name: "Kids",
				managedBy: { kind: "people" },
				managedByKey: managedByKey({ kind: "people" }),
			});
		});
		let detachSecond = () => {};
		let second = 0;
		await w.attachGroup(ids.group("kids"), ADA, { advance: () => detachSecond(), end() {} });
		const attached = await w.attachGroup(ids.group("kids"), ADA, { advance: () => void second++, end() {} });
		detachSecond = attached!.detach;
		await write((tx) => put.role(tx, ids.workspace("pi"), { kind: "group", group: ids.group("kids") }, "editor"));
		assert.equal(second, 0);
	});

	it("once closed it ends its watchers failed and attaches nothing", async (t) => {
		const { world: w, write, put } = await probe(t);
		await write((tx) => put.line(tx, ids.workspace("pi")));
		const ended: string[] = [];
		await w.attach(ids.workspace("pi"), { kind: "agent", session: ids.session("s") }, told([], ended));
		w.close();
		assert.deepEqual(ended, ["failed"]);
		assert.equal(w.open, false);
		assert.equal(
			await w.attach(ids.workspace("pi"), { kind: "agent", session: ids.session("s") }, told([])),
			undefined,
		);
	});
});

/** A things host with its World caught at its first commit (counted work reads the World's own indexes). */
async function counted(t: TestContext) {
	const { w, engine } = await worldWithEngine(context);
	t.after(() => w.close(context));
	const store = await w.host.get(ThingsStore, {}, context);
	const pi = (await store.workspaces.children.page({ parent: NO_PARENT }, 1, context)).items[0]!.workspace;
	const by: Source = { kind: "plugin", plugin: ids.plugin("test.maker") };
	const plain = (parent: WorkspaceId, name: string) =>
		store.makeWorkspace({ kind: TestArea.name, workspace: parent, name, input: {}, by }, context);
	const board = (workspace: WorkspaceId, name: string) =>
		store.make({ kind: Board.name, workspace, name, input: {}, by }, context);
	return { w, store, engine, pi, by, plain, board };
}

const quiet: FollowObserver<unknown> = { advance() {}, end() {} };

describe("the World's counted work (Astra's round 1)", () => {
	it("a parent whose last child went, unwatched, forgets its memo", async (t) => {
		const { w, store, engine, pi, plain } = await counted(t);
		const owner = (await store.machineOwner({}, context)).person;
		const parent = await plain(pi, "parent");
		const child = await plain(parent, "child");
		await store.answerOf(
			{ workspace: parent, thing: parent, callerKey: callerKeyOf({ kind: "person", person: owner }) },
			context,
		);
		await store.removeWorkspace({ workspace: child }, context);
		await eventually(
			async () => engine.c.workspaces.index("children").get(parent).size,
			(size) => size === 0,
		);
		const computes = w.count(thingsPlugin.id("world-computes"));
		for (let i = 0; i < 3; i++)
			await store.answerOf(
				{ workspace: parent, thing: parent, callerKey: callerKeyOf({ kind: "person", person: owner }) },
				context,
			);
		assert.equal(w.count(thingsPlugin.id("world-computes")) - computes, 3);
	});

	it("a write deciding no access reads no workspace a group view looked at", async (t) => {
		const { store, engine, pi, plain, board } = await counted(t);
		const owner = (await store.machineOwner({}, context)).person;
		const looked = new Set<string>();
		const held = [];
		for (let i = 0; i < 20; i++) {
			const at = await plain(pi, "group-home");
			looked.add(at);
			const group = await store.makeWorkspaceGroup({ workspace: at, name: "group" }, context);
			held.push(await engine.attachGroup(group, { kind: "person", person: owner }, quiet));
		}
		const b = await board(pi, "board");
		const get = t.mock.method(engine.c.workspaces, "get");
		await store.setView({ thing: b, view: ids.view("board.detail") }, context);
		const reads = get.mock.calls.filter(({ arguments: [key] }) => looked.has(key.workspace)).length;
		for (const attached of held) attached?.detach();
		assert.equal(reads, 0);
	});

	it("rows on many things in one workspace walk no unrelated branch", async (t) => {
		const { store, engine, pi, by, plain, board } = await counted(t);
		const a = await plain(pi, "affected");
		await plain(a, "child");
		const held = [];
		const others = new Set<string>();
		for (let i = 0; i < 16; i++) {
			const p = await plain(pi, "other");
			others.add(engine.c.workspaces.get({ workspace: p })!.pathText);
			held.push(await engine.attach(p, { kind: "server" }, quiet));
		}
		const targets = [];
		for (let i = 0; i < 20; i++) targets.push(await board(a, `b${i}`));
		const viewer = {
			kind: "group",
			group: await store.makeGroup({ name: "V", managedBy: { kind: "people" } }, context),
		} as const;
		const startsWith = String.prototype.startsWith;
		let unrelated = 0;
		String.prototype.startsWith = function (this: string, prefix: string, position?: number) {
			if (others.has(this.valueOf())) unrelated++;
			return startsWith.call(this, prefix, position);
		};
		try {
			for (const thing of targets)
				await store.setRole({ workspace: a, thing, party: viewer, role: "viewer", source: by, by }, context);
		} finally {
			String.prototype.startsWith = startsWith;
		}
		for (const attached of held) attached?.detach();
		assert.equal(unrelated, 0);
	});

	it("a change at a meeting looks there again without finding where the parties meet anew", async (t) => {
		const { store, engine, pi, by, plain } = await counted(t);
		const home = await plain(pi, "home");
		const leaf = await plain(home, "leaf");
		const g = await store.makeGroup({ name: "G", managedBy: { kind: "people" } }, context);
		await store.setRole(
			{ workspace: home, party: { kind: "group", group: g }, role: "editor", source: by, by: by },
			context,
		);
		const held = [];
		for (let i = 0; i < 8; i++) {
			const p = await store.createPerson({ name: `P${i}`, madeBy: by }, context);
			await store.setRole(
				{ workspace: leaf, party: { kind: "person", person: p }, role: "editor", source: by, by: by },
				context,
			);
			held.push(await engine.attachGroup(g, { kind: "person", person: p }, quiet));
		}
		const meetings = t.mock.method(engine.rules, "meetings");
		await store.setDefaults({ workspace: leaf, showsThings: false }, context);
		for (const attached of held) attached?.detach();
		assert.equal(meetings.mock.callCount(), 0);
	});

	it("a rename reads no other thing's row of a held workspace", async (t) => {
		const { store, engine, pi, board } = await counted(t);
		const targets = [];
		for (let i = 0; i < 32; i++) targets.push(await board(pi, `B${i}`));
		const held = await engine.attach(pi, { kind: "server" }, quiet);
		const get = t.mock.method(engine.c.things, "get");
		await store.rename({ thing: targets[0]!, name: "updated" }, context);
		held?.detach();
		const others = new Set(targets.slice(1));
		assert.equal(get.mock.calls.filter(({ arguments: [key] }) => others.has(ids.thing(key.thing))).length, 0);
	});

	it("a write's views are told before the write answers", async (t) => {
		const { store, engine, pi, board } = await counted(t);
		const b = await board(pi, "old");
		const told: string[] = [];
		const held = await engine.attach(
			pi,
			{ kind: "server" },
			{ advance: (call) => void (call.kind === "value" && told.push((call.value as Answers)[b]!.name)), end() {} },
		);
		await store.rename({ thing: b, name: "new" }, context);
		assert.deepEqual(told, ["new"]);
		held?.detach();
	});
});

describe("a hidden row's answer against the reference", () => {
	for (const seed of [31, 32, 33, 35]) {
		it(`equals the reference's answer with the thing shown there, after random commits, seed ${seed}`, async (t) => {
			const { w, engine } = await worldWithEngine(context);
			t.after(() => w.close(context));
			const r = new Run(w, seed);
			await r.setUp();
			for (let i = 0; i < 150; i++) await r.write();
			const all = readEverything(w.path);
			const reads = engine.listReads();
			let compared = 0;
			for (const workspace of r.workspaces) {
				for (const thing of r.things) {
					// The thing shown there by its switch (one put in, or the one there turned on).
					const switches = all.switches.filter((row) => !(row.workspace === workspace && row.thing === thing));
					const asShown = { ...all, switches: [...switches, { workspace, thing, shown: true }] };
					for (const person of r.persons) {
						const here = hereOf(reads, workspace, { kind: "person", person });
						if (here === undefined) continue;
						// As a Hide holder there sees it (the rows' rule), whatever their own ticks.
						const holder = { ...here, own: { ...here.own, ticks: [...here.own.ticks, "hide"] } };
						const at = thingAt(reads, holder, thing, EVERY_THING);
						if (at === undefined || !at.hidden) continue;
						const expected = answersFrom(asShown, KINDS, MAKE_KINDS, workspace, { kind: "person", person })[
							thing
						];
						assert.deepEqual(at.answer?.ticks ?? [], expected?.ticks ?? [], `${workspace} ${thing} ${person}`);
						compared++;
					}
				}
			}
			assert.ok(compared > 0, "no hidden row compared");
			t.diagnostic(`seed ${seed}: ${compared} hidden rows compared`);
		});
	}
});

describe("the World's counted work (round 3)", () => {
	it("a container brought back elsewhere with two watched leaves files each once; a change above reaches both", async (t) => {
		const { world: w, write, put, tables } = await probe(t);
		await write((tx) => {
			put.line(tx, ids.workspace("pi"));
			put.line(tx, ids.workspace("other"), ids.workspace("pi"));
			put.line(tx, ids.workspace("team"), ids.workspace("pi"));
			for (const id of ["s", "t"]) put.line(tx, ids.workspace(id), ids.workspace("team"));
		});
		const seen: Record<string, Answers[]> = { s: [], t: [] };
		for (const leaf of ["s", "t"] as const) await w.attach(ids.workspace(leaf), ADA, told(seen[leaf]!));
		const get = w.c.workspaces.get.bind(w.c.workspaces);
		let leafReads = 0;
		// A bound, not a timer: a refiling that loops throws here, and the feed reports it.
		const spy = t.mock.method(w.c.workspaces, "get", (key: { readonly workspace: WorkspaceId }) => {
			if ((key.workspace === "s" || key.workspace === "t") && ++leafReads > 64) throw new Error("refiled again");
			return get(key);
		});
		// What asking both leaves reads of their lines, every line changed: the restore's reads past it are its refiling.
		await write((tx) => {
			for (const id of ["team", "s", "t"])
				tx.update(
					tables.workspaces,
					{ workspace: ids.workspace(id) },
					{ name: `${id}!`, sort: foldName(`${id}!`) },
				);
		});
		const asking = leafReads;
		await write((tx) => {
			for (const id of ["s", "t", "team"]) tx.delete(tables.workspaces, { workspace: ids.workspace(id) });
		});
		leafReads = 0;
		await write((tx) => {
			put.line(tx, ids.workspace("team"), ids.workspace("other"));
			for (const id of ["s", "t"]) put.line(tx, ids.workspace(id), ids.workspace("team"));
		});
		spy.mock.restore();
		t.diagnostic(`${asking} leaf line reads asking both, ${leafReads} restoring`);
		// Past asking: each leaf filed once, and each leaf's role walked again (a line made drops every memoized role,
		// a rename none).
		assert.equal(leafReads, asking + 2 + 2);
		// Below "other" now: only a filing from the final paths reaches them from there.
		await write((tx) => {
			put.role(tx, ids.workspace("other"), ADA, "editor");
			put.board(tx, ids.thing("b"), ids.workspace("other"));
		});
		for (const leaf of ["s", "t"]) assert.ok(seen[leaf]!.at(-1)?.b !== undefined, leaf);
	});

	it("a watched line removed is filed under no ancestor: a change at its old parent reads nothing of it", async (t) => {
		const { world: w, write, put, tables } = await probe(t);
		await write((tx) => {
			put.line(tx, ids.workspace("pi"));
			put.line(tx, ids.workspace("parent"), ids.workspace("pi"));
			for (let i = 0; i < 16; i++) put.line(tx, ids.workspace(`gone-${i}`), ids.workspace("parent"));
		});
		const seen: Answers[] = [];
		for (let i = 0; i < 16; i++) await w.attach(ids.workspace(`gone-${i}`), ADA, told(seen));
		await write((tx) => {
			for (let i = 0; i < 16; i++) tx.delete(tables.workspaces, { workspace: ids.workspace(`gone-${i}`) });
		});
		seen.length = 0;
		const get = t.mock.method(w.c.workspaces, "get");
		await write((tx) => {
			put.role(tx, ids.workspace("parent"), ADA, "editor");
			put.board(tx, ids.thing("b"), ids.workspace("parent"));
		});
		const gone = get.mock.calls.filter(({ arguments: [key] }) => key.workspace.startsWith("gone-")).length;
		get.mock.restore();
		assert.deepEqual([gone, seen.length], [0, 0]);
		// Its watch is kept: the line back, its view is told.
		await write((tx) => put.line(tx, ids.workspace("gone-0"), ids.workspace("parent")));
		assert.ok(seen.at(-1)?.b !== undefined);
	});

	it("a batch of renames on disjoint branches reads each renamed thing once", async (t) => {
		const { world: w, write, put, tables } = await probe(t);
		const n = 16;
		await write((tx) => {
			put.line(tx, ids.workspace("pi"));
			put.role(tx, ids.workspace("pi"), ADA, "editor");
			for (let i = 0; i < n; i++) {
				put.line(tx, ids.workspace(`w${i}`), ids.workspace("pi"));
				put.board(tx, ids.thing(`b${i}`), ids.workspace(`w${i}`));
			}
		});
		const seen: Answers[][] = [];
		for (let i = 0; i < n; i++) {
			const into: Answers[] = [];
			seen.push(into);
			await w.attach(ids.workspace(`w${i}`), ADA, told(into));
		}
		const read = t.mock.method(w.c.things, "get");
		await write((tx) => {
			for (let i = 0; i < n; i++) tx.update(tables.things, { thing: ids.thing(`b${i}`) }, { name: `new${i}` });
		});
		assert.equal(read.mock.callCount(), n);
		for (const [i, into] of seen.entries()) assert.equal(into.at(-1)?.[`b${i}`]?.name, `new${i}`);
	});

	it("a read between two publications of one write memoizes nothing the second leaves stale", async (t) => {
		const { world: w, self, put, tables } = await probe(t);
		await self.tx(async (tx) => {
			put.line(tx, ids.workspace("pi"));
			put.line(tx, ids.workspace("team"), ids.workspace("pi"));
			put.board(tx, ids.thing("b"), ids.workspace("team"));
		}, context);
		const seen: Answers[] = [];
		await w.attach(ids.workspace("team"), ADA, told(seen));
		// A read between two commits: its memo must not outlive the second.
		await self.tx(async (tx) => put.role(tx, ids.workspace("team"), ADA, "editor"), context);
		assert.ok(w.answerNow(ids.workspace("team"), ids.thing("b"), ADA) !== undefined);
		await self.tx(
			async (tx) => tx.delete(tables.roles, { at: ids.workspace("team"), partyKey: partyKey(ADA) }),
			context,
		);
		assert.equal(w.answerNow(ids.workspace("team"), ids.thing("b"), ADA), undefined);
		assert.deepEqual(seen.at(-1) ?? {}, {});
	});

	it("a group view reads its caller's groups once per ask", async (t) => {
		const { store, engine, pi, by } = await counted(t);
		const person = await store.createPerson({ name: "guest", madeBy: by }, context);
		const group = await store.makeGroup({ name: "g", managedBy: { kind: "people" } }, context);
		await store.setRole(
			{ workspace: pi, party: { kind: "group", group }, role: "editor", source: by, by: by },
			context,
		);
		await store.addToGroup({ group, person, source: by }, context);
		const get = t.mock.method(engine.c.groupMembers.index("byPerson"), "get");
		const attached = await engine.attachGroup(group, { kind: "person", person }, quiet);
		const reads = get.mock.calls.filter(({ arguments: [key] }) => key === person).length;
		attached?.detach();
		assert.equal(reads, 1);
	});
});

describe("the World's own views and names", () => {
	// Astra must 2, round 1: a built view and a registered Selection share one map of views by name.
	it("keeps Workspace.children apart from a plugin's Selection named `children`", async () => {
		const other = plugin("things");
		const selection = other.selection("children", { kinds: "all", depth: "here", sort: [] });
		const { w, engine } = await worldWithEngine(context, [
			{ name: other.name, facet: defineFacet((host) => serveSelections(host, [selection])) },
		]);
		try {
			const source = { workspace: PI_WORKSPACE, viewer: { kind: "server" } as const };
			const observer = { advance() {}, end() {}, fail() {} };
			const children = await engine.attachChildren(source, observer);
			const picked = await engine.attachView({ ...source, selection: selection.name }, observer);
			assert.notEqual(children!.view, picked!.view, "Workspace.children and the Selection are two views");
		} finally {
			await w.close(context);
		}
	});

	// Astra should 4, round 1: a counter's name is made once per module, never per measured read.
	it("counts a picker's reads under a name made once", async (t) => {
		const { w, engine } = await worldWithEngine(context);
		try {
			const id = t.mock.method(thingsPlugin, "id");
			const { pickerRead } = engine.listReads();
			for (let i = 0; i < 32; i++) pickerRead();
			assert.equal(id.mock.callCount(), 0);
		} finally {
			await w.close(context);
		}
	});
});

/** Who makes the lock cases' workspaces and people. */
const LOCK_BY: Source = { kind: "plugin", plugin: ids.plugin("test.maker") };

describe("a lock, as the World follows it", () => {
	/** A test host with the lamp's plugin `lamp` (its kind, or none yet) and a real config reader. */
	async function locking(t: TestContext, lamp: typeof LAMP) {
		resetLamp();
		const admin = await realpath(await mkdtemp(join(tmpdir(), "pi-roam-admin-")));
		const w = await world(context, [lamp], { admin: { folder: admin } });
		t.after(async () => {
			await w.close(context);
			await rm(admin, { recursive: true, force: true });
		});
		const store = await w.host.get(ThingsStore, {}, context);
		const snapshot = await w.host.registry(PolicySnapshots, context);
		const pi = (await store.workspaces.children.page({ parent: NO_PARENT }, 1, context)).items[0]!.workspace;
		let written = 0;
		/** Writes the Pi's own `pi.json` with `kinds` (a new content each time) and waits for its install. */
		const file = async (kinds: object) => {
			const before = snapshot.value?.compiled.generation ?? 0;
			await writeFile(join(w.configDir, "pi.json"), JSON.stringify({ kinds, n: ++written }), { mode: 0o600 });
			await until(
				snapshot as Parameters<typeof until>[0],
				(now) => ((now as PolicyNow | undefined)?.compiled.generation ?? 0) > before,
				within("the file installed", context),
			);
		};
		/** Waits until the installed snapshot passes `done`. */
		const policyUntil = (done: (now: PolicyNow) => boolean, what: string) =>
			until(
				snapshot as Parameters<typeof until>[0],
				(now) => now !== undefined && done(now as PolicyNow),
				within(what, context),
			);
		/** A person made an Editor at Pi. */
		const editorAtPi = async (name: string): Promise<PersonId> => {
			const person = await store.createPerson({ name, madeBy: LOCK_BY }, context);
			await store.setRole(
				{ workspace: pi, party: { kind: "person", person }, role: "editor", source: LOCK_BY, by: LOCK_BY },
				context,
			);
			return person;
		};
		return { w, store, snapshot, pi, file, policyUntil, editorAtPi };
	}

	/** The lamp locked on in the Pi's own `pi.json`. */
	const LOCKED_ON = { [Lamp.name]: { value: { on: true }, lock: true } };

	it("a seed bound after the views at a quiet project were asked: they show it once the lock is in force", async (t) => {
		const { w, store, snapshot, pi, file, policyUntil, editorAtPi } = await locking(t, LAMP_OFF);
		const quiet = await store.makeWorkspace(
			{ kind: TestArea.name, workspace: pi, name: "quiet", input: {}, by: LOCK_BY },
			context,
		);
		await store.setDefaults({ workspace: quiet, showsThings: false }, context);
		const below = await store.makeWorkspace(
			{ kind: TestArea.name, workspace: quiet, name: "below", input: {}, by: LOCK_BY },
			context,
		);
		const ann = await editorAtPi("Ann");
		const atQuiet = await watch(w, quiet, { kind: "person", person: ann });
		const atBelow = await watch(w, below, { kind: "person", person: ann });
		await file(LOCKED_ON);
		const making = Promise.withResolvers<void>();
		const started = Promise.withResolvers<void>();
		LAMP_HOLDS.making = making.promise;
		LAMP_HOLDS.started = { making: started.resolve };
		// Ann's list at the quiet project, held across the registration, the seed's making and the lock's settle.
		await w.host.root(
			async (ctx) => {
				const list = await ctx.get(ThingsList, { workspace: quiet, kind: NO_KIND, from: "" });
				(await list.list.watch(ctx)).start(async () => {});
				await w.reload(LAMP_PATH, context, lampFacet);
				await started.promise;
				assert.equal(snapshot.value!.gates.get(Lamp.name)?.seed, "", "gated with no seed to bind yet");
				making.resolve();
				await policyUntil((now) => now.locked.has(Lamp.name), "in force");
				const seed = snapshot.value!.locked.get(Lamp.name)!.seed;
				await until(
					list.list,
					(rows) => rows?.rows.some((row) => row.thing === seed) === true,
					within("the quiet project's list shows the seed", ctx),
				);
				await settle();
				assert.deepEqual(atQuiet.last[seed]?.ticks, ["use"], "the quiet project gives the seed, Edit withheld");
				assert.deepEqual(atBelow.last[seed]?.ticks, ["use"], "and the workspace below it");
			},
			context,
			{ principal: { kind: "person", person: ann, name: "Ann" } },
		);
		atQuiet.stop();
		atBelow.stop();
	});

	it("a locked kind's plugin reloaded while its seed is watched: gated again from the registration, then in force", async (t) => {
		const { w, file, policyUntil, editorAtPi, pi } = await locking(t, LAMP);
		const one = await w.host.get(OneThing, { kind: Lamp.name }, context);
		const seed = (await until(one.thing, (id) => id !== "", within("the seeded lamp", context))) as ThingId;
		one.release();
		await file(LOCKED_ON);
		await policyUntil((now) => now.locked.has(Lamp.name), "in force");
		const ann = await watch(w, pi, { kind: "person", person: await editorAtPi("Ann") });
		assert.deepEqual(ann.last[seed]?.ticks, ["use"]);
		const converting = Promise.withResolvers<void>();
		const started = Promise.withResolvers<void>();
		LAMP_HOLDS.converting = converting.promise;
		LAMP_HOLDS.started = { converting: started.resolve };
		// Renewed, as after an edit: a new registration.
		await w.reload(LAMP_PATH, context);
		await started.promise;
		await settle();
		const answer = () => ann.last[seed];
		assert.equal(answer(), undefined, "the new registration gated: no answer");
		converting.resolve();
		await policyUntil((now) => now.locked.has(Lamp.name), "in force again");
		await settle();
		assert.deepEqual(answer()?.ticks, ["use"], "in force again, Edit withheld");
		assert.deepEqual(w.errors, [], "no watcher told what it had");
		ann.stop();
	});

	it("a lock entering the set asks the views once; applying → locked judges only the seed; a bind of values or an unchanged lock asks nothing", async (t) => {
		const { w, store, snapshot, pi, file, policyUntil, editorAtPi } = await locking(t, LAMP);
		const one = await w.host.get(OneThing, { kind: Lamp.name }, context);
		const seed = (await until(one.thing, (id) => id !== "", within("the seeded lamp", context))) as ThingId;
		one.release();
		const area = await store.makeWorkspace(
			{ kind: TestArea.name, workspace: pi, name: "area", input: {}, by: LOCK_BY },
			context,
		);
		const watchers = [];
		for (const name of ["Ann", "Bea", "Cy"]) {
			const caller: Caller = { kind: "person", person: await editorAtPi(name) };
			watchers.push(await watch(w, pi, caller), await watch(w, area, caller));
		}
		const changes = t.mock.method(TheWorld.prototype, "policyChanged");
		const counted = () => ({
			asks: w.count(thingsPlugin.id("world-asks")),
			computes: w.count(thingsPlugin.id("world-computes")),
			makes: w.count(thingsPlugin.id("world-makes")),
			rejudged: w.count(thingsPlugin.id("world-rejudged")),
		});
		const said = (i: number) => {
			const change = changes.mock.calls[i]!.arguments[1];
			return {
				kinds: [...change.kinds],
				things: [...change.things],
				access: [...change.access],
				catalog: change.catalog,
			};
		};
		const converting = Promise.withResolvers<void>();
		const started = Promise.withResolvers<void>();
		LAMP_HOLDS.converting = converting.promise;
		LAMP_HOLDS.started = { converting: started.resolve };
		const before = counted();
		await file(LOCKED_ON);
		await started.promise;
		assert.equal(changes.mock.callCount(), 1, "one install");
		assert.deepEqual(
			said(0),
			{ kinds: [Lamp.name], things: [], access: [Lamp.name], catalog: true },
			"entering the set",
		);
		const gated = counted();
		assert.ok(gated.asks - before.asks >= watchers.length, "every view asked: the seed comes down everywhere");
		converting.resolve();
		await policyUntil((now) => now.locked.has(Lamp.name), "in force");
		await settle();
		const inForce = counted();
		assert.deepEqual(
			changes.mock.calls.slice(1).map((_call, i) => said(i + 1)),
			[
				{ kinds: [], things: [], access: [], catalog: false },
				{ kinds: [], things: [seed], access: [], catalog: false },
			],
			"the bind of values asks nothing, the settle only the seed",
		);
		assert.deepEqual(
			[inForce.asks - gated.asks, inForce.computes - gated.computes, inForce.makes - gated.makes],
			[0, 0, 0],
			"no view asked whole, no access computed, no offer made again",
		);
		assert.ok(inForce.rejudged > gated.rejudged, "the views the seed reaches re-answered for it");
		for (const watcher of watchers) assert.deepEqual(watcher.last[seed]?.ticks, ["use"], "Edit withheld");
		await file({ ...LOCKED_ON, "acme.other": { value: { x: 1 } } });
		await settle();
		const unchanged = counted();
		assert.deepEqual(
			said(changes.mock.callCount() - 1),
			{ kinds: [], things: [], access: [], catalog: false },
			"an unchanged lock",
		);
		assert.deepEqual(unchanged, inForce, "nothing asked, computed or judged again");
		assert.ok(snapshot.value!.locked.has(Lamp.name), "still in force");
		for (const watcher of watchers) watcher.stop();
	});
});
