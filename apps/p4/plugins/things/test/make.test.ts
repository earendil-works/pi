// The make path (`make.ts`, target §4, §8): a make over the wire (`Workspace.makeThing`) is made only for a pair the
// caller's `makes` offers at its commit, so Make withheld while `making` awaits refuses it; the input is checked on the
// server and the wire passes no maker, grants, seed or fix; the commit is refused (after `making`, whose `deleted` then
// runs) when the parent went, when the family member's registration changed (removed, or its plugin reloaded) and by
// the tree's rules (a leaf holds no workspaces, `madeIn`, one nearest-stacking thing per workspace: two racing makes
// make one); a workspace member's `making` answers its resolved input (what `made` gets), `showsThings` and its view,
// written in the commit; `agent: true` puts its named agent party in, which a maker's cleanup leaves; `without` only
// subtracts default ticks.

import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import {
	type Ctx,
	BACKGROUND_CONTEXT as context,
	contribute,
	defineFacet,
	isChordError,
	type NativeWatchable,
	nul,
	obj,
	opt,
	type P4Principal,
	type Reference,
	str,
	type TableItem,
	until,
} from "@earendil-works/p4/v1";
import { eventually, within } from "../../../test/until.ts";
import { type ThingHook, ThingHooks, ThingsStore } from "../contract.server.ts";
import type { Party, Source } from "../contract.ts";
import { defineThingFamily, FamilyMemberRegistries, type FamilyMembersTable, familyMemberParts } from "../family.ts";
import { defineThing } from "../kind.ts";
import { MAKE_ANY, makeTick } from "../makes.ts";
import { PendingMakesRun } from "../pending-makes.ts";
import { thingFamilyMemberServer, thingServer } from "../thing-server.ts";
import { TreeWrites } from "../tree.ts";
import { Plain, Workspace, WorkspaceKind } from "../workspace.ts";
import {
	BOARD_PLUGIN,
	Board,
	boardFacetOf,
	Defaults,
	MADE,
	Seeded,
	SPACES_PLUGIN,
	spacesFacet,
	spacesFacetOf,
	TestArea,
	TestLeaf,
	TestSession,
} from "./kinds.ts";
import { type World, world } from "./world.ts";

const BY: Source = { kind: "plugin", plugin: "test" };

/** A workspace family member another plugin installs (nothing else), and that plugin. */
const Other = WorkspaceKind.familyMember("test.other", { version: 1, leaf: true, makers: "plugin", input: obj({}) });
const OTHER_PLUGIN = "p4-test-other";

/** The registries the probe plugin follows: the kinds' hooks and the server's family members. */
let hooks: NativeWatchable<ReadonlyMap<string, TableItem<ThingHook>>> | undefined;
let members: NativeWatchable<FamilyMembersTable> | undefined;

/** A plugin that only follows the registries (see `hooks`, `members`): a test waits there for a reload's effect. */
const PROBE = {
	name: "test-probe",
	facet: defineFacet((host) =>
		contribute(host, "test.probe", (self) => {
			hooks = self.registry(ThingHooks);
			members = self.registry(FamilyMemberRegistries.server);
		}),
	),
};

/** The other plugin's facet: `Other` installed, or nothing. */
const otherFacetOf = (installed: boolean) =>
	defineFacet((host) => {
		if (installed) thingFamilyMemberServer(host, Other, {});
	});

let w: World;
let store: Reference<typeof ThingsStore>;
let pi: string;

beforeEach(async () => {
	w = await world(context);
	store = await w.host.get(ThingsStore, {}, context);
	pi = (await store.workspaces.children.page({ parent: "" }, 1, context)).items[0]!.workspace;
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
	pi = (await store.workspaces.children.page({ parent: "" }, 1, context)).items[0]!.workspace;
}

/** A plain workspace under `parent`, made by server code. */
const plain = (parent: string, name = "Team") =>
	store.make(
		{ kind: WorkspaceKind.name, familyMember: Plain.name, workspace: parent, name, input: {}, by: BY },
		context,
	);

/** A person put into `workspace`: their principal and party. */
async function person(name: string, workspace: string): Promise<{ principal: P4Principal; party: Party }> {
	const id = await store.createPerson({ name, madeBy: BY }, context);
	const party: Party = { kind: "person", person: id };
	await store.putParty({ workspace, party, source: BY }, context);
	return { principal: { kind: "person", id, name }, party };
}

/** Gives (or withholds, `gives: false`) `party` the Make tick `tick` at workspace `workspace` itself. */
const make = (workspace: string, party: Party, tick: string, gives = true) =>
	store.setTicks({ source: BY, ticks: [{ workspace, thing: workspace, party, tick, gives }] }, context);

/** Runs `fn` as `principal` holding `workspace`'s `Workspace`. */
function holding<T>(
	principal: P4Principal,
	workspace: string,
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
			assert.deepEqual(ref.makes.value, []);
			assert.equal(ref.makeThing, undefined);
			await make(team, ada.party, makeTick(Seeded));
			await until(ref.state, () => ref.makeThing !== undefined, within("Make", ctx));
			assert.deepEqual(ref.makes.value, [{ kind: Seeded.name, familyMembers: "all" }]);
			const { thing } = await ref.makeThing!({ kind: Seeded.name, name: "Seed", input: { text: "a" } }, ctx);
			const [row] = (await store.things.one.page({ thing }, 1, context)).items;
			assert.deepEqual(row?.madeBy, { kind: "person", person: ada.party.kind === "person" ? ada.party.person : "" });
			assert.deepEqual(
				await refusal(ref.makeThing!({ kind: "test.board", name: "b", input: {} }, ctx)),
				"forbidden mayNotMake",
			);
			// The input is checked on the server; the wire names no maker, grants, seed or fix.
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
		const caller = { kind: "person", person: ada.party.kind === "person" ? ada.party.person : "" } as const;
		// Offered nothing: refused before the pending row and `making`.
		MADE.making.length = 0;
		const asked = { kind: Seeded.name, name: "s", workspace: team, input: {}, by: caller, caller };
		assert.equal(await refusal(store.make(asked, context)), "forbidden mayNotMake");
		assert.deepEqual([MADE.making, store.madePending.value], [[], []]);
		// Offered: the offer is asked once before `making` and once more in the commit.
		await make(team, ada.party, makeTick(Seeded));
		const gate = Promise.withResolvers<void>();
		MADE.gate = gate.promise;
		const before = w.count("things.access.makes");
		// Made under a context of the host's (its telemetry): the offer is counted on the context that asks it.
		const made = w.host.root((ctx) => store.make(asked, ctx), context);
		await eventually(
			() => MADE.making.length,
			(n) => n === 1,
		);
		const atMaking = w.count("things.access.makes") - before;
		gate.resolve();
		await made;
		assert.deepEqual([atMaking, w.count("things.access.makes") - before], [1, 2]);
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

	it("refuses a make whose family member was removed, or its plugin reloaded, while `making` waited", async () => {
		const without = spacesFacetOf({ session: false });
		await reopen([]);
		/** The session member's registry entry now (`undefined`: not installed). */
		const entry = () => members!.value.get(WorkspaceKind.name)?.get(TestSession.name)?.value;
		await until(members!, () => entry() !== undefined, context);
		for (const change of ["reload", "remove"] as const) {
			MADE.making.length = 0;
			const gate = Promise.withResolvers<void>();
			MADE.gate = gate.promise;
			const made = refusal(
				store.make(
					{
						kind: WorkspaceKind.name,
						familyMember: TestSession.name,
						name: "s",
						workspace: pi,
						input: {},
						by: BY,
					},
					context,
				),
			);
			await eventually(
				() => MADE.making.length,
				(n) => n === 1,
			);
			// Reloaded or removed while `making` waits: the registry changes before the commit.
			const before = entry();
			await w.reload(SPACES_PLUGIN, context, change === "reload" ? undefined : without);
			await until(members!, () => entry() !== before, context);
			gate.resolve();
			assert.equal(await made, "invalid makeRefused", change);
			// Back as it was, its new registration in place before the next make starts.
			const changed = entry();
			await w.reload(SPACES_PLUGIN, context, spacesFacet);
			await until(members!, () => entry() !== changed && entry() !== undefined, context);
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

	it("lets another plugin's reload pass: a member registered beside it, a kind evolved beside it", async () => {
		await reopen([{ name: OTHER_PLUGIN, facet: otherFacetOf(false) }]);
		for (const change of ["member", "kind"] as const) {
			const gate = Promise.withResolvers<void>();
			MADE.gate = gate.promise;
			MADE.making.length = 0;
			const fields =
				change === "kind" ? { kind: Seeded.name } : { kind: WorkspaceKind.name, familyMember: TestSession.name };
			const made = store.make({ ...fields, name: "s", workspace: pi, input: {}, by: BY }, context);
			await eventually(
				() => MADE.making.length,
				(n) => n === 1,
			);
			// Registered while `making` waits.
			if (change === "member") {
				await w.reload(OTHER_PLUGIN, context, otherFacetOf(true));
				await until(members!, (table) => table.get(WorkspaceKind.name)?.has(Other.name) === true, context);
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

	it("starts no part's `making` after its registration changed: a member uninstalled during the family's `making`", async () => {
		const Kit = defineThingFamily("test.kit", {
			version: 1,
			ticks: { use: { label: { namespace: "test", key: "use", params: [] } } },
			familyMembers: familyMemberParts<{ server: object; worker: object; page: object }>(),
		});
		const Part = Kit.familyMember("test.kit-part", { version: 1, makers: "plugin", config: obj({}), input: obj({}) });
		const gate = Promise.withResolvers<void>();
		const entered = Promise.withResolvers<void>();
		const prepared: string[] = [];
		const kitFacet = defineFacet((host) =>
			thingServer(host, Kit, {
				implement: () => ({}),
				making: async () => {
					entered.resolve();
					await gate.promise;
				},
			}),
		);
		const partFacetOf = (installed: boolean) =>
			defineFacet((host) => {
				if (installed) {
					thingFamilyMemberServer(host, Part, {
						making: async ({ thing }) => void prepared.push(`making ${thing}`),
						deleted: async (thing) => void prepared.push(`deleted ${thing}`),
					});
				}
			});
		await reopen([
			{ name: "test-kit", facet: kitFacet },
			{ name: "test-kit-part", facet: partFacetOf(true) },
		]);
		await until(members!, (table) => table.get(Kit.name)?.has(Part.name) === true, context);
		const made = refusal(
			store.make({ kind: Kit.name, familyMember: Part.name, name: "k", workspace: pi, input: {}, by: BY }, context),
		);
		await entered.promise;
		await w.reload("test-kit-part", context, partFacetOf(false));
		await until(members!, (table) => table.get(Kit.name)?.has(Part.name) !== true, context);
		gate.resolve();
		assert.equal(await made, "invalid makeRefused");
		// The member's `making` never started (its plugin had gone), so nothing of it is left to clear.
		assert.deepEqual(prepared, []);
	});

	it("keeps a leaf without workspaces and `madeIn` to the members it names", async () => {
		const leaf = await store.make(
			{ kind: WorkspaceKind.name, familyMember: TestLeaf.name, name: "l", workspace: pi, input: {}, by: BY },
			context,
		);
		const below = (parent: string, familyMember: string) =>
			refusal(
				store.make(
					{ kind: WorkspaceKind.name, familyMember, name: "x", workspace: parent, input: {}, by: BY },
					context,
				),
			);
		assert.equal(await below(leaf, Plain.name), "invalid leafHoldsNoWorkspaces");
		// `test.area` is made in a plain workspace only, never in Pi.
		assert.equal(await below(pi, TestArea.name), "invalid notMadeHere");
		const team = await plain(pi);
		await store.make(
			{ kind: WorkspaceKind.name, familyMember: TestArea.name, name: "a", workspace: team, input: {}, by: BY },
			context,
		);
	});

	it("allows one thing of a nearest-stacking kind per workspace: two racing makes make one", async () => {
		const team = await plain(pi);
		const one = () => store.make({ kind: Defaults.name, name: "d", workspace: team, input: {}, by: BY }, context);
		const settled = await Promise.allSettled([one(), one()]);
		assert.deepEqual(settled.map(({ status }) => status).sort(), ["fulfilled", "rejected"]);
		const links = w.rows("links").filter((row) => row.workspace === team && row.of === Defaults.name);
		assert.equal(links.length, 1);
	});
});

describe("a workspace family member's make", () => {
	it("hands `made` a resolution of `null` as `null`", async () => {
		const Nothing = WorkspaceKind.familyMember("test.nothing", {
			version: 1,
			leaf: true,
			makers: "people",
			input: obj({}),
			resolved: nul(),
		});
		const seen: unknown[] = [];
		const facet = defineFacet((host) =>
			thingFamilyMemberServer(host, Nothing, {
				making: async () => ({ input: null }),
				made: async ({ input }) => void seen.push(input),
			}),
		);
		await reopen([{ name: "test-nothing", facet }]);
		await until(members!, (table) => table.get(WorkspaceKind.name)?.has(Nothing.name) === true, context);
		await store.make(
			{ kind: WorkspaceKind.name, familyMember: Nothing.name, name: "n", workspace: pi, input: {}, by: BY },
			context,
		);
		await eventually(
			() => seen,
			(inputs) => inputs.length === 1,
		);
		assert.deepEqual(seen, [null]);
	});

	it("refuses a resolved input `making` didn't answer unless the input fits it: `made` gets what the type says", async () => {
		const Folder = obj({ folder: str() });
		const Resolving = WorkspaceKind.familyMember("test.resolving", {
			version: 1,
			leaf: true,
			makers: "people",
			input: obj({ folder: opt(str()) }),
			resolved: Folder,
		});
		const seen: string[] = [];
		const facetOf = (answer: "none" | "void" | "resolves") =>
			defineFacet((host) =>
				thingFamilyMemberServer(host, Resolving, {
					...(answer === "none"
						? {}
						: { making: async () => (answer === "void" ? undefined : { input: { folder: "/work" } }) }),
					made: async ({ input }) => void seen.push(input.folder),
				}),
			);
		await reopen([{ name: "test-resolving", facet: facetOf("none") }]);
		const at = (input: { folder?: string }) =>
			store.make(
				{ kind: WorkspaceKind.name, familyMember: Resolving.name, name: "r", workspace: pi, input, by: BY },
				context,
			);
		assert.equal(await refusal(at({})), "invalid");
		// The input itself fits the resolved schema: it stands as the resolved input.
		await at({ folder: "/given" });
		/** Reloads the member's plugin answering `answer`, and waits until its new part is registered. */
		const answering = async (answer: "void" | "resolves") => {
			const entry = () => members!.value.get(WorkspaceKind.name)?.get(Resolving.name)?.value;
			const before = entry();
			await w.reload("test-resolving", context, facetOf(answer));
			await until(members!, () => entry() !== before, context);
		};
		await answering("void");
		assert.equal(await refusal(at({})), "invalid");
		await answering("resolves");
		await at({});
		await eventually(
			() => [...seen].sort(),
			(folders) => folders.join() === "/given,/work",
		);
	});

	it("writes `making`'s answer in the commit, puts its agent party in, and hands `made` the resolved input", async () => {
		const team = await plain(pi);
		const ada = await store.createPerson({ name: "Ada", madeBy: BY }, context);
		const by: Source = { kind: "person", person: ada };
		const session = await store.make(
			{ kind: WorkspaceKind.name, familyMember: TestSession.name, name: "S", workspace: team, input: {}, by },
			context,
		);
		const [line] = (await store.workspaces.one.page({ workspace: session }, 1, context)).items;
		assert.equal(line?.showsThings, false);
		assert.equal((await store.things.one.page({ thing: session }, 1, context)).items[0]?.view, "test.view");
		const parties = w.rows("workspace-members").filter((row) => row.workspace === session);
		assert.deepEqual(
			parties.map((row) => JSON.parse(String(row.party))).sort((a, b) => (a.kind < b.kind ? -1 : 1)),
			[
				{ kind: "agent", session },
				{ kind: "person", person: ada },
			],
		);
		// The resolved input (`shared` filled in by `making`) reaches `made`; then the pending make goes.
		await eventually(
			() => MADE.made,
			(made) => made.join() === `${session} true`,
		);
		await eventually(
			() => store.madePending.value.length,
			(n) => n === 0,
		);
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
	it("are started only for a phase a part has a hook for: none, `making` only, `made` only, both", async (t) => {
		const begun = t.mock.method(PendingMakesRun.prototype, "begin");
		const committed = t.mock.method(PendingMakesRun.prototype, "commit");
		/** The jobs one make started: the `making` job, the `made` job. */
		const jobsOf = async (make: () => Promise<unknown>) => {
			const [before, after] = [begun.mock.callCount(), committed.mock.callCount()];
			await make();
			return [begun.mock.callCount() - before, committed.mock.callCount() - after];
		};
		const inPi = (kind: string, familyMember?: string) => () =>
			store.make(
				{
					kind,
					...(familyMember === undefined ? {} : { familyMember }),
					name: "x",
					workspace: pi,
					input: {},
					by: BY,
				},
				context,
			);
		// A plain workspace has no hook: no job, no record to write or clear.
		assert.deepEqual(await jobsOf(inPi(WorkspaceKind.name, Plain.name)), [0, 0]);
		// The leaf's member has a `making` only.
		assert.deepEqual(await jobsOf(inPi(WorkspaceKind.name, TestLeaf.name)), [1, 0]);
		// The seeded kind has both.
		assert.deepEqual(await jobsOf(inPi(Seeded.name)), [1, 1]);
		// A kind with a `made` only.
		const Later = defineThing("test.later", {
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
