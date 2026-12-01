// The access index against the reference model (testing.md: the differential test, main's randomized proof ported):
// random trees (plain workspaces and leaves), things (some of a `nearest` kind), persons (the machine's owner among
// them), groups (some outside), agents and sources, written through `ThingsStore`; watchers holding `Gives`; then
// hundreds of random writes, renames among them (the facts map's patch, decision 176). After every write the dumb
// reference (`reference.ts`, reading the store's file) must say what every watcher was last told and what a sample of
// fresh questions answer; a watcher told what it already had fails the run. Two seeds also run a second index that
// forgets all the time (at most 2 unwatched workspaces kept), told that every workspace and person changed after each
// write. The index's own mechanics follow: a workspace asked about before it exists, a checked write and its check as
// one operation, closing, a failed re-read, the budget of unwatched persons, a watcher detached meanwhile, a write with
// no access change, linear work on a wide workspace, a burst released, answers that never change once handed out.

import assert from "node:assert/strict";
import { describe, it, mock, type TestContext } from "node:test";
import {
	BACKGROUND_CONTEXT as context,
	type FollowObserver,
	isChordError,
	type Reference,
	ticksOf,
} from "@earendil-works/p4/v1";
import { AccessIndex, type Answers, type Touched } from "../access.ts";
import { Gives, ThingsStore } from "../contract.server.ts";
import { type CleanupSource, type Party, type Source, THINGS_PLUGIN } from "../contract.ts";
import { catalogOf } from "../makes.ts";
import { lookupOf, type Reader, readerOf } from "../reader.ts";
import {
	ABOVE_THE_ROOT,
	accessHere,
	type KindsLookup,
	ownHere,
	type WorkspaceAccess,
	type WorkspaceEntries,
} from "../rules.ts";
import { Pi, Plain, Workspace, WorkspaceKind } from "../workspace.ts";
import {
	BOARD_PLUGIN,
	Board,
	Defaults,
	Login,
	NO_CATALOG,
	Seeded,
	SPACES_PLUGIN,
	TestArea,
	TestLeaf,
	TestSession,
	Tools,
} from "./kinds.ts";
import {
	answersFrom,
	type Caller,
	type Everything,
	type KindTicks,
	kindTicksOf,
	type MakeKinds,
	readEverything,
} from "./reference.ts";
import { type World, world } from "./world.ts";

/** What a workspace ends up with, its own thing taken from its entries (as the index computes and keeps it). */
const accessOf = (above: WorkspaceAccess, own: WorkspaceEntries, kinds: KindsLookup) =>
	accessHere(above, own, kinds, ownHere(own, kinds));

/** The workspace ticks a row may name, as `Workspace` declares them (its internal `make` never), and Make ticks. */
const WORKSPACE_TICKS = [
	...ticksOf(Workspace)
		.map(({ name }) => name)
		.filter((name) => name !== "make"),
	"@make:*",
	"@make:test.board",
	"@make:test.login",
	"@make:things.workspace",
	"@make:things.workspace/things.plain",
	"@make:things.workspace/test.leaf",
	"@make:things.workspace/test.area",
];

const TICKS = ["read", "write", "draw", "moderate", "read", "write", "draw", "moderate", "bash", "look"];
const KINDS: KindTicks = kindTicksOf([Board, WorkspaceKind, Defaults, Login]);

/** The kinds as `makes` reads them, written out (the reference uses no code of the plugin): the world's registered ones. */
const MAKE_KINDS: MakeKinds = [
	{ name: Board.name, makers: "anyone", agents: true, members: [{ name: Board.name, makers: "anyone" }] },
	{ name: Defaults.name, makers: "anyone", agents: true, members: [{ name: Defaults.name, makers: "anyone" }] },
	{ name: Login.name, makers: "people", agents: true, members: [{ name: Login.name, makers: "people" }] },
	{ name: Tools.name, makers: "plugin", agents: true, members: [{ name: Tools.name, makers: "plugin" }] },
	{ name: Seeded.name, makers: "anyone", agents: true, members: [{ name: Seeded.name, makers: "anyone" }] },
	{
		name: WorkspaceKind.name,
		makers: "anyone",
		agents: true,
		members: [
			{ name: "things.pi", makers: "plugin", leaf: false },
			{ name: "things.plain", makers: "people", leaf: false },
			{ name: TestLeaf.name, makers: "anyone", leaf: true },
			{ name: TestArea.name, makers: "anyone", leaf: false, madeIn: ["things.plain"], app: "test.app" },
			{ name: TestSession.name, makers: "anyone", leaf: true },
		],
	},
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
	return caller.kind === "person" ? `person:${caller.person}` : `worker:${caller.session}`;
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
		for (let i = 0; i < 10; i++) {
			this.things.push(await this.make(Board.name, `t${i}`, pi!.workspace, plugin));
			this.links.push({ workspace: pi!.workspace, thing: this.things[i]! });
		}
		// One of a kind that stacks `nearest` (decision 75; one per workspace: a second here is refused): the random
		// writes make and link more of it nearer, which replace it below.
		const thing = await this.make(Defaults.name, "d0", pi!.workspace, plugin);
		this.things.push(thing);
		this.links.push({ workspace: pi!.workspace, thing });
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
			const familyMember = this.chance(0.25) ? TestLeaf.name : this.chance(0.15) ? TestArea.name : "things.plain";
			const id = await s.make(
				{ kind: "things.workspace", familyMember, workspace: parent, name: "w", input: {}, by },
				context,
			);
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

/** Runs seed `seed`: `writes` random writes after the setup; with `forgetting`, the second index too. */
async function run(t: TestContext, seed: number, writes: number, forgetting: boolean): Promise<void> {
	const w = await world(context);
	t.after(() => w.close(context));
	const r = new Run(w, seed);
	await r.setUp();
	for (let i = 0; i < 250; i++) await r.write();
	const watchers = new Set<Watcher>();
	const startWatcher = async () => watchers.add(await watch(w, r.pick(r.workspaces), r.someCaller()));
	for (let i = 0; i < 40; i++) await startWatcher();
	const second = forgetting ? new SecondIndex(r) : undefined;
	await second?.start(10);
	let sampled = 0;
	let withTicks = 0;
	let withOwn = 0;
	for (let step = 0; step < writes; step++) {
		await r.write();
		await second?.changed();
		await settle();
		if (r.chance(0.1)) {
			const stopped = r.pick([...watchers]);
			stopped.stop();
			watchers.delete(stopped);
			await startWatcher();
		}
		const all = readEverything(w.path);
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
		second?.check(all, step);
	}
	// A fresh index (the store's next object, after a reload) answers the same, for every workspace and caller.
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
	const leaves = w.rows("workspaces").length > 0 && w.rows("things").some((row) => row.familyMember === TestLeaf.name);
	assert.ok(leaves, "no leaf was made");
	assert.ok(
		all.links.some((link) => link.of === Defaults.name),
		"no nearest thing was linked",
	);
	assert.ok(r.renames > 0, "no rename");
	assert.ok(withOwn / sampled > 0.05, `only ${withOwn} of ${sampled} questions gave a workspace's own ticks`);
	assert.ok(calls > 30, `watchers were told only ${calls} times`);
	assert.deepEqual(w.errors, []);
	t.diagnostic(
		`seed ${seed}: ${r.workspaces.length} workspaces, ${sampled} questions (${Math.round((100 * withTicks) / sampled)}% with things, ${Math.round((100 * withOwn) / sampled)}% with own ticks), ${r.renames} renames, ${calls} watcher calls`,
	);
}

/** The test kinds as the store's index looks kinds up. */
/** The world's registered kinds, as the second index reads them. */
const KIND_TABLE = new Map([
	[Board.name, { plugin: BOARD_PLUGIN, value: Board.info }],
	[WorkspaceKind.name, { plugin: THINGS_PLUGIN, value: WorkspaceKind.info }],
	[Defaults.name, { plugin: SPACES_PLUGIN, value: Defaults.info }],
	[Login.name, { plugin: SPACES_PLUGIN, value: Login.info }],
	[Tools.name, { plugin: SPACES_PLUGIN, value: Tools.info }],
	[Seeded.name, { plugin: SPACES_PLUGIN, value: Seeded.info }],
]);

const LOOKUP = lookupOf(KIND_TABLE);

/** The world's installed workspace family members, as the second index's make catalog reads them. */
const CATALOG = catalogOf(
	KIND_TABLE,
	new Map([
		[
			WorkspaceKind.name,
			new Map(
				[Pi, Plain, TestLeaf, TestArea, TestSession].map((member) => [
					member.name,
					{
						plugin: SPACES_PLUGIN,
						value: { family: WorkspaceKind.name, familyMember: member.name, data: member.data, part: {} },
					},
				]),
			),
		],
	]),
);

/**
 * A second index over the store's named queries that keeps at most 2 unwatched workspaces, told that everything
 * changed after each write: forgetting all the time must keep every answer right.
 */
class SecondIndex {
	readonly #r: Run;
	readonly #index: AccessIndex;
	readonly #watchers: { workspace: string; caller: Caller; last: Answers }[] = [];

	constructor(r: Run) {
		this.#r = r;
		this.#index = new AccessIndex(
			readerOf(r.store, () => LOOKUP, new Set()),
			() => LOOKUP,
			() => CATALOG,
			context,
			2,
		);
	}

	async start(count: number): Promise<void> {
		for (let i = 0; i < count; i++) {
			const [workspace, caller] = [this.#r.pick(this.#r.workspaces), this.#r.someCaller()];
			const watcher = { workspace, caller, last: {} as Answers };
			const observer: FollowObserver<unknown> = {
				advance: (call) => {
					if (call.kind !== "value") return;
					assert.notDeepEqual(
						sorted(call.value as Answers),
						sorted(watcher.last),
						"the second index told what it had",
					);
					watcher.last = call.value as Answers;
				},
				end: () => assert.fail("the second index ended a watcher"),
			};
			const attached = await this.#index.attach(workspace, caller, observer, context);
			watcher.last = attached!.value;
			this.#watchers.push(watcher);
		}
	}

	async changed(): Promise<void> {
		await changed(this.#index, {
			workspaces: new Set(this.#r.workspaces),
			persons: new Set(this.#r.persons),
			facts: new Set(this.#r.things),
		});
		this.#index.forgetUnwatched();
	}

	check(all: Everything, step: number): void {
		for (const watcher of this.#watchers) {
			assert.deepEqual(
				sorted(watcher.last),
				sorted(answersFrom(all, KINDS, MAKE_KINDS, watcher.workspace, watcher.caller)),
				`step ${step}: the second index is behind`,
			);
		}
		assert.ok(this.#index.loaded().workspaces <= this.#watched() + 2 + MAX_DEPTH * this.#watchers.length);
	}

	#watched(): number {
		return new Set(this.#watchers.map(({ workspace }) => workspace)).size;
	}
}

/** Tells `index` that a commit wrote `touched` (a commit of nothing, followed as one that touched them). */
function changed(index: AccessIndex, touched: Partial<Touched>): Promise<null> {
	return index.commit(async (into) => {
		for (const id of touched.workspaces ?? []) into.workspaces.add(id);
		for (const id of touched.persons ?? []) into.persons.add(id);
		for (const id of touched.facts ?? []) into.facts.add(id);
		for (const key of touched.parties ?? []) into.parties.add(key);
		return null;
	});
}

describe("the index against the reference", () => {
	for (const seed of [1, 2, 3, 4, 5, 6]) {
		it(`random writes agree with the reference, seed ${seed}`, (t) => run(t, seed, 150, false));
	}
	for (const seed of [7, 8]) {
		it(`the same with an index that forgets all the time, seed ${seed}`, (t) => run(t, seed, 150, true));
	}
});

/** A workspace's entries, linking `ids` (things of `board`), with what `more` sets. */
function rows(
	id: string,
	parent: string,
	ids: readonly string[],
	more: Partial<WorkspaceEntries> = {},
): WorkspaceEntries {
	return {
		id,
		familyMember: "things.plain",
		memberVersion: 1,
		memberFingerprint: "f",
		name: id,
		parent,
		archived: undefined,
		showsThings: true,
		showsPeople: true,
		links: new Map(ids.map((thing) => [thing, "board"])),
		members: new Set<string>(),
		switches: new Map<string, boolean>(),
		ticks: [],
		ownTicks: [],
		...more,
	};
}

/** A reader over `entries`, by workspace id (`undefined`: none), each linked thing named as itself. */
function readerOver(entries: (id: string) => WorkspaceEntries | undefined): Reader {
	return {
		workspace: async (id) => {
			const found = entries(id);
			const facts = new Map(
				[...(found?.links.keys() ?? [])].map((thing) => [
					thing,
					{ name: thing, familyMember: "board", memberVersion: 1, memberFingerprint: "f" },
				]),
			);
			return { entries: found, facts };
		},
		person: async () => ({ owner: false, groups: [] }),
		facts: async (thing) => ({
			name: thing,
			familyMember: "board",
			memberVersion: 1,
			memberFingerprint: "f",
		}),
		meetings: async () => new Set(),
		group: async () => undefined,
	};
}

/** The one test kind of the mechanics: `board`, its one tick `a` for all. */
const kinds: KindsLookup = {
	tickFor: () => "all",
	ticksOf: () => ["a"],
	peopleTicksOf: () => ["a"],
	versionOf: () => 1,
	stackingOf: () => "all",
};

/** Everyone's `a` on `thing`, written in the workspace that links it. */
const everyoneA = (thing: string) => ({
	thing,
	party: "everyone",
	who: { kind: "everyone" } as const,
	source: { kind: "plugin", plugin: "test" } as const,
	audience: "people" as const,
	tick: "a",
	gives: true,
});

const who = { kind: "person", person: "p" } as const;

const none: FollowObserver<unknown> = { advance() {}, end() {} };

describe("the index's own mechanics", () => {
	const told = (into: Answers[]): FollowObserver<unknown> => ({
		advance: (call) => void (call.kind === "value" && into.push(call.value as Answers)),
		end: () => {},
	});

	it("a workspace asked about before it exists answers nothing, and what it gives once made under one not loaded", async () => {
		const workspaces = new Map<string, WorkspaceEntries>([
			["pi", rows("pi", "", ["sketch"], { ticks: [everyoneA("sketch")] })],
			["team", rows("team", "pi", [])],
		]);
		const index = new AccessIndex(
			readerOver((id) => workspaces.get(id)),
			() => kinds,
			NO_CATALOG,
			context,
		);
		const heard: Answers[] = [];
		const ada = { kind: "person", person: "ada" } as const;
		const attached = await index.attach("later", ada, told(heard), context);
		assert.deepEqual(attached?.value, {});
		workspaces.set("later", rows("later", "team", [], { members: new Set(["person/ada"]) }));
		await changed(index, { workspaces: new Set(["later"]) });
		assert.deepEqual(heard, [
			{
				sketch: {
					kind: "board",
					version: 1,
					ticks: ["a"],
					depth: 2,
					name: "sketch",
					familyMember: "board",
					memberVersion: 1,
					memberFingerprint: "f",
				},
				// Ada is present in it: its own thing lets her in (item 88), with no tick.
				later: {
					kind: "things.workspace",
					version: 1,
					ticks: [],
					depth: 0,
					name: "later",
					familyMember: "things.plain",
					memberVersion: 1,
					memberFingerprint: "f",
					above: [],
					makes: [],
					archived: "no",
					app: null,
				},
			},
		]);
		assert.deepEqual(index.loaded().workspaces, 3);
	});

	it("a checked write and its check run as one operation: a withdrawal queued meanwhile runs after it (Astra)", async () => {
		let shown = true;
		const workspaces = (id: string) =>
			id === "pi"
				? rows("pi", "", ["sketch"], { ticks: [everyoneA("sketch")] })
				: rows("w", "pi", [], { switches: new Map([["thing/sketch", shown]]) });
		const index = new AccessIndex(readerOver(workspaces), () => kinds, NO_CATALOG, context);
		const checked = Promise.withResolvers<void>();
		const go = Promise.withResolvers<void>();
		const order: string[] = [];
		const link = () =>
			index.commitIf(
				async ({ available }) => {
					const yes = await available("w", "sketch", context);
					checked.resolve();
					await go.promise;
					return yes;
				},
				async () => {
					order.push("linked");
					assert.ok(shown);
				},
				() => {
					throw new Error("hidden");
				},
			);
		const linked = link();
		await checked.promise;
		// The hiding, asked while the check waits: it runs after the checked write.
		const hidden = index.commit(async (touched) => {
			shown = false;
			touched.workspaces.add("w");
			order.push("hidden");
		});
		go.resolve();
		await Promise.all([linked, hidden]);
		assert.deepEqual(order, ["linked", "hidden"]);
		await assert.rejects(link(), /hidden/);
	});

	it("a renamed thing is patched by one keyed read, told only to the views that show it, no workspace read again", async () => {
		const names = new Map([
			["sketch", "Sketch"],
			["log", "Log"],
		]);
		const reads = { workspaces: 0, facts: 0 };
		const workspaces = new Map<string, WorkspaceEntries>([
			["pi", rows("pi", "", ["sketch"], { ticks: [everyoneA("sketch")], members: new Set(["person/p"]) })],
			["other", rows("other", "", ["log"], { ticks: [everyoneA("log")], members: new Set(["person/p"]) })],
		]);
		const reader: Reader = {
			workspace: async (id) => {
				reads.workspaces++;
				const found = workspaces.get(id);
				const facts = new Map(
					[...(found?.links.keys() ?? [])].map((thing) => [
						thing,
						{
							name: names.get(thing)!,
							familyMember: "board",
							memberVersion: 1,
							memberFingerprint: "f",
						},
					]),
				);
				return { entries: found, facts };
			},
			person: async () => ({ owner: false, groups: [] }),
			facts: async (thing) => {
				reads.facts++;
				return {
					name: names.get(thing)!,
					familyMember: "board",
					memberVersion: 1,
					memberFingerprint: "f",
				};
			},
			meetings: async () => new Set(),
			group: async () => undefined,
		};
		const index = new AccessIndex(reader, () => kinds, NO_CATALOG, context);
		const [atPi, atOther]: Answers[][] = [[], []];
		const pi = (await index.attach("pi", who, told(atPi), context))!;
		const other = (await index.attach("other", who, told(atOther), context))!;
		assert.equal(pi.value.sketch?.name, "Sketch");
		const before = { ...reads };
		names.set("sketch", "Plan");
		await changed(index, { facts: new Set(["sketch"]) });
		assert.deepEqual([reads.workspaces - before.workspaces, reads.facts - before.facts], [0, 1]);
		assert.equal(atPi.at(-1)?.sketch?.name, "Plan");
		// The other workspace's view does not show the thing: not told.
		assert.deepEqual(atOther, []);
		// A thing no loaded workspace links is not read.
		await changed(index, { facts: new Set(["nowhere"]) });
		assert.equal(reads.facts - before.facts, 1);
		assert.equal(other.value.log?.name, "Log");
		assert.equal(index.loaded().facts, 2);
	});

	it("once closed it ends its watchers and attaches nothing", async () => {
		const index = new AccessIndex(
			readerOver((id) => (id === "pi" ? rows("pi", "", []) : undefined)),
			() => kinds,
			NO_CATALOG,
			context,
		);
		const ended: string[] = [];
		await index.attach(
			"pi",
			{ kind: "agent", session: "s" },
			{ advance: () => {}, end: (end) => void ended.push(end.kind) },
			context,
		);
		index.close();
		assert.deepEqual(ended, ["failed"]);
		assert.equal(index.open, false);
		assert.equal(await index.attach("pi", { kind: "agent", session: "s" }, none, context), undefined);
	});
});

describe("the index under races, failures and load", () => {
	const owner = (entries: () => WorkspaceEntries): Reader => ({
		...readerOver(entries),
		person: async () => ({ owner: true, groups: [] }),
	});

	it("close fences an attach that is loading", async () => {
		const started = Promise.withResolvers<void>();
		const release = Promise.withResolvers<void>();
		const reader: Reader = {
			...owner(() => rows("w", "", [])),
			workspace: async () => {
				started.resolve();
				await release.promise;
				return { entries: rows("w", "", []), facts: new Map() };
			},
		};
		const index = new AccessIndex(reader, () => kinds, NO_CATALOG, context);
		const pending = index.attach("w", who, none, context);
		await started.promise;
		index.close();
		release.resolve();
		assert.equal(await pending, undefined);
		assert.equal(index.loaded().views, 0);
	});

	it("a failed re-read serves nothing stale: its watchers end, the next attach loads what is on disk", async () => {
		let fail = false;
		let entries = rows("w", "", []);
		const base = owner(() => entries);
		const reader: Reader = {
			...base,
			workspace: async (id, ctx) => {
				if (fail) throw new Error("read failed");
				return base.workspace(id, ctx);
			},
		};
		const ended: string[] = [];
		const index = new AccessIndex(reader, () => kinds, NO_CATALOG, context);
		await index.attach("w", who, { advance() {}, end: (end) => void ended.push(end.kind) }, context);
		entries = rows("w", "", ["new-board"]);
		fail = true;
		const reported = mock.method(console, "error", () => {});
		await changed(index, { workspaces: new Set(["w"]) });
		reported.mock.restore();
		assert.deepEqual(ended, ["failed"]);
		assert.deepEqual(index.loaded(), { workspaces: 0, persons: 0, facts: 0, views: 0 });
		fail = false;
		const again = await index.attach("w", who, none, context);
		assert.ok(again?.value["new-board"]);
		assert.equal(index.open, true);
	});

	it("unwatched persons count against the budget", async () => {
		const index = new AccessIndex(
			owner(() => rows("w", "", [])),
			() => kinds,
			NO_CATALOG,
			context,
			2,
		);
		for (let i = 0; i < 256; i++) {
			(await index.attach("w", { kind: "person", person: String(i) }, none, context))?.detach();
		}
		const size = index.loaded();
		assert.equal(size.views, 0);
		assert.ok(size.persons <= 3, `${size.persons} persons kept, none watched`);
	});

	it("a watcher detached by another's advance is not told; one that throws keeps no other from being told", async () => {
		let entries = rows("w", "", []);
		const index = new AccessIndex(
			owner(() => entries),
			() => kinds,
			NO_CATALOG,
			context,
		);
		let detachSecond = () => {};
		let second = 0;
		let third = 0;
		const bad: FollowObserver<unknown> = {
			advance: () => {
				detachSecond();
				throw new Error("observer failed");
			},
			end() {},
		};
		await index.attach("w", who, bad, context);
		const attached = await index.attach("w", who, { advance: () => void second++, end() {} }, context);
		await index.attach("w", who, { advance: () => void third++, end() {} }, context);
		detachSecond = attached!.detach;
		entries = rows("w", "", ["new-board"]);
		const reported = mock.method(console, "error", () => {});
		await changed(index, { workspaces: new Set(["w"]) });
		reported.mock.restore();
		assert.deepEqual([second, third], [0, 1]);
		assert.equal(reported.mock.callCount(), 1);
	});

	it("a write with no access change walks no loaded workspace", async () => {
		const index = new AccessIndex(
			owner(() => rows("w", "", [])),
			() => kinds,
			NO_CATALOG,
			context,
		);
		for (let i = 0; i < 256; i++) (await index.attach(String(i), who, none, context))?.detach();
		// Every loaded workspace is a Map entry: a walk would visit them.
		const iterate = Map.prototype[Symbol.iterator];
		let visited = 0;
		Map.prototype[Symbol.iterator] = function (this: Map<unknown, unknown>) {
			visited += this.size;
			return iterate.call(this);
		};
		try {
			await index.commit(async () => null);
		} finally {
			Map.prototype[Symbol.iterator] = iterate;
		}
		assert.ok(visited < 16, `${visited} Map entries visited`);
	});

	it("the grants of a wide workspace are classified in linear time", () => {
		const n = 128;
		let visits = 0;
		const ids = Array.from({ length: n }, (_, i) => String(i));
		const grants = ids.map((id) => ({
			...everyoneA(id),
			get thing() {
				visits++;
				return id;
			},
		}));
		accessOf(ABOVE_THE_ROOT, rows("w", "", ids, { ticks: grants }), kinds);
		assert.ok(visits <= 2 * n, `${visits} reads of a grant's thing for ${n} links and ${n} grants`);
	});

	it("one-shot answers keep to the budget: distinct people asked once each are forgotten (Astra)", async () => {
		const index = new AccessIndex(
			readerOver(() => rows("w", "", [])),
			() => kinds,
			NO_CATALOG,
			context,
			2,
		);
		for (let i = 0; i < 8; i++) await index.answer("w", "w", { kind: "person", person: `p${i}` }, context);
		assert.ok(index.loaded().persons <= 3, JSON.stringify(index.loaded()));
	});

	it("one-shot answers about distinct workspaces are forgotten, and a live view keeps working (Astra)", async () => {
		let entries = rows("pi", "", []);
		const index = new AccessIndex(
			readerOver((id) => (id === "pi" ? entries : rows(id, "pi", []))),
			() => kinds,
			NO_CATALOG,
			context,
			2,
		);
		const heard: Answers[] = [];
		await index.attach(
			"pi",
			who,
			{ advance: (call) => void (call.kind === "value" && heard.push(call.value as Answers)), end() {} },
			context,
		);
		for (let i = 0; i < 8; i++) await index.answer(`w${i}`, `w${i}`, who, context);
		assert.ok(index.loaded().workspaces <= 4, JSON.stringify(index.loaded()));
		entries = rows("pi", "", ["new-board"], { ticks: [everyoneA("new-board")], members: new Set(["person/p"]) });
		await changed(index, { workspaces: new Set(["pi"]) });
		assert.ok(heard.at(-1)?.["new-board"] !== undefined);
	});

	it("a burst of held callers released returns to the budget, in steady state too", async () => {
		const index = new AccessIndex(
			owner(() => rows("w", "", [])),
			() => kinds,
			NO_CATALOG,
			context,
			2,
		);
		const held = [];
		for (let i = 0; i < 256; i++)
			held.push(await index.attach("w", { kind: "person", person: String(i) }, none, context));
		for (const attached of held) attached?.detach();
		for (let i = 0; i < 256; i++) (await index.attach("w", { kind: "person", person: "0" }, none, context))?.detach();
		assert.ok(index.loaded().persons <= 3, JSON.stringify(index.loaded()));
	});

	it("a group view keeps what it looked at while attached, is asked only by commits that touch it, and goes with its holder", async () => {
		// Leo is present in Family (by his own line), where Kids is put in: he sees Kids. Ten other workspaces exist.
		let kidsIn = true;
		let groupReads = 0;
		const reader: Reader = {
			...readerOver((id) =>
				id === "family"
					? rows("family", "", [], {
							members: new Set(kidsIn ? ["person/leo", "group/kids"] : ["person/leo"]),
						})
					: rows(id, "", []),
			),
			meetings: async () => new Set(["family"]),
			group: async () => {
				groupReads++;
				return { kind: "people" };
			},
		};
		const index = new AccessIndex(reader, () => kinds, NO_CATALOG, context, 2);
		const heard: string[] = [];
		const attached = await index.attachGroup(
			"kids",
			{ kind: "person", person: "leo" },
			{ advance: (call) => void (call.kind === "value" && heard.push(call.value as string)), end() {} },
			context,
		);
		assert.equal(attached?.value, "see");
		// One-shot questions about other workspaces: the budget forgets them, never what the view looked at.
		for (let i = 0; i < 8; i++) await index.answer(`w${i}`, `w${i}`, who, context);
		const reads = groupReads;
		// A commit touching another workspace asks the view nothing.
		await changed(index, { workspaces: new Set(["w7"]) });
		assert.equal(groupReads, reads, "an unrelated commit asks no group view");
		// Kids taken out of Family: the view is asked and tells `none`.
		kidsIn = false;
		await changed(index, { workspaces: new Set(["family"]), parties: new Set(["group/kids"]) });
		assert.deepEqual(heard, ["none"]);
		attached?.detach();
		index.forgetUnwatched();
		assert.deepEqual(index.loaded(), { workspaces: 0, persons: 0, facts: 0, views: 0 });
	});

	it("a group view released while a commit reads it again stays out of the indexes and is told nothing (Astra)", async () => {
		const entered = Promise.withResolvers<void>();
		const resume = Promise.withResolvers<void>();
		let refreshing = false;
		const reader: Reader = {
			...readerOver(() => undefined),
			meetings: async () => new Set(),
			person: async () => ({ owner: true, groups: [] }),
			group: async () => {
				if (!refreshing) return { kind: "people" };
				entered.resolve();
				await resume.promise;
				return undefined;
			},
		};
		const index = new AccessIndex(reader, () => kinds, NO_CATALOG, context);
		const heard: unknown[] = [];
		const attached = await index.attachGroup(
			"g",
			{ kind: "person", person: "p" },
			{ advance: (call) => void heard.push(call), end() {} },
			context,
		);
		assert.equal(attached?.value, "change");
		refreshing = true;
		const commit = changed(index, { parties: new Set(["group/g"]) });
		await entered.promise;
		attached?.detach();
		resume.resolve();
		await commit;
		assert.deepEqual(heard, []);
		index.forgetUnwatched();
		assert.deepEqual(index.loaded(), { workspaces: 0, persons: 0, facts: 0, views: 0 });
	});

	it("a group view whose read fails again is ended and left out of the indexes, so what it looked at can be forgotten (Opus)", async () => {
		// The group moves to workspace `moved`, whose first read fails while the view is asked again.
		let managing = "w";
		let failOnce = true;
		const over = readerOver((id) => (id === "w" || id === "moved" ? rows(id, "", []) : undefined));
		const reader: Reader = {
			...over,
			workspace: async (id, ctx) => {
				if (id === "moved" && failOnce) {
					failOnce = false;
					throw new Error("the store is gone");
				}
				return over.workspace(id, ctx);
			},
			meetings: async () => new Set(),
			person: async () => ({ owner: false, groups: [] }),
			group: async () => ({ kind: "workspace", workspace: managing }),
		};
		const index = new AccessIndex(reader, () => kinds, NO_CATALOG, context);
		const ended: unknown[] = [];
		await index.attachGroup(
			"g",
			{ kind: "person", person: "p" },
			{ advance() {}, end: (error) => void ended.push(error) },
			context,
		);
		managing = "moved";
		await changed(index, { parties: new Set(["group/g"]) });
		assert.equal(ended.length, 1, "the failed read ended the view");
		// `moved` loaded again for a one-shot question: no view keeps it, so it is forgotten.
		await index.answer("moved", "moved", who, context);
		index.forgetUnwatched();
		assert.deepEqual(index.loaded(), { workspaces: 0, persons: 0, facts: 0, views: 0 });
	});

	it("group views a commit at their meeting asks look there again with no read of where they meet (Astra)", async () => {
		// Eight persons in `leaf`, below `home`, where group g is put in: they meet at `leaf`, which shows no people
		// from above, so none sees g. A commit at `leaf` asks all eight views; it reads `leaf` again, once, and nothing
		// else.
		let meetingReads = 0;
		let workspaceReads = 0;
		const persons = Array.from({ length: 8 }, (_, i) => String(i));
		const over = readerOver((id) =>
			id === "home"
				? rows("home", "", [], { members: new Set(["group/g"]) })
				: id === "leaf"
					? rows("leaf", "home", [], {
							members: new Set(persons.map((person) => `person/${person}`)),
							showsPeople: false,
						})
					: undefined,
		);
		const reader: Reader = {
			...over,
			workspace: async (id, ctx) => {
				workspaceReads++;
				return over.workspace(id, ctx);
			},
			group: async () => ({ kind: "people" }),
			meetings: async () => {
				meetingReads++;
				return new Set(["leaf"]);
			},
		};
		const index = new AccessIndex(reader, () => kinds, NO_CATALOG, context);
		const held = [];
		for (const person of persons) {
			const attached = await index.attachGroup("g", { kind: "person", person }, { advance() {}, end() {} }, context);
			assert.equal(attached?.value, "none");
			held.push(attached);
		}
		assert.equal(meetingReads, 8);
		const reads = workspaceReads;
		await changed(index, { workspaces: new Set(["leaf"]) });
		assert.equal(meetingReads, 8, "where they meet is kept");
		assert.equal(workspaceReads - reads, 1, "leaf read again once");
		for (const attached of held) attached?.detach();
	});

	it("a burst of group views released lets the next sweep forget their persons (Astra)", async () => {
		const reader: Reader = {
			...readerOver(() => undefined),
			meetings: async () => new Set(),
			person: async () => ({ owner: true, groups: [] }),
			group: async () => ({ kind: "people" }),
		};
		const index = new AccessIndex(reader, () => kinds, NO_CATALOG, context, 2);
		const hold = (person: string) =>
			index.attachGroup("g", { kind: "person", person }, { advance() {}, end() {} }, context);
		const held = [];
		for (let i = 0; i < 64; i++) held.push(await hold(String(i)));
		for (const attached of held) attached?.detach();
		await hold("0");
		assert.ok(index.loaded().persons <= 3, JSON.stringify(index.loaded()));
	});

	it("the withheld rows of a wide workspace are applied in linear time", () => {
		const n = 128;
		const grants = Array.from({ length: n }, (_, i) => ({
			...everyoneA("board"),
			party: `person/${i}`,
			gives: false,
		}));
		const iterate = Map.prototype[Symbol.iterator];
		let visited = 0;
		Map.prototype[Symbol.iterator] = function (this: Map<unknown, unknown>) {
			visited += this.size;
			return iterate.call(this);
		};
		try {
			accessOf(ABOVE_THE_ROOT, rows("w", "", ["board"], { ticks: grants }), kinds);
		} finally {
			Map.prototype[Symbol.iterator] = iterate;
		}
		assert.ok(visited < 5 * n, `${visited} Map entries visited for ${n} rows`);
	});

	it("an answer handed out never changes; an unchanged thing's answer keeps its object", async () => {
		let entries = rows("w", "", ["kept"]);
		let next: Answers | undefined;
		const index = new AccessIndex(
			owner(() => entries),
			() => kinds,
			NO_CATALOG,
			context,
		);
		const observer: FollowObserver<unknown> = {
			advance: (call) => {
				if (call.kind === "value") next = call.value as Answers;
			},
			end() {},
		};
		const attached = (await index.attach("w", who, observer, context))!;
		const old = attached.value;
		const copy = structuredClone(old);
		entries = rows("w", "", ["kept", "added"]);
		await changed(index, { workspaces: new Set(["w"]) });
		assert.deepEqual(old, copy);
		assert.notEqual(next, old);
		assert.equal(next?.kept, old.kept);
		attached.detach();
	});

	it("the facts map holds one entry per linked thing while a loaded workspace links it, and none after", async () => {
		const index = new AccessIndex(
			readerOver((id) => rows(id, "", ["shared", `own-${id}`])),
			() => kinds,
			NO_CATALOG,
			context,
			0,
		);
		const a = await index.attach("a", who, none, context);
		const b = await index.attach("b", who, none, context);
		// `shared` once for both workspaces; each one's own thing once.
		assert.equal(index.loaded().facts, 3);
		a?.detach();
		b?.detach();
		for (let round = 0; round < 50; round++) {
			(await index.attach(`w${round}`, who, none, context))?.detach();
			index.forgetUnwatched();
		}
		assert.deepEqual(index.loaded(), { workspaces: 0, persons: 0, facts: 0, views: 0 });
	});
});
