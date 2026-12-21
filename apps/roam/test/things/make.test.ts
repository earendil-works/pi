// The make path (`make.ts`, target §4, §8): a make over the wire (`Workspace.makeThing`) is made only for a kind the
// caller's `makes` offers at its commit, so Make withheld while `making` awaits refuses it; the input is checked on the
// server and the wire passes no maker, grants or fixed things; the commit is refused (after `making`, whose `deleted`
// then runs) when the parent went, when the kind's registration changed (removed, or its plugin reloaded) and by the
// tree's rules (a leaf holds no workspaces, one `override` thing per workspace: two racing makes make one); a workspace
// kind's `making` answers `private`, `showsThings` and its Opens with, written in the commit (no `made` job without a
// `made` hook). Things a workspace is made with (target §8): made in its own make commit,
// each kind's `making` before it, `made` after it, every started part's `deleted` after a refused commit; an
// unregistered kind and two of one kind refused with nothing written; a starter thing (`fixed: false`) an ordinary
// thing after it; a private make in one commit; the workspace kind's requirements. A make's `making` job only where a
// make that doesn't stand has something to clear: an area's make is one commit with none, a workspace kind
// with `making` and `deleted` is written down and its `deleted` runs after a refused commit. A made thing's or
// workspace's id is a UUIDv7: ids sort in the order they were made.

import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it, type TestContext } from "node:test";
import {
	type Ctx,
	callerKeyOf,
	BACKGROUND_CONTEXT as context,
	contribute,
	defineFacet,
	isChordError,
	type KindName,
	mayMake,
	type NativeWatchable,
	obj,
	type Party,
	type PersonId,
	type PiRoamPrincipal,
	plugin,
	type Reference,
	type Role,
	type Source,
	str,
	type TableItem,
	type ThingId,
	until,
	Workspace,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { Gives, thingServer, workspaceServer } from "@earendil-works/pi-roam/v1/server";
import { ids, within } from "@earendil-works/pi-roam/v1/testing";
import { type KindHook, KindHooks, ThingsStore, WorkspaceKinds } from "../../src/things/contract.server.ts";
import { type MakeStore, make as makeFrom } from "../../src/things/make.ts";
import { PendingMakesRun } from "../../src/things/pending-makes.ts";
import { thingsPlugin } from "../../src/things/plugin.ts";
import { NO_PARENT } from "../../src/things/tables.ts";
import { TreeWrites } from "../../src/things/tree.ts";
import { defineWorkspace, type WorkspaceKindInfo } from "../../src/things/workspace.ts";
import { World } from "../../src/things/world.ts";
import { eventually } from "../until.ts";
import {
	Badge,
	BOARD_PATH,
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

const BY: Source = { kind: "plugin", plugin: ids.plugin("test.maker") };

/** A workspace kind another plugin installs (nothing else), and that plugin. */
const Other = testNames.workspace("other", { leaf: true, input: obj({}) });
const OTHER_PLUGIN = ids.plugin("roam-test-other");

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

/** A workspace under `parent`, made by server code. */
const plain = (parent: WorkspaceId, name = "Team") =>
	store.makeWorkspace({ kind: TestArea.name, workspace: parent, name, input: {}, by: BY }, context);

/** A person put into `workspace`: their principal and party. */
async function person(
	name: string,
	workspace: WorkspaceId,
): Promise<{ principal: PiRoamPrincipal; party: Party; person: PersonId }> {
	const id = await store.createPerson({ name, madeBy: BY }, context);
	const party: Party = { kind: "person", person: id };
	await store.setRole({ workspace, party, role: "editor", source: BY, by: BY }, context);
	return { principal: { kind: "person", person: id, name }, party, person: id };
}

/** Sets `party`'s row at `workspace` to `role` (the test kinds are made at Editor). */
const rung = (workspace: WorkspaceId, party: Party, role: Role) =>
	store.setRole({ workspace, party, role, source: BY, by: BY }, context);

/** Runs `fn` as `principal` holding `workspace`'s `Workspace`. */
function holding<T>(
	principal: PiRoamPrincipal,
	workspace: WorkspaceId,
	fn: (ref: Reference<typeof Workspace>, ctx: Ctx<PiRoamPrincipal>) => Promise<T>,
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

/** A UUIDv7's text: version 7, variant 10. */
const UUID_V7 = /^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

describe("the ids a make gives", () => {
	it("are UUIDv7s: workspaces and things made one after another sort in the order they were made", async () => {
		const made: string[] = [];
		for (const name of ["a", "b", "c"]) {
			made.push(await plain(pi, name));
			made.push(await store.make({ kind: Seeded.name, name, workspace: pi, input: {}, by: BY }, context));
		}
		for (const id of made) assert.match(id, UUID_V7);
		assert.deepEqual([...made].sort(), made);
	});
});

describe("a make over the wire", () => {
	it("makes only what `makes` offers, as its caller (the maker's rows), with `makeThing` granted while it offers anything", async () => {
		const team = await plain(pi);
		const ada = await person("Ada", team);
		await rung(team, ada.party, "viewer");
		await holding(ada.principal, team, async (ref, ctx) => {
			assert.deepEqual(ref.makes!.value, []);
			assert.equal(ref.makeThing, undefined);
			await rung(team, ada.party, "editor");
			await until(ref.state, () => ref.makeThing !== undefined, within("Make", ctx));
			assert.ok(mayMake(ref.makes!.value, Seeded));
			const { thing } = await ref.makeThing!({ kind: Seeded.name, name: "Seed", input: { text: "a" } }, ctx);
			const [row] = (await store.things.one.page({ thing }, 1, context)).items;
			assert.deepEqual(row?.madeBy, { kind: "person", person: ada.party.kind === "person" ? ada.party.person : "" });
			assert.deepEqual(
				// The tools kind declares no make: only its plugin makes one.
				await refusal(ref.makeThing!({ kind: ids.kind("test.tools"), name: "b", input: {} }, ctx)),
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
		await rung(team, ada.party, "viewer");
		const caller = { kind: "person", person: ada.person } as const;
		// Offered nothing (a Viewer): refused before the pending row and `making`, naming why (the rung it needs).
		MADE.making.length = 0;
		const asked = { kind: Seeded.name, name: "s", workspace: team, input: {}, by: caller, caller };
		assert.equal(await refusal(store.make(asked, context)), "forbidden needsEditor");
		assert.deepEqual([MADE.making, store.madePending.value], [[], []]);
		// Offered: why not is asked before `making` (no list of what may be made), the offer once in the commit.
		await rung(team, ada.party, "editor");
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
		assert.deepEqual([atMaking, w.count(thingsPlugin.id("world-makes")) - before], [0, 1]);
	});

	it("is refused at the commit when Make went while `making` waited, and `deleted` clears what it prepared", async () => {
		const team = await plain(pi);
		const ada = await person("Ada", team);
		// An Editor, lowered to Viewer while the make runs: the commit checks the kind's make as the caller then (asked
		// as the store's checked write, as `Workspace.makeThing` asks it).
		const gate = Promise.withResolvers<void>();
		MADE.gate = gate.promise;
		const caller = ada.party.kind === "person" ? ada.party : undefined;
		const made = refusal(
			store.make({ kind: Seeded.name, name: "Seed", workspace: team, input: {}, by: caller!, caller }, context),
		);
		await eventually(
			() => MADE.making.length,
			(n) => n === 1,
		);
		await rung(team, ada.party, "viewer");
		gate.resolve();
		assert.equal(await made, "forbidden mayNotMake");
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
	 * Makes a world with plugin `roam-test-changing` serving `facet`; answers it, its store, its root and the hooks
	 * registry.
	 */
	async function changing(t: TestContext, facet: ReturnType<typeof defineFacet>) {
		const plugin = "roam-test-changing";
		const at = await world(context, [{ name: plugin, facet }]);
		t.after(() => at.close(context));
		const things = await at.host.get(ThingsStore, {}, context);
		const root = (await things.workspaces.children.page({ parent: NO_PARENT }, 1, context)).items[0]!.workspace;
		const hooks = await at.host.registry(KindHooks, context);
		return { at, plugin, things, root, hooks };
	}

	it("refuses, at its commit, a server make whose workspace kind was withdrawn after it was staged: no line", async (t) => {
		const Kind = testNames.workspace("changing", { leaf: true, make: { atLeast: "editor" }, input: obj({}) });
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
		const base = { leaf: true, make: { atLeast: "editor", for: "people" } } as const;
		const Old = testNames.workspace("changing", { ...base, input: obj({ old: str() }) });
		const New = defineWorkspace(Old.name, { ...base, input: obj({ current: str() }) });
		let observed: unknown;
		const { at, plugin, things, root, hooks } = await changing(
			t,
			defineFacet((host) => workspaceServer(host, Old, {})),
		);
		const ada = await things.createPerson({ name: "Ada", madeBy: BY }, context);
		const party = { kind: "person", person: ada } as const;
		await things.setRole({ workspace: root, party, role: "editor", source: BY, by: BY }, context);
		// Another write holds the store's line (paused in its body), so the make's write, asked once its offer was read,
		// waits for its turn until the kind's plugin was reloaded with another input and a `making`.
		const holding = Promise.withResolvers<void>();
		const resume = Promise.withResolvers<void>();
		const setOpensWith = TreeWrites.prototype.setOpensWith;
		t.mock.method(
			TreeWrites.prototype,
			"setOpensWith",
			async function (this: TreeWrites, ...args: Parameters<typeof setOpensWith>) {
				holding.resolve();
				await resume.promise;
				return setOpensWith.apply(this, args);
			},
		);
		const held = things.setOpensWith({ workspace: root, opensWith: null }, context);
		await holding.promise;
		const offered = Promise.withResolvers<void>();
		const makeRefusalNow = World.prototype.makeRefusalNow;
		t.mock.method(
			World.prototype,
			"makeRefusalNow",
			function (this: World, ...args: Parameters<typeof makeRefusalNow>) {
				offered.resolve();
				return makeRefusalNow.apply(this, args);
			},
		);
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
			await until(hooks, (table) => table.get(Old.name)?.value.makingWorkspace !== undefined, context);
		} finally {
			resume.resolve();
		}
		await held;
		await assert.rejects(making, /test.changing changed while it was made/);
		assert.equal(observed, undefined);
	});

	it("starts no withdrawn `making` after the pending make was written, and runs no `deleted`", async (t) => {
		const Kind = testNames.workspace("changing", { leaf: true, input: obj({}) });
		let oldCalls = 0;
		let newDeletes = 0;
		let oldDeletes = 0;
		// With a `deleted`, so its make is written down before its `making`.
		const { at, plugin, things, root, hooks } = await changing(
			t,
			defineFacet((host) =>
				workspaceServer(host, Kind, {
					making: async () => void oldCalls++,
					deleted: async () => void oldDeletes++,
				}),
			),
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
			// The new code is in once the kind's hooks have no `making`.
			await until(hooks, (table) => table.get(Kind.name)?.value.makingWorkspace === undefined, context);
		} finally {
			resume.resolve();
		}
		await assert.rejects(making, /changed while it was made/);
		await eventually(
			() => at.runs("pi.things.retire"),
			(count) => count === 0,
		);
		assert.deepEqual({ oldCalls, oldDeletes, newDeletes }, { oldCalls: 0, oldDeletes: 0, newDeletes: 0 });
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
				await w.reload(BOARD_PATH, context, boardFacetOf(Board.evolve((e) => e.renameTick("draw", "sketch"))));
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

	it("keeps a leaf without workspaces; a workspace that holds them takes any workspace kind", async () => {
		const leaf = await store.makeWorkspace(
			{ kind: TestLeaf.name, name: "l", workspace: pi, input: {}, by: BY },
			context,
		);
		const below = (parent: WorkspaceId, kind: KindName) =>
			refusal(store.makeWorkspace({ kind, name: "x", workspace: parent, input: {}, by: BY }, context));
		assert.equal(await below(leaf, TestArea.name), "invalid leafHoldsNoWorkspaces");
		await store.makeWorkspace({ kind: TestArea.name, name: "a", workspace: pi, input: {}, by: BY }, context);
	});

	it("runs no `deleted` for a refused make whose kind has no `making`: nothing was prepared", async (t) => {
		const deleted: string[] = [];
		const Once = testNames.thing("once", {
			version: 1,
			override: true,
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
			() => at.runs("pi.things.retire"),
			(count) => count === 0,
		);
		assert.deepEqual(deleted, []);
	});

	it("allows one thing of an override kind per workspace: two racing makes make one", async () => {
		const team = await plain(pi);
		const one = () => store.make({ kind: Defaults.name, name: "d", workspace: team, input: {}, by: BY }, context);
		const settled = await Promise.allSettled([one(), one()]);
		assert.deepEqual(settled.map(({ status }) => status).sort(), ["fulfilled", "rejected"]);
		const links = w.rows("places").filter((row) => row.workspace === team && row.kind === Defaults.name);
		assert.equal(links.length, 1);
	});
});

describe("a workspace kind's make", () => {
	it("writes `making`'s answer in the commit, its own agents' row and the maker's, and starts no `made` job", async (t) => {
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
		assert.deepEqual(line?.opensWith, { kind: "view", view: "test.view" });
		// The system's rows in the make's commit: the maker's Admin row, the session's own agents' Editor row.
		const rows = w
			.rows("roles")
			.filter((row) => row.at === session)
			.map((row) => [JSON.parse(String(row.party)), row.role, JSON.parse(String(row.source))])
			.sort((a, b) => (a[0].kind < b[0].kind ? -1 : 1));
		assert.deepEqual(rows, [
			[{ kind: "agent", session }, "editor", { kind: "system", as: "own-agents" }],
			[{ kind: "person", person: ada }, "admin", { kind: "system", as: "maker" }],
		]);
		// A workspace kind without a `made` hook starts no job after the commit, and its make stores no input.
		assert.equal(committed.mock.callCount(), 0);
		assert.deepEqual(store.madePending.value, []);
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
		// An area's `making` only computes its answer (Private, from its input): no job, nothing to clear.
		assert.deepEqual(await jobsOf(workspaceInPi(TestArea.name)), [0, 0]);
		// The leaf has a `making` only and no `deleted`: nothing to clear either.
		assert.deepEqual(await jobsOf(workspaceInPi(TestLeaf.name)), [0, 0]);
		// A workspace kind with `making` and `deleted` is written down.
		assert.deepEqual(await jobsOf(workspaceInPi(TestSession.name)), [1, 0]);
		// The seeded kind has both; the board a `making` (a thing's is always written down: it may write secrets).
		assert.deepEqual(await jobsOf(inPi(Seeded.name)), [1, 1]);
		assert.deepEqual(await jobsOf(inPi(Board.name)), [1, 0]);
		// A kind with a `made` only.
		const Later = testNames.thing("later", {
			version: 1,
			make: { atLeast: "editor" },
			ticks: { use: { label: { namespace: "test", key: "use", params: [] } } },
		});
		// A thing kind with a `making` only: written down all the same (its `making` may write secrets, which the
		// retirement of a make that doesn't stand clears).
		const Prepared = testNames.thing("prepared", {
			version: 1,
			make: { atLeast: "editor" },
			ticks: { use: { label: { namespace: "test", key: "use", params: [] } } },
		});
		const ran: string[] = [];
		await reopen([
			{
				name: "test-later",
				facet: defineFacet((host) => {
					thingServer(host, Later, { implement: () => ({}), made: async ({ thing }) => void ran.push(thing) });
					thingServer(host, Prepared, { implement: () => ({}), making: async () => {} });
				}),
			},
		]);
		await until(hooks!, (table) => table.has(Later.name) && table.has(Prepared.name), context);
		assert.deepEqual(await jobsOf(inPi(Later.name)), [0, 1]);
		assert.deepEqual(await jobsOf(inPi(Prepared.name)), [1, 0]);
		await eventually(
			() => ran.length,
			(n) => n === 1,
		);
	});
});

describe("a make's making job", () => {
	it("an area's make is one commit: no making job is written down", async (t) => {
		// `begin` is the making job's own commit, the one a make writes besides its commit.
		const begun = t.mock.method(PendingMakesRun.prototype, "begin");
		const made = await store.makeWorkspace(
			{ kind: TestArea.name, workspace: pi, name: "Private", input: { private: true }, by: BY },
			context,
		);
		assert.equal(begun.mock.callCount(), 0);
		assert.equal(w.runs("pi.things.making"), 0);
		const [line] = (await store.workspaces.one.page({ workspace: made }, 1, context)).items;
		assert.equal(line?.private, true, "`making`'s answer written in the make's commit");
	});

	it("a workspace kind with `making` and `deleted` is written down, and a refused commit runs its `deleted`", async (t) => {
		const begun = t.mock.method(PendingMakesRun.prototype, "begin");
		const team = await plain(pi);
		const gate = Promise.withResolvers<void>();
		MADE.gate = gate.promise;
		const made = refusal(
			store.makeWorkspace({ kind: TestSession.name, name: "S", workspace: team, input: {}, by: BY }, context),
		);
		await eventually(
			() => MADE.making.length,
			(n) => n === 1,
		);
		assert.equal(begun.mock.callCount(), 1, "written down before its `making`");
		// The parent goes while `making` waits: the commit is refused.
		await store.removeWorkspace({ workspace: team }, context);
		gate.resolve();
		assert.match(await made, /^invalid/);
		await eventually(
			() => MADE.deleted,
			(deleted) => deleted.join() === MADE.making.join(),
		);
		await eventually(
			() => w.runs("pi.things.making"),
			(n) => n === 0,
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
				links: added(commit.changes(this.c.places)).map(({ workspace, thing }) => `${workspace} ${thing}`),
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
		assert.deepEqual([row?.name, row?.fixed, JSON.parse(String(row?.madeBy))], ["Agent", 1, ada]);
		// Its maker's Admin row on it, the system's.
		const rows = w
			.rows("roles")
			.filter((one) => one.at === fixture)
			.map((one) => `${JSON.parse(String(one.party)).kind} ${one.role}`);
		assert.deepEqual(rows, ["person admin"]);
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
			makeRefusal: async () => {
				await w.reload(FIXED_PLUGIN, context);
				await until(hooks!, (table) => table.get(TestRoom.name)?.value !== before, context);
				return undefined;
			},
			write: async () => {
				throw new Error("reached the commit");
			},
			refuseWrite: () => {},
			configCurrent: () => {
				throw new Error("reached a kept make's fence");
			},
			policy: () => {
				throw new Error("reached device policy's judgement");
			},
			asServer: async () => {
				throw new Error("reached a check");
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

	it("a starter thing (`fixed: false`) is made in the workspace's commit, then an ordinary thing: moved, removed", async () => {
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
				.rows("places")
				.filter((link) => link.thing === starter)
				.map((link) => String(link.workspace))
				.sort();
		assert.deepEqual(linkedIn(), [studio]);
		// No fixed refusal: it moves up to Team and back, and is removed (deleted) there.
		await store.move({ workspace: team, from: studio, thing: ids.thing(starter) }, context);
		assert.deepEqual(linkedIn(), [team]);
		await store.move({ workspace: studio, from: team, thing: ids.thing(starter) }, context);
		assert.deepEqual(linkedIn(), [studio]);
		await store.remove({ workspace: studio, thing: ids.thing(starter) }, context);
		assert.deepEqual(linkedIn(), []);
	});

	it("only a workspace kind's `making` names them: the wire's makes take no `fixed`", async () => {
		const team = await plain(pi);
		const ada = await person("Ada", team);
		await holding(ada.principal, team, async (ref, ctx) => {
			await until(ref.state, () => ref.makeWorkspace !== undefined, within("Make", ctx));
			const fixed = [{ kind: Seeded.name, name: "s", input: {} }];
			const asked = { kind: TestArea.name, name: "p", input: {}, fixed } as Parameters<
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
				// Made Private in its make's commit: Leo's row from above stops there.
				assert.equal(line?.private, true);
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
