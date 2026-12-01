// The World's access against the reference model (testing.md: the differential test, main's randomized proof ported
// from the access index): random trees (plain workspaces and leaves), things (some of a `nearest` kind), persons (the
// machine's owner among them), groups (some outside), agents and sources, written through `ThingsStore`; watchers
// holding `Gives`; then random writes, renames among them. After every write the dumb reference (`reference.ts`,
// reading the store's file) must say what every watcher was last told and what a sample of fresh questions answer; a
// watcher told what it already had fails the run; after the run the store's next object (a reload) answers the same.
// The World's own mechanics follow, counted: what a change asks (a rename only the views showing the thing, a write
// deciding no access nothing), what is memoized (containers and watched workspaces, never a leaf nobody watches),
// group views asked only by the commits that touch them, answers that never change once handed out, the end of an
// attempt.

import assert from "node:assert/strict";
import { describe, it, type TestContext } from "node:test";
import { openNodeSqliteDatabase } from "@earendil-works/chord/sqlite/node";
import {
	BACKGROUND_CONTEXT as context,
	createHost,
	defineFacet,
	type FollowObserver,
	isChordError,
	local,
	method,
	openStore,
	type P4Principal,
	type Reference,
	Server,
	type StoreSelf,
	sqliteBackend,
	type Tx,
	ticksOf,
	until,
} from "@earendil-works/p4/v1";
import { InMemoryTelemetryContext } from "@earendil-works/pi-telemetry";
import { eventually, within } from "../../../test/until.ts";
import { openCaches } from "../caches.ts";
import { Gives, ThingsStore } from "../contract.server.ts";
import { type CleanupSource, type Party, partyKey, type Source, THINGS_PLUGIN, WORKSPACE_KIND } from "../contract.ts";
import { Group } from "../group.ts";
import { lookupOf } from "../lookup.ts";
import { catalogOf } from "../makes.ts";
import { openPeopleTables } from "../people.ts";
import {
	Links,
	Marks,
	SummaryForms,
	Switches,
	type Tables,
	Things,
	TickRows,
	WorkspaceMembers,
	Workspaces,
} from "../tables.ts";
import { Plain, WORKSPACE_ITEM, Workspace, WorkspaceContractKind } from "../workspace.ts";
import type { Answers } from "../world.ts";
import { World as TheWorld } from "../world.ts";
import { BOARD_PLUGIN, Board, Defaults, Login, Seeded, TestArea, TestLeaf, TestSession, Tools } from "./kinds.ts";
import { answersFrom, type Caller, type KindTicks, kindTicksOf, type MakeKinds, readEverything } from "./reference.ts";
import { type World, world } from "./world.ts";

/** The workspace ticks a row may name, as `Workspace` declares them (its internal `make` never), and Make ticks. */
const WORKSPACE_TICKS = [
	...ticksOf(Workspace)
		.map(({ name }) => name)
		.filter((name) => name !== "make"),
	"@make:*",
	"@make:test.board",
	"@make:test.login",
	"@make:things.plain",
	"@make:test.leaf",
	"@make:test.area",
];

const TICKS = ["read", "write", "draw", "moderate", "read", "write", "draw", "moderate", "bash", "look"];
const KINDS: KindTicks = kindTicksOf([Board, WorkspaceContractKind, Defaults, Login]);

/** The kinds as `makes` reads them, written out (no code of the plugin): the world's registered ones. */
const MAKE_KINDS: MakeKinds = [
	{ name: Board.name, makers: "anyone", agents: true },
	{ name: Defaults.name, makers: "anyone", agents: true },
	{ name: Login.name, makers: "people", agents: true },
	{ name: Tools.name, makers: "plugin", agents: true },
	{ name: Seeded.name, makers: "anyone", agents: true },
	{ name: "things.pi", makers: "plugin", agents: true, workspace: { leaf: false } },
	{ name: "things.plain", makers: "people", agents: true, workspace: { leaf: false } },
	{ name: TestLeaf.name, makers: "anyone", agents: true, workspace: { leaf: true } },
	{
		name: TestArea.name,
		makers: "anyone",
		agents: true,
		workspace: { leaf: false, madeIn: ["things.plain"], app: "test.app" },
	},
	{ name: TestSession.name, makers: "anyone", agents: true, workspace: { leaf: true } },
];
const MAX_DEPTH = 6;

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

/** The answers in a stable order, for comparing. */
const sorted = (answers: Readonly<Record<string, unknown>>) =>
	Object.entries(answers).sort(([a], [b]) => (a < b ? -1 : 1));

/** A caller as `Gives` names it. */
function callerKey(caller: Caller): string {
	switch (caller.kind) {
		case "person":
			return `person:${caller.person}`;
		case "agent":
			return `worker:${caller.session}`;
		case "agents":
			return "agents";
	}
}

/** One watcher: what it holds, what it was told last and how often. */
type Watcher = { workspace: string; caller: Caller; last: Answers; calls: number; stop: () => void };

/** One random world and its run. */
class Run {
	readonly random: () => number;
	readonly workspaces: string[] = [];
	readonly parents = new Map<string, string>();
	readonly depth = new Map<string, number>();
	readonly things: string[] = [];
	readonly persons: string[] = [];
	readonly groups: string[] = [];
	readonly links: { workspace: string; thing: string }[] = [];
	readonly sources: Source[];
	readonly w: World;
	store!: Reference<typeof ThingsStore>;
	renames = 0;

	constructor(w: World, seed: number) {
		this.w = w;
		this.random = seeded(seed);
		this.sources = [
			{ kind: "plugin", plugin: BOARD_PLUGIN },
			{ kind: "thing", thing: "share-one" },
			{ kind: "thing", thing: "share-two" },
			{ kind: "manual" },
		];
	}

	below = (n: number) => Math.floor(this.random() * n);
	pick = <T>(list: readonly T[]): T => list[this.below(list.length)] as T;
	chance = (p: number) => this.random() < p;
	/** A workspace, more often one made early (near the root). */
	nearTheRoot = () => this.pick(this.workspaces.slice(0, 1 + this.below(1 + this.below(this.workspaces.length))));
	someTicks = () => [...new Set(TICKS.filter(() => this.chance(0.2)))];

	someMember(): Party {
		const roll = this.random();
		if (roll < 0.4) return { kind: "person", person: this.pick(this.persons) };
		if (roll < 0.75) return { kind: "group", group: this.pick(this.groups) };
		return { kind: "agent", session: this.pick(this.workspaces) };
	}

	someParty(): Party {
		const roll = this.random();
		if (roll < 0.3) return { kind: "everyone" };
		if (roll < 0.5) return { kind: "agents" };
		return this.someMember();
	}

	someCaller(): Caller {
		const roll = this.random();
		if (roll < 0.6) return { kind: "person", person: this.pick(this.persons) };
		if (roll < 0.65) return { kind: "person", person: "nobody-made-this-person" };
		// The Agents party: what every session's agents get (`Gives` for the key `agents`).
		if (roll < 0.72) return { kind: "agents" };
		return { kind: "agent", session: this.pick(this.workspaces) };
	}

	/** A place where a thing is linked (if any is), so grants land where they count. */
	someLink() {
		return this.links.length > 0 && this.chance(0.85)
			? this.pick(this.links)
			: { workspace: this.pick(this.workspaces), thing: this.pick(this.things) };
	}

	/** A workspace at or below `workspace`, often. */
	atOrBelow(workspace: string): string {
		const under = this.workspaces.filter((w) => this.isAtOrBelow(w, workspace));
		return this.chance(0.8) ? this.pick(under) : this.pick(this.workspaces);
	}

	isAtOrBelow(w: string, above: string): boolean {
		for (let at: string | undefined = w; at !== undefined; at = this.parents.get(at)) if (at === above) return true;
		return false;
	}

	async setUp(): Promise<void> {
		this.store = await this.w.host.get(ThingsStore, {}, context);
		const [pi] = (await this.store.workspaces.children.page({ parent: "" }, 1, context)).items;
		this.workspaces.push(pi!.workspace);
		this.depth.set(pi!.workspace, 0);
		const plugin: Source = { kind: "plugin", plugin: "test" };
		for (let i = 0; i < 7; i++)
			this.persons.push(await this.store.createPerson({ name: `p${i}`, madeBy: plugin }, context));
		// The machine's owner, the one person with the owner flag.
		this.persons.push((await this.store.machineOwner({}, context)).person);
		for (let i = 0; i < 5; i++) {
			const managedBy = i === 3 ? ({ kind: "thing", thing: "share-one" } as const) : ({ kind: "people" } as const);
			this.groups.push(await this.store.makeGroup({ name: `g${i}`, managedBy, outside: i % 2 === 1 }, context));
		}
		// Pi's own Guests group (an outside group Pi manages, put in there): its members count as it only, its ticks
		// live (the board's guests defaults where the Everyone row gives them).
		const guests = await this.store.makeGroup(
			{ name: "Guests", managedBy: { kind: "workspace", workspace: pi!.workspace }, outside: true },
			context,
		);
		await this.store.putParty(
			{ workspace: pi!.workspace, party: { kind: "group", group: guests }, source: plugin },
			context,
		);
		this.groups.push(guests);
		for (let i = 0; i < 10; i++) {
			this.things.push(await this.make(Board.name, `t${i}`, pi!.workspace, plugin));
			this.links.push({ workspace: pi!.workspace, thing: this.things[i]! });
		}
		// One of a kind that stacks `nearest` (decision 75; one per workspace: a second here is refused): the random
		// writes make and link more of it nearer, which replace it below.
		const thing = await this.make(Defaults.name, "d0", pi!.workspace, plugin);
		this.things.push(thing);
		this.links.push({ workspace: pi!.workspace, thing });
		await this.vetoCase(pi!.workspace);
	}

	/** The Agents veto's case, for every seed: where it is, the session whose agent sees it, the board. */
	veto!: { readonly session: string; readonly board: string };

	/**
	 * The Agents veto, written for every seed (the random writes seldom line it up): board t0 at Pi gives session S's
	 * agent Draw by name and the Agents Read; a ✕ Draw on the Agents row in V, S's parent, takes Draw from every agent
	 * route below it, the named one too. Its source is no source the random writes name: they never undo it.
	 */
	async vetoCase(pi: string): Promise<void> {
		const by: Source = { kind: "thing", thing: "veto-case" };
		const plugin: Source = { kind: "plugin", plugin: "test" };
		const v = await this.store.makeWorkspace(
			{ kind: "things.plain", workspace: pi, name: "V", input: {}, by: plugin },
			context,
		);
		const session = await this.store.makeWorkspace(
			{ kind: TestLeaf.name, workspace: v, name: "S", input: {}, by: plugin },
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
		await this.store.putParty({ workspace: session, party: { kind: "agent", session }, source: plugin }, context);
		const board = this.things[0]!;
		await this.store.setTicks(
			{
				source: by,
				ticks: [
					{ workspace: pi, thing: board, party: { kind: "agent", session }, tick: "draw", gives: true },
					{ workspace: pi, thing: board, party: { kind: "agents" }, tick: "read", gives: true },
					{ workspace: v, thing: board, party: { kind: "agents" }, tick: "draw", gives: false },
				],
			},
			context,
		);
		this.veto = { session, board };
		// A nearest-stacking thing no random write names (in no list of the run's): its stacking is compared all along.
		await this.make(Defaults.name, "d-fixed", v, by);
	}

	make(kind: string, name: string, workspace: string, by: Source): Promise<string> {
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
			const by: Source = { kind: "plugin", plugin: "test" };
			// Some are leaves (sessions): a workspace under one is refused; some have an app (made in a plain one only).
			const kind = this.chance(0.25) ? TestLeaf.name : this.chance(0.15) ? TestArea.name : "things.plain";
			const id = await s.makeWorkspace({ kind, workspace: parent, name: "w", input: {}, by }, context);
			this.workspaces.push(id);
			this.parents.set(id, parent);
			this.depth.set(id, (this.depth.get(parent) ?? 0) + 1);
			if (this.chance(0.1)) await s.setDefaults({ workspace: id, showsThings: false }, context);
			if (this.chance(0.1)) await s.setDefaults({ workspace: id, showsPeople: false }, context);
			if (this.chance(0.7))
				await s.putParty({ workspace: id, party: { kind: "agent", session: id }, source: by }, context);
		} else if (roll < 12 && this.chance(0.3)) {
			// Archived or restored, by its own mark: what is below reads it from above.
			const thing = this.pick(this.workspaces.slice(1));
			const parent = this.parents.get(thing);
			if (thing !== undefined && parent !== undefined) {
				await s.setArchived({ parent, thing, archived: this.chance(0.6), by: this.pick(this.sources) }, context);
			}
		} else if (roll < 12) {
			const shown = this.chance(0.7);
			await s.setDefaults(
				{
					workspace: this.pick(this.workspaces),
					...(this.chance(0.5) ? { showsThings: shown } : { showsPeople: shown }),
				},
				context,
			);
		} else if (roll < 24) {
			const workspace = this.nearTheRoot();
			const index = this.below(this.things.length);
			const exists = (await s.things.one.page({ thing: this.things[index]! }, 1, context)).items.length > 0;
			if (exists) await s.link({ workspace, thing: this.things[index]! }, context);
			else
				this.things[index] = await this.make(this.chance(0.3) ? Defaults.name : Board.name, "t", workspace, {
					kind: "person",
					person: this.pick(this.persons),
				});
			const thing = this.things[index]!;
			this.links.push({ workspace, thing });
			const plugin: Source = { kind: "plugin", plugin: BOARD_PLUGIN };
			for (const party of [{ kind: "everyone" }, { kind: "agents" }] as const) {
				if (this.chance(0.8)) {
					const grants = this.someTicks().map((tick) => ({ workspace, thing, party, tick, gives: true }));
					await s.setTicks({ source: plugin, ticks: grants }, context);
				}
			}
		} else if (roll < 27) {
			await s.unlink(this.someLink(), context);
		} else if (roll < 30) {
			// A rename: a fact that decides no access, patched by key (decision 176).
			const thing = this.chance(0.3) ? this.pick(this.workspaces) : this.pick(this.things);
			await s.rename({ thing, name: `n${this.below(1000)}` }, context);
			this.renames++;
		} else if (roll < 40) {
			await s.putParty(
				{
					workspace: this.chance(0.7) ? this.nearTheRoot() : this.pick(this.workspaces),
					party: this.someMember(),
					source: this.pick(this.sources),
				},
				context,
			);
		} else if (roll < 44) {
			await s.removeParty({ workspace: this.pick(this.workspaces), party: this.someMember() }, context);
		} else if (roll < 54) {
			const item = this.chance(0.5)
				? ({ kind: "thing", thing: this.pick(this.things) } as const)
				: ({ kind: "party", party: this.someMember() } as const);
			await s.setSwitch(
				{ workspace: this.pick(this.workspaces), item, ...(this.chance(0.2) ? {} : { shown: this.chance(0.5) }) },
				context,
			);
		} else if (roll < 66 && this.chance(0.25)) {
			// A workspace's own grants (item 88): its workspace ticks, given or withheld, or removed.
			const workspace = this.pick(this.workspaces);
			const grants = Array.from({ length: this.chance(0.3) ? 2 : 1 }, () => ({
				workspace,
				thing: workspace,
				party: this.someParty(),
				tick: this.pick(WORKSPACE_TICKS),
				...(this.chance(0.85) ? { gives: this.chance(0.75) } : {}),
			}));
			await s.setTicks({ source: this.pick(this.sources), ticks: grants }, context);
		} else if (roll < 66) {
			const link = this.someLink();
			// Given, or the source's row removed.
			const grants = Array.from({ length: this.chance(0.2) ? 3 : 1 }, () => ({
				...link,
				party: this.someParty(),
				tick: this.pick(TICKS),
				...(this.chance(0.85) ? { gives: true } : {}),
			}));
			await s.setTicks({ source: this.pick(this.sources), ticks: grants }, context);
		} else if (roll < 76) {
			const link = this.someLink();
			// Withheld at or below the link, or the source's row removed.
			const [workspace, party] = [this.atOrBelow(link.workspace), this.someParty()];
			const grants = Array.from({ length: this.chance(0.3) ? 2 : 1 }, () => ({
				workspace,
				thing: link.thing,
				party,
				tick: this.pick(TICKS),
				...(this.chance(0.85) ? { gives: false } : {}),
			}));
			await s.setTicks({ source: this.pick(this.sources), ticks: grants }, context);
		} else if (roll < 86) {
			await s.addToGroup(
				{ group: this.pick(this.groups), person: this.pick(this.persons), source: this.pick(this.sources) },
				context,
			);
		} else if (roll < 91) {
			await s.removeFromGroup(
				{ group: this.pick(this.groups), person: this.pick(this.persons), source: this.pick(this.sources) },
				context,
			);
		} else if (roll < 92) {
			// An automated source: what was done by hand (`manual`) is no cleanup's.
			const automated = this.sources.filter((source): source is CleanupSource => source.kind !== "manual");
			await s.deleteEverythingFrom({ source: this.pick(automated) }, context);
		} else {
			await this.make(
				Board.name,
				"t",
				this.pick(this.workspaces),
				this.chance(0.5)
					? { kind: "person", person: this.pick(this.persons) }
					: { kind: "agent", session: this.pick(this.workspaces) },
			);
		}
	}
}

/** The store's answers for (`workspace`, `caller`) now: a `Gives` held for the question and released. */
async function asked(w: World, workspace: string, caller: Caller): Promise<Answers> {
	const gives = await w.host.get(Gives, { workspace, caller: callerKey(caller) }, context);
	try {
		return gives.answers.value;
	} finally {
		gives.release();
	}
}

/** A watcher of `Gives`: checks each call tells something new. */
async function watch(w: World, workspace: string, caller: Caller): Promise<Watcher> {
	const gives = await w.host.get(Gives, { workspace, caller: callerKey(caller) }, context);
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
	const w = await world(context);
	t.after(() => w.close(context));
	const r = new Run(w, seed);
	await r.setUp();
	// The veto's case, before any random write: the agent of S gets Read, not Draw, and the reference agrees.
	const agentOfS: Caller = { kind: "agent", session: r.veto.session };
	const vetoed = await watch(w, r.veto.session, agentOfS);
	assert.deepEqual(vetoed.last[r.veto.board]?.ticks, ["read"]);
	assert.deepEqual(
		answersFrom(readEverything(w.path), KINDS, MAKE_KINDS, r.veto.session, agentOfS)[r.veto.board]?.ticks,
		["read"],
	);
	for (let i = 0; i < 250; i++) await r.write();
	// Kept for the whole run: checked after every write as the others are.
	const watchers = new Set<Watcher>([vetoed]);
	const startWatcher = async () => watchers.add(await watch(w, r.pick(r.workspaces), r.someCaller()));
	for (let i = 0; i < 40; i++) await startWatcher();
	let sampled = 0;
	let nearest = 0;
	let withTicks = 0;
	let withOwn = 0;
	for (let step = 0; step < writes; step++) {
		await r.write();
		await settle();
		if (r.chance(0.1)) {
			const stopped = r.pick([...watchers].filter((watcher) => watcher !== vetoed));
			stopped.stop();
			watchers.delete(stopped);
			await startWatcher();
		}
		const all = readEverything(w.path);
		if (all.links.some((link) => link.of === Defaults.name)) nearest++;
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
			if (Object.entries(answers).some(([thing]) => thing !== workspace)) withTicks++;
			if ((answers[workspace]?.ticks.length ?? 0) > 0) withOwn++;
		}
	}
	// A fresh World (the store's next object, after a reload) answers the same, for every workspace and caller.
	await w.reload("@earendil-works/p4-things", context);
	const all = readEverything(w.path);
	for (const workspace of r.workspaces) {
		for (const caller of [
			...r.persons.map((person) => ({ kind: "person", person }) as const),
			{ kind: "agent", session: workspace } as const,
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
	assert.ok(withOwn / sampled > 0.05, `only ${withOwn} of ${sampled} questions gave a workspace's own ticks`);
	assert.ok(calls > 30, `watchers were told only ${calls} times`);
	assert.deepEqual(w.errors, []);
	t.diagnostic(
		`seed ${seed}: ${r.workspaces.length} workspaces, ${sampled} questions (${Math.round((100 * withTicks) / sampled)}% with things, ${Math.round((100 * withOwn) / sampled)}% with own ticks), ${r.renames} renames, ${calls} watcher calls`,
	);
}

describe("the World against the reference", () => {
	for (const seed of [1, 2, 3, 4, 5, 6, 7, 8]) {
		it(`random writes agree with the reference, seed ${seed}`, (t) => run(t, seed, 150));
	}
});

describe("what a change asks", () => {
	const BY: Source = { kind: "plugin", plugin: "test" };

	/** A world with Ada present in Team and Club (each a plain workspace under Pi), a board in each. */
	async function teamAndClub(w: World) {
		const store = await w.host.get(ThingsStore, {}, context);
		const pi = (await store.workspaces.children.page({ parent: "" }, 1, context)).items[0]!.workspace;
		const ada = await store.createPerson({ name: "Ada", madeBy: BY }, context);
		const plain = (name: string) =>
			store.makeWorkspace({ kind: "things.plain", workspace: pi, name, input: {}, by: BY }, context);
		const [team, club] = [await plain("Team"), await plain("Club")];
		for (const at of [team, club])
			await store.putParty({ workspace: at, party: { kind: "person", person: ada }, source: BY }, context);
		const board = (workspace: string, name: string) =>
			store.make({ kind: Board.name, name, workspace, input: {}, by: BY }, context);
		const [plan, log] = [await board(team, "Plan"), await board(club, "Log")];
		return { store, pi, ada, team, club, plan, log };
	}

	it("a rename patches only the views where the thing is available, asks none again, and keeps the other answers", async (t) => {
		const w = await world(context);
		t.after(() => w.close(context));
		const { store, pi, ada, team, club, plan, log } = await teamAndClub(w);
		await store.link({ workspace: club, thing: plan }, context);
		const views = await Promise.all(
			[pi, team, club].map((workspace) => watch(w, workspace, { kind: "person", person: ada })),
		);
		const [team0, club0] = [views[1]!.last, views[2]!.last];
		const [asks, renames] = [w.count("things.world.asks"), w.count("things.world.renames")];
		await store.rename({ thing: plan, name: "Plan B" }, context);
		await settle();
		// Two views patched by key, none computed again; Pi's view shows nothing of it (Ada is not present in Pi).
		assert.deepEqual([w.count("things.world.asks") - asks, w.count("things.world.renames") - renames], [0, 2]);
		assert.equal(views[1]!.last[plan]?.name, "Plan B");
		assert.equal(views[2]!.last[plan]?.name, "Plan B");
		assert.deepEqual(
			views.map(({ calls }) => calls),
			[0, 1, 1],
		);
		assert.equal(views[2]!.last[log], club0[log]);
		assert.notEqual(views[1]!.last[plan], team0[plan]);
		for (const view of views) view.stop();
	});

	it("a write that decides no access asks no view; a member put in asks the views at and below its workspace only", async (t) => {
		const w = await world(context);
		t.after(() => w.close(context));
		const { store, ada, team, club, plan } = await teamAndClub(w);
		const views = await Promise.all(
			[team, club].map((workspace) => watch(w, workspace, { kind: "person", person: ada })),
		);
		let asks = w.count("things.world.asks");
		await store.setView({ thing: plan, view: "board.big" }, context);
		await settle();
		assert.equal(w.count("things.world.asks") - asks, 0);
		asks = w.count("things.world.asks");
		const bo = await store.createPerson({ name: "Bo", madeBy: BY }, context);
		await store.putParty({ workspace: team, party: { kind: "person", person: bo }, source: BY }, context);
		await settle();
		assert.equal(w.count("things.world.asks") - asks, 1);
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
		const caller = `person:${ada}`;
		const computes = () => w.count("things.world.computes");
		// Team (a workspace below it) is memoized: asking twice computes nothing the second time.
		await store.answerOf({ workspace: team, thing: team, caller }, context);
		let before = computes();
		await store.answerOf({ workspace: team, thing: team, caller }, context);
		assert.equal(computes() - before, 0);
		// The leaf, watched by nobody, is computed for each question and kept nowhere.
		before = computes();
		for (let i = 0; i < 3; i++) await store.answerOf({ workspace: leaf, thing: leaf, caller }, context);
		assert.equal(computes() - before, 3);
		// Watched, it is memoized while the view lasts; released, computed again.
		const view = await watch(w, leaf, { kind: "person", person: ada });
		before = computes();
		await store.answerOf({ workspace: leaf, thing: leaf, caller }, context);
		assert.equal(computes() - before, 0);
		view.stop();
		await settle();
		before = computes();
		await store.answerOf({ workspace: leaf, thing: leaf, caller }, context);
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

	it("a group view is asked only by the commits that touch where it looked or whom it names", async (t) => {
		const w = await world(context);
		t.after(() => w.close(context));
		const { store, ada, team, club } = await teamAndClub(w);
		const kids = await store.makeGroup({ name: "Kids", managedBy: { kind: "people" }, outside: false }, context);
		await store.putParty({ workspace: team, party: { kind: "group", group: kids }, source: BY }, context);
		const principal = { kind: "person", id: ada, name: "Ada" } as const;
		await w.host.root(
			async (ctx) => {
				const group = await ctx.get(Group, { group: kids }, { readyTimeout: 500 });
				const asks = () => w.count("things.world.group_asks");
				let before = asks();
				await store.putParty({ workspace: club, party: { kind: "agent", session: club }, source: BY }, context);
				await settle();
				assert.equal(asks() - before, 0, "a commit elsewhere asks no group view");
				before = asks();
				await store.removeParty({ workspace: team, party: { kind: "group", group: kids } }, context);
				await settle();
				assert.ok(asks() - before >= 1);
				await until(group.state, (state) => state.kind !== "live", within("Ada no longer sees Kids", context));
			},
			context,
			{ principal },
		);
	});
});

/** The World alone on the things store's tables (a probe object of its own: no store, no kinds' plugins). */
const Probe = local("test.world-probe", { version: 1, params: {}, members: { ready: method() } });

/** What the probe opened: its `self`, its tables and its World (one probe host at a time). */
let probed: { readonly self: StoreSelf<P4Principal>; readonly t: Tables; readonly world: TheWorld } | undefined;

const PROBE_LOOKUP = lookupOf(
	new Map([
		[Board.name, { plugin: BOARD_PLUGIN, value: Board.info }],
		[WORKSPACE_KIND, WORKSPACE_ITEM],
	]),
	new Map(),
);
const PROBE_CATALOG = catalogOf(
	new Map([[Board.name, { plugin: BOARD_PLUGIN, value: Board.info }]]),
	new Map([[Plain.name, { plugin: THINGS_PLUGIN, value: Plain.info }]]),
	new Map(),
);

const probeFacet = defineFacet((host) => {
	host.serve(Probe, (_params, self) => {
		const t: Tables = {
			things: self.table(Things),
			workspaces: self.table(Workspaces),
			links: self.table(Links),
			workspaceMembers: self.table(WorkspaceMembers),
			switches: self.table(Switches),
			ticks: self.table(TickRows),
			marks: self.table(Marks),
			summaryForms: self.table(SummaryForms),
			...openPeopleTables(self),
		};
		const caches = openCaches(self, t);
		self.open(
			async (ctx) => {
				const opened = new TheWorld(
					caches,
					() => PROBE_LOOKUP,
					() => PROBE_CATALOG,
					ctx,
				);
				probed = { self, t, world: opened };
				return opened;
			},
			(opened) => opened.close(),
		);
		return { ready: async () => null };
	});
});

/** A probe host with its telemetry recorder; its World, a write helper and the rows the tests put. */
async function probe(t: TestContext) {
	const store = await openStore(sqliteBackend(await openNodeSqliteDatabase(":memory:")), context);
	const recorder = new InMemoryTelemetryContext();
	const host = createHost<P4Principal>({
		address: Server(),
		principal: { kind: "server" },
		store,
		telemetry: recorder,
		onError: (error) => console.error(error),
	});
	t.after(async () => {
		await host.close(context);
		await store.close(context);
	});
	const loaded = await host.load([{ name: "test-world-probe", facet: probeFacet }], context);
	assert.deepEqual(loaded.failed, []);
	await (await host.get(Probe, {}, context)).ready(context);
	const { self, t: tables, world: w } = probed!;
	const write = (fn: (tx: Tx) => void) => w.commit(() => self.tx(async (tx) => fn(tx), context));
	const by = { kind: "plugin", plugin: "test" } as const;
	const paths = new Map<string, readonly string[]>();
	const put = {
		line: (tx: Tx, workspace: string, parent = "") => {
			const path = [...(paths.get(parent) ?? []), workspace];
			paths.set(workspace, path);
			tx.put(tables.workspaces, {
				workspace,
				kind: Plain.name,
				name: workspace,
				view: "",
				madeBy: by,
				madeByKey: "plugin/test",
				madeAt: 0,
				parent,
				showsThings: true,
				showsPeople: true,
				path,
				archivedAt: 0,
				archivedBy: null,
				pathText: path.map((id) => `${id}/`).join(""),
				...NO_FACTS,
			});
		},
		member: (tx: Tx, workspace: string, party: Party) =>
			tx.put(tables.workspaceMembers, {
				workspace,
				partyKey: partyKey(party),
				party,
				source: by,
				sourceKey: "plugin/test",
			}),
		board: (tx: Tx, thing: string, workspace: string) => {
			tx.put(tables.things, {
				thing,
				kind: Board.name,
				name: thing,
				view: "",
				madeBy: by,
				madeByKey: "plugin/test",
				madeAt: 0,
				linkCount: 1,
				...NO_FACTS,
			});
			tx.put(tables.links, { workspace, thing, of: Board.name });
			tx.put(tables.ticks, {
				workspace,
				thing,
				kind: Board.name,
				partyKey: "everyone",
				party: { kind: "everyone" },
				tick: "read",
				gives: true,
				version: Board.contract.version,
				source: by,
				sourceKey: "plugin/test",
			});
		},
	};
	const count = (name: string) =>
		recorder
			.getMetrics()
			.filter((metric) => metric.name === name)
			.reduce((sum, metric) => sum + metric.value, 0);
	return { world: w, self, write, put, tables, count };
}

/** An observer that keeps what it is told. */
function told(into: Answers[], ended: string[] = []): FollowObserver<unknown> {
	return {
		advance: (call) => void (call.kind === "value" && into.push(call.value as Answers)),
		end: (end) => void ended.push(end.kind),
	};
}

const ADA = { kind: "person", person: "ada" } as const;

/** A row's facts as the tree writes a new one's (made at 0). */
const NO_FACTS = { touchedAt: 0, attention: "none", summary: null, summaryVersion: 0 } as const;

describe("the World's own mechanics, on its caches", () => {
	it("a workspace watched before it exists answers nothing; made, its view is told what it gives", async (t) => {
		const { world: w, write, put } = await probe(t);
		await write((tx) => {
			put.line(tx, "pi");
			put.board(tx, "sketch", "pi");
		});
		const heard: Answers[] = [];
		const attached = await w.attach("later", ADA, told(heard), context);
		assert.deepEqual(attached?.value, {});
		await write((tx) => {
			put.line(tx, "later", "pi");
			put.member(tx, "later", { kind: "person", person: "ada" });
		});
		assert.deepEqual(Object.keys(heard.at(-1) ?? {}).sort(), ["later", "sketch"]);
		assert.deepEqual(heard.at(-1)?.sketch?.ticks, ["read"]);
		// Present in it, Ada is let in on its own thing with no tick (item 88).
		assert.deepEqual(heard.at(-1)?.later?.ticks, []);
	});

	it("a checked write and its check run in one turn: a write asked meanwhile runs after it (Astra)", async (t) => {
		const { world: w, write, put, tables } = await probe(t);
		await write((tx) => {
			put.line(tx, "pi");
			put.line(tx, "w", "pi");
			put.board(tx, "sketch", "pi");
		});
		const checked = Promise.withResolvers<void>();
		const go = Promise.withResolvers<void>();
		const order: string[] = [];
		const link = () =>
			w.commitIf(
				async ({ available }) => {
					const yes = await available("w", "sketch", context);
					checked.resolve();
					await go.promise;
					return yes;
				},
				async () => void order.push("linked"),
				() => {
					throw new Error("hidden");
				},
			);
		const linked = link();
		await checked.promise;
		const hidden = write((tx) => {
			tx.put(tables.switches, {
				workspace: "w",
				itemKey: "thing/sketch",
				item: { kind: "thing", thing: "sketch" },
				shown: false,
			});
			order.push("hidden");
		});
		// The write asked meanwhile waits behind the check, however many turns pass.
		for (let turn = 0; turn < 10; turn++) await settle();
		assert.deepEqual(order, []);
		go.resolve();
		await Promise.all([linked, hidden]);
		assert.deepEqual(order, ["linked", "hidden"]);
		await assert.rejects(link(), /hidden/);
	});

	it("a watcher detached by another's advance is not told; one that throws keeps no other from being told", async (t) => {
		const { world: w, write, put } = await probe(t);
		await write((tx) => {
			put.line(tx, "pi");
			put.member(tx, "pi", { kind: "person", person: "ada" });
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
		await w.attach("pi", ADA, bad, context);
		const attached = await w.attach("pi", ADA, { advance: () => void second++, end() {} }, context);
		await w.attach("pi", ADA, { advance: () => void third++, end() {} }, context);
		detachSecond = attached!.detach;
		const reported = t.mock.method(console, "error", () => {});
		await write((tx) => put.board(tx, "sketch", "pi"));
		reported.mock.restore();
		assert.deepEqual([second, third], [0, 1]);
		assert.equal(reported.mock.callCount(), 1);
	});

	it("a write deciding no access visits no memo and asks no view", async (t) => {
		const { world: w, write, put, tables, count } = await probe(t);
		await write((tx) => {
			put.line(tx, "pi");
			put.member(tx, "pi", { kind: "person", person: "ada" });
			put.board(tx, "sketch", "pi");
			for (let i = 0; i < 64; i++) put.line(tx, `w${i}`, "pi");
		});
		for (let i = 0; i < 64; i++) await w.attach(`w${i}`, ADA, told([]), context);
		const asks = count("things.world.asks");
		// Every memo is a Map entry: a walk would visit them.
		const iterate = Map.prototype[Symbol.iterator];
		let visited = 0;
		Map.prototype[Symbol.iterator] = function (this: Map<unknown, unknown>) {
			visited += this.size;
			return iterate.call(this);
		};
		try {
			await write((tx) => tx.update(tables.things, { thing: "sketch" }, { view: "test.board.full" }));
		} finally {
			Map.prototype[Symbol.iterator] = iterate;
		}
		assert.ok(visited < 16, `${visited} Map entries visited`);
		assert.equal(count("things.world.asks") - asks, 0);
	});

	it("a link among 50 watched workspaces asks the one view there", async (t) => {
		const { world: w, write, put, count } = await probe(t);
		await write((tx) => {
			put.line(tx, "pi");
			put.member(tx, "pi", { kind: "person", person: "ada" });
			for (let i = 0; i < 50; i++) put.line(tx, `w${i}`, "pi");
		});
		for (let i = 0; i < 50; i++) await w.attach(`w${i}`, ADA, told([]), context);
		const asks = count("things.world.asks");
		await write((tx) => put.board(tx, "sketch", "w17"));
		assert.equal(count("things.world.asks") - asks, 1);
	});

	it("a burst of held callers at leaves released leaves only the containers' memos", async (t) => {
		const { world: w, write, put } = await probe(t);
		await write((tx) => {
			put.line(tx, "pi");
			for (let i = 0; i < 256; i++) put.line(tx, `s${i}`, "pi");
		});
		const held = [];
		for (let i = 0; i < 256; i++)
			held.push(await w.attach(`s${i}`, { kind: "person", person: `p${i}` }, told([]), context));
		assert.equal(w.held().memos, 257);
		for (const attached of held) attached?.detach();
		assert.deepEqual(w.held(), { memos: 1, views: 0, watched: 0 });
	});

	it("a group put in where its caller is present tells their group view (a new line of the party's)", async (t) => {
		const { world: w, write, put, tables } = await probe(t);
		await write((tx) => {
			put.line(tx, "pi");
			put.line(tx, "team", "pi");
			put.member(tx, "team", { kind: "person", person: "ada" });
			tx.put(tables.groups, {
				group: "kids",
				name: "Kids",
				managedBy: { kind: "people" },
				managedByKey: "people",
				outside: false,
			});
		});
		const heard: string[] = [];
		const attached = await w.attachGroup(
			"kids",
			ADA,
			{ advance: (call) => void (call.kind === "value" && heard.push(call.value as string)), end() {} },
			context,
		);
		// Kids is put in nowhere: nothing is where Ada and Kids meet.
		assert.equal(attached?.value, "none");
		await write((tx) => put.member(tx, "team", { kind: "group", group: "kids" }));
		assert.deepEqual(heard, ["see"]);
	});

	it("a group view detached by another's advance in the same flush is not told", async (t) => {
		const { world: w, write, put, tables } = await probe(t);
		await write((tx) => {
			put.line(tx, "pi");
			put.member(tx, "pi", { kind: "person", person: "ada" });
			tx.put(tables.groups, {
				group: "kids",
				name: "Kids",
				managedBy: { kind: "people" },
				managedByKey: "people",
				outside: false,
			});
		});
		let detachSecond = () => {};
		let second = 0;
		await w.attachGroup("kids", ADA, { advance: () => detachSecond(), end() {} }, context);
		const attached = await w.attachGroup("kids", ADA, { advance: () => void second++, end() {} }, context);
		detachSecond = attached!.detach;
		await write((tx) => put.member(tx, "pi", { kind: "group", group: "kids" }));
		assert.equal(second, 0);
	});

	it("once closed it ends its watchers failed and attaches nothing", async (t) => {
		const { world: w, write, put } = await probe(t);
		await write((tx) => put.line(tx, "pi"));
		const ended: string[] = [];
		await w.attach("pi", { kind: "agent", session: "s" }, told([], ended), context);
		w.close();
		assert.deepEqual(ended, ["failed"]);
		assert.equal(w.open, false);
		assert.equal(await w.attach("pi", { kind: "agent", session: "s" }, told([]), context), undefined);
	});
});

/** A things host with its World caught at its first flush (counted work reads the World's own indexes). */
async function counted(t: TestContext) {
	const flush = t.mock.method(TheWorld.prototype, "flush");
	const w = await world(context);
	t.after(() => w.close(context));
	const store = await w.host.get(ThingsStore, {}, context);
	const engine = flush.mock.calls[0]!.this as TheWorld;
	flush.mock.restore();
	const pi = (await store.workspaces.children.page({ parent: "" }, 1, context)).items[0]!.workspace;
	const by: Source = { kind: "plugin", plugin: "test" };
	const plain = (parent: string, name: string) =>
		store.makeWorkspace({ kind: "things.plain", workspace: parent, name, input: {}, by }, context);
	const board = (workspace: string, name: string) =>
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
		await store.answerOf({ workspace: parent, thing: parent, caller: `person:${owner}` }, context);
		await store.removeWorkspace({ workspace: child }, context);
		await eventually(
			async () => engine.c.workspaces.index("children").get(parent).size,
			(size) => size === 0,
		);
		const computes = w.count("things.world.computes");
		for (let i = 0; i < 3; i++)
			await store.answerOf({ workspace: parent, thing: parent, caller: `person:${owner}` }, context);
		assert.equal(w.count("things.world.computes") - computes, 3);
	});

	it("a write deciding no access reads no workspace a group view looked at", async (t) => {
		const { store, engine, pi, by, plain, board } = await counted(t);
		const owner = (await store.machineOwner({}, context)).person;
		const looked = new Set<string>();
		const held = [];
		for (let i = 0; i < 20; i++) {
			const at = await plain(pi, "group-home");
			looked.add(at);
			const group = await store.makeWorkspaceGroup({ workspace: at, name: "group", source: by }, context);
			held.push(await engine.attachGroup(group, { kind: "person", person: owner }, quiet, context));
		}
		const b = await board(pi, "board");
		const get = t.mock.method(engine.c.workspaces, "get");
		await store.setView({ thing: b, view: "board.detail" }, context);
		const reads = get.mock.calls.filter(({ arguments: [key] }) => looked.has(key.workspace)).length;
		for (const attached of held) attached?.detach();
		assert.equal(reads, 0);
	});

	it("a commit of many rows in one workspace drops its memos once and walks no unrelated branch", async (t) => {
		const { store, engine, pi, by, plain, board } = await counted(t);
		const a = await plain(pi, "affected");
		await plain(a, "child");
		const held = [];
		const others = new Set<string>();
		for (let i = 0; i < 16; i++) {
			const p = await plain(pi, "other");
			others.add(engine.c.workspaces.get({ workspace: p })!.pathText);
			held.push(await engine.attach(p, { kind: "server" }, quiet, context));
		}
		const targets = [];
		for (let i = 0; i < 20; i++) targets.push(await board(a, `b${i}`));
		const startsWith = String.prototype.startsWith;
		let unrelated = 0;
		String.prototype.startsWith = function (this: string, prefix: string, position?: number) {
			if (others.has(this.valueOf())) unrelated++;
			return startsWith.call(this, prefix, position);
		};
		try {
			await store.setTicks(
				{
					source: by,
					ticks: targets.map((thing) => ({
						workspace: a,
						thing,
						party: { kind: "everyone" },
						tick: "read",
						gives: true,
					})),
				},
				context,
			);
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
		const g = await store.makeGroup({ name: "G", outside: false, managedBy: { kind: "people" } }, context);
		await store.putParty({ workspace: home, party: { kind: "group", group: g }, source: by }, context);
		const held = [];
		for (let i = 0; i < 8; i++) {
			const p = await store.createPerson({ name: `P${i}`, madeBy: by }, context);
			await store.putParty({ workspace: leaf, party: { kind: "person", person: p }, source: by }, context);
			held.push(await engine.attachGroup(g, { kind: "person", person: p }, quiet, context));
		}
		const meetings = t.mock.method(engine, "meetings");
		await store.setDefaults({ workspace: leaf, showsPeople: false }, context);
		for (const attached of held) attached?.detach();
		assert.equal(meetings.mock.callCount(), 0);
	});

	it("a rename reads no other thing's row of a held workspace", async (t) => {
		const { store, engine, pi, board } = await counted(t);
		const targets = [];
		for (let i = 0; i < 32; i++) targets.push(await board(pi, `B${i}`));
		const held = await engine.attach(pi, { kind: "server" }, quiet, context);
		const get = t.mock.method(engine.c.things, "get");
		await store.rename({ thing: targets[0]!, name: "updated" }, context);
		held?.detach();
		const others = new Set(targets.slice(1));
		assert.equal(get.mock.calls.filter(({ arguments: [key] }) => others.has(key.thing)).length, 0);
	});

	it("a write's views are told after its transaction resolved, inside the World's timed flush", async (t) => {
		const { store, engine, pi, board } = await counted(t);
		const b = await board(pi, "old");
		let resolved = false;
		const told: boolean[] = [];
		const commit = engine.commit;
		t.mock.method(engine, "commit", function (this: TheWorld, transaction: () => Promise<unknown>) {
			return commit.call(this, async () => {
				const result = await transaction();
				resolved = true;
				return result;
			});
		});
		const held = await engine.attach(
			pi,
			{ kind: "server" },
			{ advance: () => void told.push(resolved), end() {} },
			context,
		);
		await store.rename({ thing: b, name: "new" }, context);
		held?.detach();
		assert.deepEqual(told, [true]);
	});
});

describe("the meaning rules, live (Astra's round 1)", () => {
	/** Team holding a board, Weekly shop below it; Kim in Team's Guests group (made, not yet put in). */
	async function guests(t: TestContext) {
		const w = await world(context);
		t.after(() => w.close(context));
		const store = await w.host.get(ThingsStore, {}, context);
		const by: Source = { kind: "plugin", plugin: "test" };
		const pi = (await store.workspaces.children.page({ parent: "" }, 1, context)).items[0]!.workspace;
		const plain = (workspace: string, name: string) =>
			store.makeWorkspace({ kind: "things.plain", workspace, name, input: {}, by }, context);
		const team = await plain(pi, "Team");
		const shop = await plain(team, "Weekly shop");
		const board = await store.make({ kind: Board.name, name: "Sketch", workspace: team, input: {}, by }, context);
		const row = (party: Party, tick: string, gives?: boolean) =>
			store.setTicks(
				{
					source: by,
					ticks: [{ workspace: team, thing: board, party, tick, ...(gives === undefined ? {} : { gives }) }],
				},
				context,
			);
		const kim = await store.createPerson({ name: "Kim", madeBy: by }, context);
		const group = await store.makeGroup(
			{ name: "Guests", managedBy: { kind: "workspace", workspace: team }, outside: true },
			context,
		);
		await store.addToGroup({ group, person: kim, source: by }, context);
		const party: Party = { kind: "group", group };
		const hold = async (caller: string) => {
			const gives = await w.host.get(Gives, { workspace: shop, caller }, context);
			t.after(() => gives.release());
			const watching = await gives.answers.watch(context);
			t.after(() => watching.stop());
			const calls: string[][] = [];
			watching.start(async (call) => {
				if (call.kind === "value") calls.push(call.value[board]?.ticks ?? []);
			});
			return { calls, read: () => gives.answers.value[board]?.ticks ?? [] };
		};
		const reference = (caller: Caller) =>
			answersFrom(readEverything(w.path), kindTicksOf([Board, WorkspaceContractKind]), [], shop, caller)[board]
				?.ticks ?? [];
		return { w, store, team, shop, board, row, kim, party, hold, reference, by };
	}

	it("a Guests group's ticks follow its placement and Everyone's row, never written per thing", async (t) => {
		const { w, store, team, board, row, kim, party, hold, reference, by } = await guests(t);
		const g = await hold(`person:${kim}`);
		const check = async (expected: string[]) => {
			await settle();
			assert.deepEqual(g.read(), expected);
			assert.deepEqual(reference({ kind: "person", person: kim }), expected);
		};
		await store.putParty({ workspace: team, party, source: by }, context);
		await check(["read"]);
		await store.removeParty({ workspace: team, party }, context);
		await check([]);
		await store.putParty({ workspace: team, party, source: by }, context);
		await check(["read"]);
		await row({ kind: "everyone" }, "read", false);
		await check([]);
		await row({ kind: "everyone" }, "read");
		await check(["read"]);
		assert.equal(w.rows("ticks").filter((r) => r.thing === board && r.partyKey === partyKey(party)).length, 0);
		assert.deepEqual(g.calls, [["read"], [], ["read"], [], ["read"]]);
	});

	it("a tick given by name reaches a person present only through the Guests group (tutorial ch. 7's Kim)", async (t) => {
		const { store, team, row, kim, party, hold, reference, by } = await guests(t);
		await store.putParty({ workspace: team, party, source: by }, context);
		const g = await hold(`person:${kim}`);
		assert.deepEqual(g.read(), ["read"]);
		await row({ kind: "person", person: kim }, "draw", true);
		await settle();
		assert.deepEqual(g.read(), ["draw", "read"]);
		assert.deepEqual(reference({ kind: "person", person: kim }), ["draw", "read"]);
	});

	it("the Agents veto takes a named agent's tick, never a person's; cleared, the row counts again", async (t) => {
		const { store, team, shop, row, hold, reference, by } = await guests(t);
		const agent: Party = { kind: "agent", session: shop };
		const person = await store.createPerson({ name: "P", madeBy: by }, context);
		await store.putParty({ workspace: team, party: agent, source: by }, context);
		await store.putParty({ workspace: team, party: { kind: "person", person }, source: by }, context);
		await row(agent, "draw", true);
		await row({ kind: "person", person }, "draw", true);
		const a = await hold(`worker:${shop}`);
		const p = await hold(`person:${person}`);
		assert.deepEqual(a.read(), ["draw", "read"]);
		await row({ kind: "agents" }, "draw", false);
		await settle();
		assert.deepEqual(a.read(), ["read"]);
		assert.deepEqual(reference({ kind: "agent", session: shop }), ["read"]);
		assert.deepEqual(p.read(), ["draw", "read"]);
		await row({ kind: "agents" }, "draw");
		await settle();
		assert.deepEqual(a.read(), ["draw", "read"]);
		assert.deepEqual(a.calls, [["read"], ["draw", "read"]]);
		assert.equal(p.calls.length, 0);
	});
});

describe("the Agents party (1247 §9)", () => {
	it("its `Gives` answers what every session's agents get, under the veto; no answer or admission takes its key", async (t) => {
		const w = await world(context);
		t.after(() => w.close(context));
		const store = await w.host.get(ThingsStore, {}, context);
		const by: Source = { kind: "plugin", plugin: "test" };
		const pi = (await store.workspaces.children.page({ parent: "" }, 1, context)).items[0]!.workspace;
		const team = await store.makeWorkspace(
			{ kind: "things.plain", workspace: pi, name: "Team", input: {}, by },
			context,
		);
		const board = await store.make({ kind: Board.name, name: "Sketch", workspace: pi, input: {}, by }, context);
		const agents = await watch(w, team, { kind: "agents" });
		// The board's agents default: Read.
		assert.deepEqual(agents.last[board]?.ticks, ["read"]);
		await store.setTicks(
			{
				source: by,
				ticks: [{ workspace: team, thing: board, party: { kind: "agents" }, tick: "read", gives: false }],
			},
			context,
		);
		await settle();
		assert.equal(agents.last[board], undefined);
		agents.stop();
		await assert.rejects(store.answerOf({ workspace: team, thing: board, caller: "agents" }, context), (error) =>
			isChordError(error, "invalid"),
		);
	});
});

describe("the World's counted work (round 3)", () => {
	it("a container brought back elsewhere with two watched leaves files each once; a change above reaches both", async (t) => {
		const { world: w, write, put, tables } = await probe(t);
		await write((tx) => {
			put.line(tx, "pi");
			put.line(tx, "other", "pi");
			put.line(tx, "team", "pi");
			for (const id of ["s", "t"]) put.line(tx, id, "team");
		});
		const seen: Record<string, Answers[]> = { s: [], t: [] };
		for (const leaf of ["s", "t"] as const) await w.attach(leaf, ADA, told(seen[leaf]!), context);
		const get = w.c.workspaces.get.bind(w.c.workspaces);
		let leafReads = 0;
		// A bound, not a timer: a refiling that loops throws here, and the feed reports it.
		const spy = t.mock.method(w.c.workspaces, "get", (key: { readonly workspace: string }) => {
			if ((key.workspace === "s" || key.workspace === "t") && ++leafReads > 64) throw new Error("refiled again");
			return get(key);
		});
		// What asking both leaves reads of their lines, every line changed: the restore's reads past it are its refiling.
		await write((tx) => {
			for (const id of ["team", "s", "t"]) tx.update(tables.workspaces, { workspace: id }, { name: `${id}!` });
		});
		const asking = leafReads;
		await write((tx) => {
			for (const id of ["s", "t", "team"]) tx.delete(tables.workspaces, { workspace: id });
		});
		leafReads = 0;
		await write((tx) => {
			put.line(tx, "team", "other");
			for (const id of ["s", "t"]) put.line(tx, id, "team");
		});
		spy.mock.restore();
		t.diagnostic(`${asking} leaf line reads asking both, ${leafReads} restoring`);
		assert.equal(leafReads, asking + 2);
		// Below "other" now: only a filing from the final paths reaches them from there.
		await write((tx) => {
			put.member(tx, "other", ADA);
			put.board(tx, "b", "other");
		});
		for (const leaf of ["s", "t"]) assert.ok(seen[leaf]!.at(-1)?.b !== undefined, leaf);
	});

	it("a watched line removed is filed under no ancestor: a change at its old parent reads nothing of it", async (t) => {
		const { world: w, write, put, tables } = await probe(t);
		await write((tx) => {
			put.line(tx, "pi");
			put.line(tx, "parent", "pi");
			for (let i = 0; i < 16; i++) put.line(tx, `gone-${i}`, "parent");
		});
		const seen: Answers[] = [];
		for (let i = 0; i < 16; i++) await w.attach(`gone-${i}`, ADA, told(seen), context);
		await write((tx) => {
			for (let i = 0; i < 16; i++) tx.delete(tables.workspaces, { workspace: `gone-${i}` });
		});
		seen.length = 0;
		const get = t.mock.method(w.c.workspaces, "get");
		await write((tx) => {
			put.member(tx, "parent", ADA);
			put.board(tx, "b", "parent");
		});
		const gone = get.mock.calls.filter(({ arguments: [key] }) => key.workspace.startsWith("gone-")).length;
		get.mock.restore();
		assert.deepEqual([gone, seen.length], [0, 0]);
		// Its watch is kept: the line back, its view is told.
		await write((tx) => put.line(tx, "gone-0", "parent"));
		assert.ok(seen.at(-1)?.b !== undefined);
	});

	it("a batch of renames on disjoint branches reads each renamed thing once", async (t) => {
		const { world: w, write, put, tables } = await probe(t);
		const n = 16;
		await write((tx) => {
			put.line(tx, "pi");
			put.member(tx, "pi", ADA);
			for (let i = 0; i < n; i++) {
				put.line(tx, `w${i}`, "pi");
				put.board(tx, `b${i}`, `w${i}`);
			}
		});
		const seen: Answers[][] = [];
		for (let i = 0; i < n; i++) {
			const into: Answers[] = [];
			seen.push(into);
			await w.attach(`w${i}`, ADA, told(into), context);
		}
		const read = t.mock.method(w.c.things, "get");
		await write((tx) => {
			for (let i = 0; i < n; i++) tx.update(tables.things, { thing: `b${i}` }, { name: `new${i}` });
		});
		assert.equal(read.mock.callCount(), n);
		for (const [i, into] of seen.entries()) assert.equal(into.at(-1)?.[`b${i}`]?.name, `new${i}`);
	});

	it("a read between two publications of one write memoizes nothing the second leaves stale", async (t) => {
		const { world: w, self, put, tables } = await probe(t);
		await w.commit(() =>
			self.tx(async (tx) => {
				put.line(tx, "pi");
				put.line(tx, "team", "pi");
				put.board(tx, "b", "team");
			}, context),
		);
		const seen: Answers[] = [];
		await w.attach("team", ADA, told(seen), context);
		await w.commit(async () => {
			await self.tx(async (tx) => put.member(tx, "team", ADA), context);
			assert.ok(w.answerNow("team", "b", ADA, context) !== undefined);
			await self.tx(
				async (tx) => tx.delete(tables.workspaceMembers, { workspace: "team", partyKey: partyKey(ADA) }),
				context,
			);
		});
		assert.equal(w.answerNow("team", "b", ADA, context), undefined);
		assert.deepEqual(seen.at(-1) ?? {}, {});
	});

	it("a group view reads its caller's groups once per ask", async (t) => {
		const { store, engine, pi, by } = await counted(t);
		const person = await store.createPerson({ name: "guest", madeBy: by }, context);
		const group = await store.makeGroup({ name: "g", managedBy: { kind: "people" }, outside: false }, context);
		await store.putParty({ workspace: pi, party: { kind: "group", group }, source: by }, context);
		await store.addToGroup({ group, person, source: by }, context);
		const get = t.mock.method(engine.c.groupMembers.index("byPerson"), "get");
		const attached = await engine.attachGroup(group, { kind: "person", person }, quiet, context);
		const reads = get.mock.calls.filter(({ arguments: [key] }) => key === person).length;
		attached?.detach();
		assert.equal(reads, 1);
	});
});
