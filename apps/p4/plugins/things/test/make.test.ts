// The make path (`make.ts`, target §4, §8): a make over the wire (`Workspace.makeThing`) is made only for a kind the
// caller's `makes` offers at its commit, so Make withheld while `making` awaits refuses it; the input is checked on the
// server and the wire passes no maker, grants or fixed things; the commit is refused (after `making`, whose `deleted`
// then runs) when the parent went, when the kind's registration changed (removed, or its plugin reloaded) and by the
// tree's rules (a leaf holds no workspaces, `madeIn`, one nearest-stacking thing per workspace: two racing makes make
// one); a workspace kind's `making` answers `showsThings`, `showsPeople`, its view and `without`, written in the commit
// (no `made` job without a `made` hook); `agent: true` puts its named agent party in, which a maker's cleanup leaves;
// `without` only subtracts default ticks. Things a workspace is made with (target §8): made in its own make commit,
// each kind's `making` before it, `made` after it, every started part's `deleted` after a refused commit; an
// unregistered kind and two of one kind refused with nothing written; a starter thing (`fixed: false`) an ordinary
// thing after it; a private make in one commit; the workspace kind's requirements.

import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it, type TestContext } from "node:test";
import {
	type Ctx,
	BACKGROUND_CONTEXT as context,
	contribute,
	defineFacet,
	isChordError,
	type KindName,
	type NativeWatchable,
	obj,
	type P4Principal,
	type PersonId,
	plugin,
	type Reference,
	str,
	type TableItem,
	type ThingId,
	until,
	type WorkspaceId,
} from "@earendil-works/p4/v1";
import { ids } from "@earendil-works/p4/v1/testing";
import { eventually, within } from "../../../test/until.ts";
import { Gives, type KindHook, KindHooks, ThingsStore, WorkspaceKinds } from "../contract.server.ts";
import { callerKeyOf, type Party, type Source } from "../contract.ts";
import { type MakeStore, make as makeFrom } from "../make.ts";
import { MAKE_ANY, makeTick } from "../makes.ts";
import { PendingMakesRun } from "../pending-makes.ts";
import { thingsPlugin } from "../plugin.ts";
import { NO_PARENT } from "../tables.ts";
import { thingServer, workspaceServer } from "../thing-server.ts";
import { TreeWrites } from "../tree.ts";
import { defineWorkspace, Plain, Workspace, type WorkspaceKindInfo } from "../workspace.ts";
import { World } from "../world.ts";
import {
	Badge,
	BOARD_PLUGIN,
	Board,
	boardFacetOf,
	Defaults,
	FIXED,
	FIXED_FACET,
	FIXED_PLUGIN,
	Fixture,
	MADE,
	resetFixed,
	Seeded,
	SPACES_PLUGIN,
	spacesFacet,
	spacesFacetOf,
	TestArea,
	TestLeaf,
	TestRoom,
	TestSession,
	TestStudio,
} from "./kinds.ts";
import { type World as TestWorld, world } from "./world.ts";

const testNames = plugin("test");

const BY: Source = { kind: "plugin", plugin: ids.plugin("test") };

/** A workspace kind another plugin installs (nothing else), and that plugin. */
const Other = testNames.workspace("other", { leaf: true, makers: "plugin", input: obj({}) });
const OTHER_PLUGIN = ids.plugin("p4-test-other");

/** The registries the probe plugin follows: the kinds' hooks and the server's workspace kinds. */
let hooks: NativeWatchable<ReadonlyMap<KindName, TableItem<KindHook>>> | undefined;
let members: NativeWatchable<ReadonlyMap<string, TableItem<WorkspaceKindInfo>>> | undefined;

/** A plugin that only follows the registries (see `hooks`, `members`): a test waits there for a reload's effect. */
const PROBE = {
	name: "test-probe",
	facet: defineFacet((host) =>
		contribute(host, "test.probe", (self) => {
			hooks = self.registry(KindHooks);
			members = self.registry(WorkspaceKinds);
		}),
	),
};

/** The other plugin's facet: `Other` installed, or nothing. */
const otherFacetOf = (installed: boolean) =>
	defineFacet((host) => {
		if (installed) workspaceServer(host, Other, {});
	});

let w: TestWorld;
let store: Reference<typeof ThingsStore>;
let pi: WorkspaceId;

beforeEach(async () => {
	w = await world(context);
	store = await w.host.get(ThingsStore, {}, context);
	pi = (await store.workspaces.children.page({ parent: NO_PARENT }, 1, context)).items[0]!.workspace;
	MADE.making.length = 0;
	MADE.made.length = 0;
	MADE.deleted.length = 0;
	MADE.madeFails = 0;
	MADE.gate = undefined;
});

afterEach(() => w.close(context));

/** Closes the world and opens one with the probe plugin and `more` (a case that waits for a registry). */
async function reopen(more: readonly { readonly name: string; readonly facet: ReturnType<typeof defineFacet> }[]) {
	await w.close(context);
	w = await world(context, [PROBE, ...more]);
	store = await w.host.get(ThingsStore, {}, context);
	pi = (await store.workspaces.children.page({ parent: NO_PARENT }, 1, context)).items[0]!.workspace;
}

/** A plain workspace under `parent`, made by server code. */
const plain = (parent: WorkspaceId, name = "Team") =>
	store.makeWorkspace({ kind: Plain.name, workspace: parent, name, input: {}, by: BY }, context);

/** A person put into `workspace`: their principal and party. */
async function person(
	name: string,
	workspace: WorkspaceId,
): Promise<{ principal: P4Principal; party: Party; person: PersonId }> {
	const id = await store.createPerson({ name, madeBy: BY }, context);
	const party: Party = { kind: "person", person: id };
	await store.putParty({ workspace, party, source: BY }, context);
	return { principal: { kind: "person", person: id, name }, party, person: id };
}

/** Gives (or withholds, `gives: false`) `party` the Make tick `tick` at workspace `workspace` itself. */
const make = (workspace: WorkspaceId, party: Party, tick: string, gives = true) =>
	store.setTicks({ source: BY, ticks: [{ workspace, thing: workspace, party, tick, gives }] }, context);

/** Runs `fn` as `principal` holding `workspace`'s `Workspace`. */
function holding<T>(
	principal: P4Principal,
	workspace: WorkspaceId,
	fn: (ref: Reference<typeof Workspace>, ctx: Ctx<P4Principal>) => Promise<T>,
): Promise<T> {
	return w.host.root(async (ctx) => fn(await ctx.get(Workspace, { workspace }, { readyTimeout: 500 }), ctx), context, {
		principal,
	});
}

/** The rejection `promise` ends in: its code and message key. */
async function refusal(promise: Promise<unknown>): Promise<string> {
	try {
		await promise;
	} catch (error) {
		if (!isChordError(error)) throw error;
		const details = error.details as { readonly message?: { readonly key?: string } } | undefined;
		return `${error.code} ${details?.message?.key ?? ""}`.trim();
	}
	throw new Error("refusal: it was not refused");
}

describe("a make over the wire", () => {
	it("makes only what `makes` offers, as its caller (the maker's rows), with `makeThing` granted while it offers anything", async () => {
		const team = await plain(pi);
		const ada = await person("Ada", team);
		await holding(ada.principal, team, async (ref, ctx) => {
			assert.deepEqual(ref.makes!.value, []);
			assert.equal(ref.makeThing, undefined);
			await make(team, ada.party, makeTick(Seeded));
			await until(ref.state, () => ref.makeThing !== undefined, within("Make", ctx));
			assert.deepEqual(ref.makes!.value, [Seeded.name]);
			const { thing } = await ref.makeThing!({ kind: Seeded.name, name: "Seed", input: { text: "a" } }, ctx);
			const [row] = (await store.things.one.page({ thing }, 1, context)).items;
			assert.deepEqual(row?.madeBy, { kind: "person", person: ada.party.kind === "person" ? ada.party.person : "" });
			assert.deepEqual(
				await refusal(ref.makeThing!({ kind: ids.kind("test.board"), name: "b", input: {} }, ctx)),
				"forbidden mayNotMake",
			);
			// The input is checked on the server; the wire names no maker, grants or fixed things.
			assert.match(
				await refusal(ref.makeThing!({ kind: Seeded.name, name: "s", input: { text: 1 } }, ctx)),
				/^invalid/,
			);
			const extra = { kind: Seeded.name, name: "s", input: {}, by: BY } as Parameters<
				NonNullable<typeof ref.makeThing>
			>[0];
			assert.match(await refusal(ref.makeThing!(extra, ctx)), /^invalid/);
		});
	});

	it("checks the pair before anything is written or prepared, and again in the commit", async () => {
		const team = await plain(pi);
		const ada = await person("Ada", team);
		const caller = { kind: "person", person: ada.person } as const;
		// Offered nothing: refused before the pending row and `making`.
		MADE.making.length = 0;
		const asked = { kind: Seeded.name, name: "s", workspace: team, input: {}, by: caller, caller };
		assert.equal(await refusal(store.make(asked, context)), "forbidden mayNotMake");
		assert.deepEqual([MADE.making, store.madePending.value], [[], []]);
		// Offered: the offer is asked once before `making` and once more in the commit.
		await make(team, ada.party, makeTick(Seeded));
		const gate = Promise.withResolvers<void>();
		MADE.gate = gate.promise;
		const before = w.count(thingsPlugin.id("world-makes"));
		// Made under a context of the host's (its telemetry): the offer is counted on the context that asks it.
		const made = w.host.root((ctx) => store.make(asked, ctx), context);
		await eventually(
			() => MADE.making.length,
			(n) => n === 1,
		);
		const atMaking = w.count(thingsPlugin.id("world-makes")) - before;
		gate.resolve();
		await made;
		assert.deepEqual([atMaking, w.count(thingsPlugin.id("world-makes")) - before], [1, 2]);
	});

	it("is refused at the commit when Make went while `making` waited, and `deleted` clears what it prepared", async () => {
		const team = await plain(pi);
		const ada = await person("Ada", team);
		// Make for every kind, the seeded one taken away meanwhile: `makes` still offers others, so the same reference
		// makes the call (a reference that lost `makeThing` would be re-admitted, its call rejected `unavailable`).
		await make(team, ada.party, MAKE_ANY);
		const gate = Promise.withResolvers<void>();
		MADE.gate = gate.promise;
		await holding(ada.principal, team, async (ref, ctx) => {
			await until(ref.state, () => ref.makeThing !== undefined, within("Make", ctx));
			const made = refusal(ref.makeThing!({ kind: Seeded.name, name: "Seed", input: {} }, ctx));
			await eventually(
				() => MADE.making.length,
				(n) => n === 1,
			);
			await make(team, ada.party, makeTick(Seeded), false);
			gate.resolve();
			assert.equal(await made, "forbidden mayNotMake");
		});
		await eventually(
			() => MADE.deleted,
			(deleted) => deleted.join() === MADE.making.join(),
		);
		assert.deepEqual(store.madePending.value, []);
		assert.deepEqual(
			w.rows("things").filter(({ kind }) => kind === Seeded.name),
			[],
		);
	});
});

describe("one registration from the input check to the hook and the commit (Astra)", () => {
	/**
	 * Makes a world with plugin `p4-test-changing` serving `facet`; answers it, its store, its root and the hooks
	 * registry.
	 */
	async function changing(t: TestContext, facet: ReturnType<typeof defineFacet>) {
		const plugin = "p4-test-changing";
		const at = await world(context, [{ name: plugin, facet }]);
		t.after(() => at.close(context));
		const things = await at.host.get(ThingsStore, {}, context);
		const root = (await things.workspaces.children.page({ parent: NO_PARENT }, 1, context)).items[0]!.workspace;
		const hooks = await at.host.registry(KindHooks, context);
		return { at, plugin, things, root, hooks };
	}

	it("refuses, at its commit, a server make whose workspace kind was withdrawn after it was staged: no line", async (t) => {
		const Kind = testNames.workspace("changing", { leaf: true, makers: "anyone", input: obj({}) });
		const { at, plugin, things, root } = await changing(
			t,
			defineFacet((host) => workspaceServer(host, Kind, {})),
		);
		const kinds = await at.host.registry(WorkspaceKinds, context);
		// Staged, then the kind's plugin withdraws it before the commit's check runs.
		const makeWorkspace = TreeWrites.prototype.makeWorkspace;
		t.mock.method(
			TreeWrites.prototype,
			"makeWorkspace",
			async function (this: TreeWrites, ...args: Parameters<typeof makeWorkspace>) {
				const staged = await makeWorkspace.apply(this, args);
				await at.reload(
					plugin,
					context,
					defineFacet(() => {}),
				);
				await until(kinds, (table) => !table.has(Kind.name), context);
				return staged;
			},
		);
		await assert.rejects(
			things.makeWorkspace({ workspace: root, kind: Kind.name, name: "x", input: {}, by: BY }, context),
			/changed while it was made/,
		);
		assert.equal(at.rows("workspaces").filter((row) => row.kind === Kind.name).length, 0);
	});

	it("refuses a make whose kind was reloaded while its offer was read: the new `making` never gets the old input", async (t) => {
		const base = { leaf: true, makers: "people" } as const;
		const Old = testNames.workspace("changing", { ...base, input: obj({ old: str() }) });
		const New = defineWorkspace(Old.name, { ...base, input: obj({ current: str() }) });
		let observed: unknown;
		const { at, plugin, things, root, hooks } = await changing(
			t,
			defineFacet((host) => workspaceServer(host, Old, {})),
		);
		const ada = await things.createPerson({ name: "Ada", madeBy: BY }, context);
		const party = { kind: "person", person: ada } as const;
		await things.putParty({ workspace: root, party, source: BY }, context);
		await things.setTicks(
			{ source: BY, ticks: [{ workspace: root, thing: root, party, tick: makeTick(Old), gives: true }] },
			context,
		);
		// Another write holds the store's line (paused in its body), so the make's write, asked once its offer was read,
		// waits for its turn until the kind's plugin was reloaded with another input and a `making`.
		const holding = Promise.withResolvers<void>();
		const resume = Promise.withResolvers<void>();
		const setView = TreeWrites.prototype.setView;
		t.mock.method(
			TreeWrites.prototype,
			"setView",
			async function (this: TreeWrites, ...args: Parameters<typeof setView>) {
				holding.resolve();
				await resume.promise;
				return setView.apply(this, args);
			},
		);
		const held = things.setView({ thing: root, view: ids.view("") }, context);
		await holding.promise;
		const offered = Promise.withResolvers<void>();
		const answerNow = World.prototype.answerNow;
		t.mock.method(World.prototype, "answerNow", function (this: World, ...args: Parameters<typeof answerNow>) {
			offered.resolve();
			return answerNow.apply(this, args);
		});
		const making = things.makeWorkspace(
			{ workspace: root, kind: Old.name, name: "Child", input: { old: "yes" }, by: party, caller: party },
			context,
		);
		await offered.promise;
		try {
			await at.reload(
				plugin,
				context,
				defineFacet((host) =>
					workspaceServer(host, New, {
						making: async ({ input }) => {
							observed = input;
						},
					}),
				),
			);
			await until(hooks, (table) => table.get(Old.name)?.value.making !== undefined, context);
		} finally {
			resume.resolve();
		}
		await held;
		await assert.rejects(making, /test.changing changed while it was made/);
		assert.equal(observed, undefined);
	});

	it("starts no withdrawn `making` after the pending make was written, and runs no `deleted`", async (t) => {
		const Kind = testNames.workspace("changing", { leaf: true, makers: "plugin", input: obj({}) });
		let oldCalls = 0;
		let newDeletes = 0;
		const { at, plugin, things, root, hooks } = await changing(
			t,
			defineFacet((host) => workspaceServer(host, Kind, { making: async () => void oldCalls++ })),
		);
		const entered = Promise.withResolvers<void>();
		const resume = Promise.withResolvers<void>();
		const begin = PendingMakesRun.prototype.begin;
		t.mock.method(
			PendingMakesRun.prototype,
			"begin",
			async function (this: PendingMakesRun, ...args: Parameters<typeof begin>) {
				await begin.apply(this, args);
				entered.resolve();
				await resume.promise;
			},
		);
		const making = things.makeWorkspace(
			{ workspace: root, kind: Kind.name, name: "Child", input: {}, by: BY },
			context,
		);
		await entered.promise;
		try {
			await at.reload(
				plugin,
				context,
				defineFacet((host) => workspaceServer(host, Kind, { deleted: async () => void newDeletes++ })),
			);
			await until(hooks, (table) => table.get(Kind.name)?.value.deleted !== undefined, context);
		} finally {
			resume.resolve();
		}
		await assert.rejects(making, /changed while it was made/);
		await eventually(
			() => at.runs("@earendil-works/p4-things.retire"),
			(count) => count === 0,
		);
		assert.deepEqual({ oldCalls, newDeletes }, { oldCalls: 0, newDeletes: 0 });
	});
});

describe("the commit's checks", () => {
	it("refuses a make whose parent went while `making` waited", async () => {
		const team = await plain(pi);
		const gate = Promise.withResolvers<void>();
		MADE.gate = gate.promise;
		const made = refusal(store.make({ kind: Seeded.name, name: "s", workspace: team, input: {}, by: BY }, context));
		await eventually(
			() => MADE.making.length,
			(n) => n === 1,
		);
		await store.removeWorkspace({ workspace: team }, context);
		gate.resolve();
		assert.match(await made, /^invalid/);
		await eventually(
			() => MADE.deleted.length,
			(n) => n === 1,
		);
	});

	it("refuses a make whose workspace kind was removed, or its plugin reloaded, while `making` waited", async () => {
		const without = spacesFacetOf({ session: false });
		await reopen([]);
		/** The session kind's hooks now: its registration (`undefined`: not registered). */
		const entry = () => hooks!.value.get(TestSession.name)?.value;
		await until(hooks!, () => entry() !== undefined, context);
		for (const change of ["reload", "remove"] as const) {
			MADE.making.length = 0;
			const gate = Promise.withResolvers<void>();
			MADE.gate = gate.promise;
			const made = refusal(
				store.makeWorkspace({ kind: TestSession.name, name: "s", workspace: pi, input: {}, by: BY }, context),
			);
			await eventually(
				() => MADE.making.length,
				(n) => n === 1,
			);
			// Reloaded or removed while `making` waits: the registry changes before the commit.
			const before = entry();
			await w.reload(SPACES_PLUGIN, context, change === "reload" ? undefined : without);
			await until(hooks!, () => entry() !== before, context);
			gate.resolve();
			assert.equal(await made, "invalid makeRefused", change);
			// Back as it was, its new registration in place before the next make starts.
			const changed = entry();
			await w.reload(SPACES_PLUGIN, context, spacesFacet);
			await until(hooks!, () => entry() !== changed && entry() !== undefined, context);
		}
	});

	it("refuses a kind's make whose plugin reloaded its hooks (the same declaration) while `making` waited", async () => {
		await reopen([]);
		const before = (await until(hooks!, (table) => table.has(Seeded.name), context)).get(Seeded.name)?.value;
		const gate = Promise.withResolvers<void>();
		MADE.gate = gate.promise;
		MADE.making.length = 0;
		const made = refusal(store.make({ kind: Seeded.name, name: "s", workspace: pi, input: {}, by: BY }, context));
		await eventually(
			() => MADE.making.length,
			(n) => n === 1,
		);
		// Reloaded with the same declaration: its new hooks are registered while `making` waits.
		await w.reload(SPACES_PLUGIN, context);
		await until(hooks!, (table) => table.get(Seeded.name)?.value !== before, context);
		gate.resolve();
		assert.equal(await made, "invalid makeRefused");
	});

	it("lets another plugin's reload pass: a workspace kind registered beside it, a kind evolved beside it", async () => {
		await reopen([{ name: OTHER_PLUGIN, facet: otherFacetOf(false) }]);
		for (const change of ["member", "kind"] as const) {
			const gate = Promise.withResolvers<void>();
			MADE.gate = gate.promise;
			MADE.making.length = 0;
			const asked = { name: "s", workspace: pi, input: {}, by: BY };
			const made =
				change === "kind"
					? store.make({ ...asked, kind: Seeded.name }, context)
					: store.makeWorkspace({ ...asked, kind: TestSession.name }, context);
			await eventually(
				() => MADE.making.length,
				(n) => n === 1,
			);
			// Registered while `making` waits.
			if (change === "member") {
				await w.reload(OTHER_PLUGIN, context, otherFacetOf(true));
				await until(members!, (table) => table.has(Other.name), context);
			} else {
				const board = hooks!.value.get(Board.name)?.value;
				await w.reload(BOARD_PLUGIN, context, boardFacetOf(Board.evolve((e) => e.renameTick("draw", "sketch"))));
				await until(hooks!, (table) => table.get(Board.name)?.value !== board, context);
			}
			gate.resolve();
			assert.ok(await made, change);
		}
	});

	it("refuses a make into a workspace below a removed one (cut, not swept yet), from server code too", async (t) => {
		const team = await plain(pi);
		const inner = await plain(team, "Inner");
		// The removal's background sweep held (each clear refused, its job trying again later): Inner's line stays on
		// disk below Team's cut line.
		t.mock.method(console, "error", () => {});
		t.mock.method(TreeWrites.prototype, "clear", async () => {
			throw new Error("held");
		});
		await store.removeWorkspace({ workspace: team }, context);
		assert.ok(w.rows("workspaces").some((row) => row.workspace === inner));
		assert.equal(
			await refusal(store.make({ kind: Seeded.name, name: "s", workspace: inner, input: {}, by: BY }, context)),
			"invalid",
		);
	});

	it("keeps a leaf without workspaces and `madeIn` to the workspace kinds it names", async () => {
		const leaf = await store.makeWorkspace(
			{ kind: TestLeaf.name, name: "l", workspace: pi, input: {}, by: BY },
			context,
		);
		const below = (parent: WorkspaceId, kind: KindName) =>
			refusal(store.makeWorkspace({ kind, name: "x", workspace: parent, input: {}, by: BY }, context));
		assert.equal(await below(leaf, Plain.name), "invalid leafHoldsNoWorkspaces");
		// `test.area` is made in a plain workspace only, never in Pi.
		assert.equal(await below(pi, TestArea.name), "invalid notMadeHere");
		const team = await plain(pi);
		await store.makeWorkspace({ kind: TestArea.name, name: "a", workspace: team, input: {}, by: BY }, context);
	});

	it("runs no `deleted` for a refused make whose kind has no `making`: nothing was prepared", async (t) => {
		const deleted: string[] = [];
		const Once = testNames.thing("once", {
			version: 1,
			stacking: "nearest",
			ticks: { use: { label: { namespace: "test", key: "use", params: [] } } },
		});
		const facet = defineFacet((host) =>
			thingServer(host, Once, { implement: () => ({}), deleted: async (thing) => void deleted.push(thing) }),
		);
		const at = await world(context, [{ name: "test-once", facet }]);
		t.after(() => at.close(context));
		const things = await at.host.get(ThingsStore, {}, context);
		const root = (await things.workspaces.children.page({ parent: NO_PARENT }, 1, context)).items[0]!.workspace;
		const one = () => things.make({ kind: Once.name, name: "o", workspace: root, input: {}, by: BY }, context);
		// Two racing makes of a one-per-workspace kind: the second is refused at its commit.
		const settled = await Promise.allSettled([one(), one()]);
		assert.deepEqual(settled.map(({ status }) => status).sort(), ["fulfilled", "rejected"]);
		await eventually(
			() => at.runs("@earendil-works/p4-things.retire"),
			(count) => count === 0,
		);
		assert.deepEqual(deleted, []);
	});

	it("allows one thing of a nearest-stacking kind per workspace: two racing makes make one", async () => {
		const team = await plain(pi);
		const one = () => store.make({ kind: Defaults.name, name: "d", workspace: team, input: {}, by: BY }, context);
		const settled = await Promise.allSettled([one(), one()]);
		assert.deepEqual(settled.map(({ status }) => status).sort(), ["fulfilled", "rejected"]);
		const links = w.rows("links").filter((row) => row.workspace === team && row.kind === Defaults.name);
		assert.equal(links.length, 1);
	});
});

describe("a workspace kind's make", () => {
	it("writes `making`'s answer in the commit, puts its agent party in, and starts no `made` job", async (t) => {
		const committed = t.mock.method(PendingMakesRun.prototype, "commit");
		const team = await plain(pi);
		const ada = await store.createPerson({ name: "Ada", madeBy: BY }, context);
		const by: Source = { kind: "person", person: ada };
		const session = await store.makeWorkspace(
			{ kind: TestSession.name, name: "S", workspace: team, input: {}, by },
			context,
		);
		const [line] = (await store.workspaces.one.page({ workspace: session }, 1, context)).items;
		assert.equal(line?.showsThings, false);
		assert.equal(line?.view, "test.view");
		const parties = w.rows("workspace-members").filter((row) => row.workspace === session);
		assert.deepEqual(
			parties.map((row) => JSON.parse(String(row.party))).sort((a, b) => (a.kind < b.kind ? -1 : 1)),
			[
				{ kind: "agent", session },
				{ kind: "person", person: ada },
			],
		);
		// A workspace kind without a `made` hook starts no job after the commit, and its make stores no input.
		assert.equal(committed.mock.callCount(), 0);
		assert.deepEqual(store.madePending.value, []);
		// The maker is put in as its own source; the session's agent with the member's plugin as its source, so nothing
		// of the maker's takes it out of its session.
		const sources = new Map(
			parties.map((row) => [JSON.parse(String(row.party)).kind, JSON.parse(String(row.source)).kind]),
		);
		assert.deepEqual([sources.get("person"), sources.get("agent")], ["person", "plugin"]);
	});

	it("subtracts the default ticks `without` names, and nothing else", async () => {
		const team = await plain(pi);
		const seeded = await store.make(
			{ kind: Seeded.name, name: "s", workspace: team, input: {}, by: BY, without: { everyone: ["use"] } },
			context,
		);
		const ticks = w.rows("ticks").filter((row) => row.thing === seeded);
		assert.deepEqual(
			ticks.map((row) => JSON.parse(String(row.party)).kind),
			["agents"],
		);
	});
});

describe("the jobs of a make", () => {
	it("are started only for a phase its kind has a hook for: none, `making` only, `made` only, both", async (t) => {
		const begun = t.mock.method(PendingMakesRun.prototype, "begin");
		const committed = t.mock.method(PendingMakesRun.prototype, "commit");
		/** The jobs one make started: the `making` job, the `made` job. */
		const jobsOf = async (make: () => Promise<unknown>) => {
			const [before, after] = [begun.mock.callCount(), committed.mock.callCount()];
			await make();
			return [begun.mock.callCount() - before, committed.mock.callCount() - after];
		};
		const asked = (kind: KindName) => ({ kind, name: "x", workspace: pi, input: {}, by: BY });
		const inPi = (kind: KindName) => () => store.make(asked(kind), context);
		const workspaceInPi = (kind: KindName) => () => store.makeWorkspace(asked(kind), context);
		// A plain workspace has no hook: no job, no record to write or clear.
		assert.deepEqual(await jobsOf(workspaceInPi(Plain.name)), [0, 0]);
		// The leaf has a `making` only.
		assert.deepEqual(await jobsOf(workspaceInPi(TestLeaf.name)), [1, 0]);
		// The seeded kind has both; the board a `making` only.
		assert.deepEqual(await jobsOf(inPi(Seeded.name)), [1, 1]);
		assert.deepEqual(await jobsOf(inPi(Board.name)), [1, 0]);
		// A kind with a `made` only.
		const Later = testNames.thing("later", {
			version: 1,
			makers: "anyone",
			ticks: { use: { label: { namespace: "test", key: "use", params: [] } } },
		});
		const ran: string[] = [];
		await reopen([
			{
				name: "test-later",
				facet: defineFacet((host) =>
					thingServer(host, Later, { implement: () => ({}), made: async ({ thing }) => void ran.push(thing) }),
				),
			},
		]);
		await until(hooks!, (table) => table.has(Later.name), context);
		assert.deepEqual(await jobsOf(inPi(Later.name)), [0, 1]);
		await eventually(
			() => ran.length,
			(n) => n === 1,
		);
	});
});

describe("things a workspace is made with", () => {
	/** A world with the fixed things' fixtures, `FIXED` reset; answers a person, Ada, as a source. */
	async function fixedWorld(): Promise<Source> {
		await reopen([FIXED_FACET]);
		resetFixed();
		await until(members!, (table) => table.has(TestRoom.name), context);
		return { kind: "person", person: await store.createPerson({ name: "Ada", madeBy: BY }, context) };
	}

	/** A room named `name` made in `parent` by `by` (`shared: false`: privately). */
	const room = (parent: WorkspaceId, by: Source, shared?: boolean, name = "Room") =>
		store.makeWorkspace(
			{ kind: TestRoom.name, name, workspace: parent, input: shared === undefined ? {} : { shared }, by },
			context,
		);

	/** The things of kind `kind` on disk. */
	const thingsOf = (kind: KindName) => w.rows("things").filter((row) => row.kind === kind);

	it("are made in their workspace's make commit, each kind's `making` before it and its `made` after it", async (t) => {
		const ada = await fixedWorld();
		// What each commit the World follows brings: new lines, things and links.
		const commits: { lines: string[]; things: ThingId[]; links: string[] }[] = [];
		const apply = World.prototype.apply;
		t.mock.method(World.prototype, "apply", function (this: World, commit: Parameters<World["apply"]>[0]) {
			const added = <T>(changes: readonly { before: T | undefined; after: T | undefined }[]) =>
				changes.flatMap(({ before, after }) => (before === undefined && after !== undefined ? [after] : []));
			commits.push({
				lines: added(commit.changes(this.c.workspaces)).map(({ workspace }) => workspace),
				things: added(commit.changes(this.c.things)).map(({ thing }) => thing),
				links: added(commit.changes(this.c.links)).map(({ workspace, thing }) => `${workspace} ${thing}`),
			});
			return apply.call(this, commit);
		});
		const made = await room(pi, ada);
		const fixture = String(thingsOf(Fixture.name)[0]?.thing);
		// One commit: the room's line, its fixed thing and the thing's one link; no World value holds one without the
		// other.
		assert.deepEqual(
			commits.filter(({ lines, things }) => lines.length > 0 || things.length > 0),
			[{ lines: [made], things: [fixture], links: [`${made} ${fixture}`] }],
		);
		const row = thingsOf(Fixture.name)[0];
		assert.deepEqual([row?.name, row?.fixed, row?.linkCount, JSON.parse(String(row?.madeBy))], ["Agent", 1, 1, ada]);
		// Its kind's default ticks at its link, and its maker's rows.
		const ticks = w
			.rows("ticks")
			.filter((tick) => tick.thing === fixture)
			.map((tick) => `${JSON.parse(String(tick.party)).kind} ${tick.tick}`)
			.sort();
		assert.deepEqual(ticks, ["agents use", "everyone use", "person use"]);
		// The room's `making`, then the fixture's; the fixture's `made` after the commit, in the room.
		assert.deepEqual(FIXED.making, [made, fixture]);
		await eventually(
			() => FIXED.made,
			(ran) => ran.join() === `${fixture} ${made}`,
		);
	});

	it("refuses an unregistered kind, two of one kind and an input its kind refuses: nothing written, the room's `deleted` run", async () => {
		const ada = await fixedWorld();
		const refused = [
			[{ kind: { kind: "thing", name: ids.kind("test.nowhere") }, name: "x", input: {}, fixed: true }],
			[
				{ kind: Fixture, name: "a", input: {}, fixed: true },
				{ kind: Fixture, name: "b", input: {}, fixed: false },
			],
			[{ kind: Fixture, name: "a", input: { text: 1 }, fixed: true }],
		] as const;
		for (const things of refused) {
			FIXED.things = things;
			assert.equal(await refusal(room(pi, ada)), "invalid");
		}
		assert.deepEqual(
			[w.rows("workspaces").filter((line) => line.kind === TestRoom.name), thingsOf(Fixture.name)],
			[[], []],
		);
		// Only the rooms' `making` started (none of a fixed thing's): their `deleted` run.
		assert.equal(FIXED.making.length, 3);
		await eventually(
			() => [...FIXED.deleted].sort(),
			(deleted) => deleted.join() === [...FIXED.making].sort().join(),
		);
	});

	it("a commit refused after the parts' `making` runs every started part's `deleted`, the fixed thing's too", async () => {
		const ada = await fixedWorld();
		const team = await plain(pi);
		const gate = Promise.withResolvers<void>();
		FIXED.fixtureGate = gate.promise;
		const made = refusal(room(team, ada));
		await eventually(
			() => FIXED.making.length,
			(n) => n === 2,
		);
		await store.removeWorkspace({ workspace: team }, context);
		gate.resolve();
		assert.match(await made, /^invalid/);
		await eventually(
			() => [...FIXED.deleted].sort(),
			(deleted) => deleted.join() === [...FIXED.making].sort().join(),
		);
		assert.deepEqual(thingsOf(Fixture.name), []);
	});

	it("a fixed thing's kind's plugin reloaded during its `making` refuses the make; nothing is retried", async () => {
		const ada = await fixedWorld();
		// The fixed thing's kind of another plugin than the room's: only its registration changes.
		FIXED.things = [{ kind: Seeded, name: "Seed", input: {}, fixed: true }];
		const before = hooks!.value.get(Seeded.name)?.value;
		const gate = Promise.withResolvers<void>();
		MADE.gate = gate.promise;
		const made = refusal(room(pi, ada));
		await eventually(
			() => MADE.making.length,
			(n) => n === 1,
		);
		await w.reload(SPACES_PLUGIN, context);
		await until(hooks!, (table) => table.get(Seeded.name)?.value !== before, context);
		gate.resolve();
		assert.equal(await made, "invalid makeRefused");
		// Both started parts' `deleted`: the room's, and the seeded thing's.
		await eventually(
			() => [FIXED.deleted.length, MADE.deleted.length],
			(counts) => counts.join() === "1,1",
		);
		assert.deepEqual([thingsOf(Seeded.name), store.madePending.value], [[], []]);
	});

	it("a make keeps the registrations of both fixed kinds checked before the first hook", async () => {
		const ada = await fixedWorld();
		// Two fixed kinds; the second's plugin reloads (same code, same schema) while the first's `making` waits.
		FIXED.things = [
			{ kind: Fixture, name: "First", input: {}, fixed: true },
			{ kind: Seeded, name: "Second", input: {}, fixed: true },
		];
		const before = hooks!.value.get(Seeded.name)?.value;
		const gate = Promise.withResolvers<void>();
		FIXED.fixtureGate = gate.promise;
		const made = refusal(room(pi, ada));
		await eventually(
			() => FIXED.making.length,
			(n) => n === 2,
		);
		await w.reload(SPACES_PLUGIN, context);
		await until(hooks!, (table) => table.get(Seeded.name)?.value !== before, context);
		gate.resolve();
		assert.equal(await made, "invalid makeRefused");
		// The second part's `making` never started, so it has no `deleted`; the room's and the first's run.
		await eventually(
			() => [...FIXED.deleted].sort().join(),
			(deleted) => deleted === [...FIXED.making].sort().join(),
		);
		assert.deepEqual([MADE.making, MADE.deleted], [[], []]);
	});

	it("the kind of the requested workspace is captured before waiting for its offer", async () => {
		await fixedWorld();
		const kinds = await w.host.registry(WorkspaceKinds, context);
		const before = hooks!.value.get(TestRoom.name)?.value;
		// A store whose offer read waits for a reload of the room's plugin (same code): the make must keep to the
		// registration it checked the input by, and start no `making`.
		const reloading: MakeStore = {
			kinds: () => new Map(),
			workspaceKinds: () => kinds.value,
			hooks: () => hooks!.value,
			makes: async () => {
				await w.reload(FIXED_PLUGIN, context);
				await until(hooks!, (table) => table.get(TestRoom.name)?.value !== before, context);
				return [TestRoom.name];
			},
			write: async () => {
				throw new Error("reached the commit");
			},
			offered: async () => {
				throw new Error("reached the model check");
			},
			tree: undefined as never,
			pending: { begin: async () => {}, settled: () => {}, undo: async () => {} } as unknown as PendingMakesRun,
		};
		const caller = { kind: "person", person: ids.person("p") } as const;
		const asked = {
			makes: "workspace",
			kind: TestRoom.name,
			workspace: pi,
			name: "r",
			input: {},
			by: caller,
			caller,
		} as const;
		const made = w.host.root((ctx) => makeFrom(reloading, asked, ctx), context);
		assert.equal(await refusal(made), "invalid makeRefused");
		assert.deepEqual(FIXED.making, []);
	});

	it("a starter thing (`fixed: false`) is made in the workspace's commit, then an ordinary thing: moved, linked, unlinked", async () => {
		const ada = await fixedWorld();
		const team = await plain(pi);
		const studio = await store.makeWorkspace(
			{ kind: TestStudio.name, name: "Studio", workspace: team, input: {}, by: ada },
			context,
		);
		const row = thingsOf(Badge.name)[0];
		const starter = String(row?.thing);
		assert.deepEqual([row?.name, row?.fixed, JSON.parse(String(row?.madeBy))], ["Starter", 0, ada]);
		/** Where the starter is linked, on disk. */
		const linkedIn = () =>
			w
				.rows("links")
				.filter((link) => link.thing === starter)
				.map((link) => String(link.workspace))
				.sort();
		assert.deepEqual(linkedIn(), [studio]);
		// No fixed refusal: it moves up to Team, is linked into the studio again, and its Team link goes.
		await store.move({ workspace: team, from: studio, thing: ids.thing(starter) }, context);
		assert.deepEqual(linkedIn(), [team]);
		await store.link({ workspace: studio, thing: ids.thing(starter) }, context);
		assert.deepEqual(linkedIn(), [studio, team].sort());
		assert.deepEqual(await store.unlink({ workspace: team, thing: ids.thing(starter) }, context), {
			kind: "removed",
		});
		assert.deepEqual(linkedIn(), [studio]);
	});

	// Astra, ERNDL-1408 round 1.
	it("a fixed and a starter thing keep their own default ticks and link rules; the removal keeps a starter linked elsewhere", async () => {
		const ann = await fixedWorld();
		FIXED.things = [
			{ kind: Badge, name: "Fixed", input: {}, fixed: true },
			{ kind: Fixture, name: "Starter", input: { text: "part" }, without: { everyone: "all" }, fixed: false },
		];
		const made = await room(pi, ann);
		const starter = String(thingsOf(Fixture.name)[0]?.thing);
		const fixed = String(thingsOf(Badge.name)[0]?.thing);
		/** `thing`'s tick rows on disk, as `<party kind> <tick>`. */
		const ticks = (thing: ThingId) =>
			w
				.rows("ticks")
				.filter((tick) => tick.thing === thing)
				.map((tick) => `${JSON.parse(String(tick.party)).kind} ${tick.tick}`)
				.sort();
		assert.deepEqual(ticks(ids.thing(starter)), ["agents use", "person use"]);
		assert.deepEqual(ticks(ids.thing(fixed)), ["everyone use", "person use"]);
		await store.link({ workspace: pi, thing: ids.thing(starter) }, context);
		assert.equal(
			await refusal(store.link({ workspace: pi, thing: ids.thing(fixed) }, context)),
			"invalid fixedHereOnly",
		);
		await store.removeWorkspace({ workspace: made }, context);
		await eventually(
			() => w.runs("@earendil-works/p4-things.remove"),
			(n) => n === 0,
		);
		assert.deepEqual(thingsOf(Badge.name), []);
		assert.deepEqual(
			w
				.rows("links")
				.filter((link) => link.thing === starter)
				.map((link) => link.workspace),
			[pi],
		);
	});

	it("only a workspace kind's `making` names them: the wire's makes take no `fixed`", async () => {
		const team = await plain(pi);
		const ada = await person("Ada", team);
		await make(team, ada.party, MAKE_ANY);
		await holding(ada.principal, team, async (ref, ctx) => {
			await until(ref.state, () => ref.makeWorkspace !== undefined, within("Make", ctx));
			const fixed = [{ kind: Seeded.name, name: "s", input: {} }];
			const asked = { kind: Plain.name, name: "p", input: {}, fixed } as Parameters<
				NonNullable<typeof ref.makeWorkspace>
			>[0];
			assert.match(await refusal(ref.makeWorkspace!(asked, ctx)), /^invalid/);
			assert.match(await refusal(ref.makeThing!({ ...asked, kind: Seeded.name }, ctx)), /^invalid/);
			// The same calls without `fixed` are made: the field alone is refused.
			const { fixed: _, ...plainAsk } = asked as typeof asked & { fixed: unknown };
			assert.ok((await ref.makeWorkspace!(plainAsk, ctx)).workspace);
			assert.ok((await ref.makeThing!({ ...plainAsk, kind: Seeded.name }, ctx)).thing);
		});
	});

	it("a private make is one commit: Leo, present in Team, never sees the room or its fixed thing", async (t) => {
		const ada = await fixedWorld();
		const team = await plain(pi);
		const leo = await person("Leo", team);
		const leoKey = callerKeyOf({ kind: "person", person: leo.person });
		// What Team gives Leo, live, its first value and every change kept (server code's view of his answers there).
		const gives = await w.host.get(Gives, { workspace: team, callerKey: leoKey }, context);
		t.after(() => gives.release());
		const given: string[][] = [Object.keys(gives.answers.value)];
		(await gives.answers.watch(context)).start(async (call) => {
			if (call.kind === "value") given.push(Object.keys(call.value));
		});
		let secret = "";
		let fixture = "";
		await w.host.root(
			async (ctx) => {
				const held = await ctx.get(Workspace, { workspace: team });
				const seen: string[][] = [];
				(await held.children.watch(ctx)).start(async (call) => {
					if (call.kind === "value") seen.push(call.value.rows.map(({ workspace }) => workspace));
				});
				secret = await room(team, ada, false, "Secret");
				fixture = String(thingsOf(Fixture.name)[0]?.thing);
				// What the secret room gives Leo: nothing, from its first value on.
				const inSecret = await w.host.get(Gives, { workspace: ids.workspace(secret), callerKey: leoKey }, context);
				t.after(() => inSecret.release());
				assert.deepEqual(inSecret.answers.value, {});
				const [line] = (await store.workspaces.one.page({ workspace: ids.workspace(secret) }, 1, context)).items;
				assert.equal(line?.showsPeople, false);
				// Neither the room's own rows nor its fixed thing's give Everyone anything.
				const everyone = w
					.rows("ticks")
					.filter(
						(tick) => (tick.thing === secret || tick.thing === fixture) && tick.party === '{"kind":"everyone"}',
					);
				assert.deepEqual(everyone, []);
				assert.equal(
					await store.answerOf(
						{ workspace: ids.workspace(secret), thing: ids.thing(fixture), callerKey: leoKey },
						context,
					),
					null,
				);
				// A shared room made after it shows: every value Leo's list held, through both commits, lacks the secret
				// one, and the shared one was seen.
				const shared = await room(team, ada);
				await until(held.children, (value) => value.rows.length === 1, within("the shared room", ctx));
				assert.ok(
					seen.every((idList) => !idList.includes(secret)),
					JSON.stringify(seen),
				);
				assert.ok(seen.some((idList) => idList.includes(shared)));
			},
			context,
			{ principal: leo.principal },
		);
		// Nothing Team gave Leo ever named the secret room or its fixed thing; he can't hold the room at all.
		assert.ok(
			given.every((keys) => !keys.includes(secret) && !keys.includes(fixture)),
			JSON.stringify(given),
		);
		await assert.rejects(holding(leo.principal, ids.workspace(secret), async () => {}));
	});
});
