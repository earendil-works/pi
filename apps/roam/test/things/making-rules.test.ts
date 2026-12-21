// What may be made where (the making spec's section 2 table, ERNDL-1503 step 2's rows; design B1, B2): `makes` offers a
// kind when the caller's rung there reaches its `make.atLeast` for their party kind and `make.for` covers them; a
// session's agents only kinds giving agents a tick; never a kind without `make` (only its plugin makes it), a workspace
// kind in a leaf, nor there a kind that only shapes workspaces made below (`appliesOnlyBelow`, session defaults:
// refused at the commit for server code too, for the things a new leaf is made with and for a move into a leaf), an
// `override` kind with one living here; a make `makes` doesn't offer is refused before anything is written,
// `forbidden`, its message naming why; a fixed thing stays (`fixedStays`); an additive kind (instructions' shape) is
// any number per place. Each row: kind, caller and rung, in `makes`, and what a make (or a removal) answers. Rows 12,
// 13 and 25 are step 4's (26, a private project and session: `coding/test/project.test.ts`,
// `sessions/test/session.test.ts`); a kind installed later (row 14) is `workspace-object.test.ts`'s ("follows a
// workspace kind registered and removed"); hiding (rows 21-23) here, as in `roles-world.test.ts`; 13b: an override
// thing hidden at a place hides its kind from above there and below (no fallback to Pi's), also in a store opened
// again; one shown there by its own switch applies.

import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import {
	type Ctx,
	callerKeyOf,
	BACKGROUND_CONTEXT as context,
	defineFacet,
	type KindName,
	mayMake,
	NO_KIND,
	type Party,
	type PersonId,
	type PiRoamPrincipal,
	type PluginFacet,
	plugin,
	type Reference,
	type Role,
	type Source,
	sessionOf,
	type ThingId,
	ThingsList,
	until,
	Workspace,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { Gives, thingServer } from "@earendil-works/pi-roam/v1/server";
import { ids, within } from "@earendil-works/pi-roam/v1/testing";
import { ThingsStore, WorkspaceKinds } from "../../src/things/contract.server.ts";
import { partyKey } from "../../src/things/contract.ts";
import { NO_PARENT } from "../../src/things/tables.ts";
import {
	Board,
	Defaults,
	FIXED,
	FIXED_FACET,
	Guide,
	Login,
	resetFixed,
	TestArea,
	TestCrew,
	TestRoom,
	TestSession,
	Tools,
} from "./kinds.ts";
import { type World, world, worldWithEngine } from "./world.ts";

const testNames = plugin("test");
const label = (key: string) => ({ namespace: "test", key, params: [] });

/** A thread: made by a Participant (people and agents). */
const Thread = testNames.thing("thread", {
	version: 1,
	make: { atLeast: "participant" },
	ticks: { read: { label: label("read"), atLeast: "viewer" } },
});

/** A poster: made by an Editor, people's ticks only (agents get none, so they don't make it). */
const Poster = testNames.thing("poster", {
	version: 1,
	make: { atLeast: "editor" },
	ticks: { read: { label: label("read"), for: "people", atLeast: "viewer" } },
});

/**
 * Coding tools' shape (rows 12, 13): seeded in Pi (fixed there), `override`, made by people at Editor and agents at
 * Admin (Override here), read at Viewer.
 */
const Switches = testNames.thing("switches", {
	version: 1,
	override: true,
	seed: { name: "Switches", input: {} },
	make: { atLeast: { people: "editor", agents: "admin" } },
	ticks: { read: { label: label("read"), atLeast: "viewer" } },
});

/**
 * Session defaults' shape: `override`, made as Switches are, its things only shaping workspaces made below the place
 * they live in (`appliesOnlyBelow`).
 */
const Preset = testNames.thing("preset", {
	version: 1,
	override: true,
	appliesOnlyBelow: true,
	make: { atLeast: { people: "editor", agents: "admin" } },
	ticks: { read: { label: label("read"), atLeast: "viewer" } },
});

/** The making table's own kinds' plugin. */
const MAKING: PluginFacet<PiRoamPrincipal> = {
	name: "test-making",
	facet: defineFacet((host) => {
		thingServer(host, Thread, { implement: () => ({}) });
		thingServer(host, Poster, { implement: () => ({}) });
		thingServer(host, Switches, { implement: () => ({}) });
		thingServer(host, Preset, { implement: () => ({}) });
	}),
};

const BY: Source = { kind: "plugin", plugin: ids.plugin("test.maker") };

let w: World;
let store: Reference<typeof ThingsStore>;
let pi: WorkspaceId;
/** Pi › P (an area) › S (a session, its agents Editor there), and Kim. */
let p: WorkspaceId;
let s: WorkspaceId;
let kim: {
	readonly principal: PiRoamPrincipal;
	readonly party: Party;
	readonly caller: { kind: "person"; person: PersonId };
};

beforeEach(async () => {
	({ w } = await worldWithEngine(context, [MAKING, FIXED_FACET]));
	store = await w.host.get(ThingsStore, {}, context);
	await until(await w.host.registry(WorkspaceKinds, context), (kinds) => kinds.has(TestCrew.name), context);
	pi = (await store.workspaces.children.page({ parent: NO_PARENT }, 1, context)).items[0]!.workspace;
	p = await store.makeWorkspace({ kind: TestArea.name, workspace: pi, name: "P", input: {}, by: BY }, context);
	s = await store.makeWorkspace({ kind: TestSession.name, workspace: p, name: "S", input: {}, by: BY }, context);
	const person = await store.createPerson({ name: "Kim", madeBy: BY }, context);
	kim = {
		principal: { kind: "person", person, name: "Kim" },
		party: { kind: "person", person },
		caller: { kind: "person", person },
	};
});

afterEach(() => w.close(context));

const AGENTS = (): PiRoamPrincipal => ({ kind: "worker", session: sessionOf(s) });

const role = (workspace: WorkspaceId, party: Party, given: Role) =>
	store.setRole({ workspace, party, role: given, source: BY, by: BY }, context);

/** What `principal` may make at `workspace`, and the refusal (code and message key, or "made") of making `kind` there. */
function attempt(
	principal: PiRoamPrincipal,
	workspace: WorkspaceId,
	kind: KindName,
	thing = true,
): Promise<{ readonly offered: boolean; readonly made: string }> {
	return w.host.root(
		async (ctx: Ctx<PiRoamPrincipal>) => {
			const ref = await ctx.get(Workspace, { workspace }, { readyTimeout: 500 });
			await until(ref.makes!, (makes) => makes !== undefined, within("makes", ctx));
			const offered = mayMake(ref.makes!.value, { name: kind });
			const making = ref.makeThing ?? ref.makeWorkspace;
			if (making === undefined) return { offered, made: "no make method" };
			const call = thing
				? ref.makeThing?.({ kind, name: "x", input: {} }, ctx)
				: ref.makeWorkspace?.({ kind, name: "x", input: {} }, ctx);
			try {
				await call;
				return { offered, made: "made" };
			} catch (error) {
				const refusal = error as {
					readonly code?: string;
					readonly details?: { readonly message?: { readonly key?: string } };
				};
				return { offered, made: `${refusal.code} ${refusal.details?.message?.key}` };
			}
		},
		context,
		{ principal },
	);
}

describe("the making table (step 2's rows)", () => {
	it("1, 2: a board by an Editor (the maker Admin of it), not by a Participant (needs Editor)", async () => {
		await role(p, kim.party, "editor");
		assert.deepEqual(await attempt(kim.principal, p, Board.name), { offered: true, made: "made" });
		const made = (await store.places.here.page({ workspace: p }, 10, context)).items[0]!.thing;
		const rows = (await store.roles.at.page({ at: made }, 10, context)).items;
		assert.deepEqual(
			rows.map((row) => [partyKey(row.party), row.role, row.source]),
			[[partyKey(kim.party), "admin", { kind: "system", as: "maker" }]],
		);
		await role(p, kim.party, "participant");
		assert.deepEqual(await attempt(kim.principal, p, Board.name), {
			offered: false,
			made: "forbidden needsEditor",
		});
	});

	it("3: a thread by a Participant", async () => {
		await role(p, kim.party, "participant");
		assert.deepEqual(await attempt(kim.principal, p, Thread.name), { offered: true, made: "made" });
	});

	it("4, 5: a login by a person at Editor; never by the session's agents (people only)", async () => {
		await role(p, kim.party, "editor");
		assert.deepEqual(await attempt(kim.principal, p, Login.name), { offered: true, made: "made" });
		assert.deepEqual(await attempt(AGENTS(), s, Login.name), { offered: false, made: "forbidden makePeopleOnly" });
	});

	it("6, 7, 8: Defaults (override) by an Editor where none lives; one here: no second; agents need Admin", async () => {
		await role(p, kim.party, "editor");
		await store.make({ kind: Defaults.name, workspace: pi, name: "Pi's", input: {}, by: BY }, context);
		assert.deepEqual(await attempt(kim.principal, p, Defaults.name), { offered: true, made: "made" });
		assert.deepEqual(await attempt(kim.principal, p, Defaults.name), {
			offered: false,
			made: "forbidden oneHere",
		});
		assert.deepEqual(await attempt(AGENTS(), s, Defaults.name), { offered: false, made: "forbidden needsAdmin" });
		await role(s, { kind: "agent", session: sessionOf(s) }, "admin");
		assert.deepEqual(await attempt(AGENTS(), s, Defaults.name), { offered: true, made: "made" });
	});

	it("9: a kind with no `make` never (only its plugin makes it), the owner neither", async () => {
		const owner = await store.machineOwner({}, context);
		assert.deepEqual(await attempt({ kind: "person", person: owner.person, name: owner.name }, pi, Tools.name), {
			offered: false,
			made: "forbidden mayNotMake",
		});
	});

	it("10, 11: no workspace kind in a leaf (a session holds no workspaces); one where workspaces are", async () => {
		await role(p, kim.party, "editor");
		assert.deepEqual(await attempt(kim.principal, s, TestArea.name, false), {
			offered: false,
			made: "forbidden leafHoldsNoWorkspaces",
		});
		assert.deepEqual(await attempt(kim.principal, p, TestArea.name, false), { offered: true, made: "made" });
	});

	it("a kind that only shapes workspaces made below: never in a session (people, agents, server code); above it, yes", async () => {
		await role(p, kim.party, "editor");
		await role(s, { kind: "agent", session: sessionOf(s) }, "admin");
		// Their rungs reach its make: the session holding no workspaces is the reason.
		assert.deepEqual(await attempt(kim.principal, s, Preset.name), {
			offered: false,
			made: "forbidden appliesOnlyBelow",
		});
		assert.deepEqual(await attempt(AGENTS(), s, Preset.name), { offered: false, made: "forbidden appliesOnlyBelow" });
		// The commit's own check (the tree's rule), for server code too, which `makes` never asks.
		await assert.rejects(
			store.make({ kind: Preset.name, workspace: s, name: "x", input: {}, by: BY }, context),
			(error: { readonly code?: string; readonly details?: { readonly message?: { readonly key?: string } } }) => {
				assert.deepEqual([error.code, error.details?.message?.key], ["invalid", "appliesOnlyBelow"]);
				return true;
			},
			"server code's make in a session is refused at the commit",
		);
		assert.deepEqual(await attempt(kim.principal, p, Preset.name), { offered: true, made: "made" });
	});

	// Astra's review: the rule held for a make in a session, not for a session made with one, nor for a move into one.
	for (const fixed of [true, false]) {
		it(`a kind that only shapes workspaces made below: a leaf is never made with one (${fixed ? "fixed" : "a starter"})`, async () => {
			FIXED.things = [{ kind: Preset, name: "Preset", input: {}, fixed }];
			try {
				await assert.rejects(
					store.makeWorkspace({ kind: TestRoom.name, workspace: p, name: "Room", input: {}, by: BY }, context),
					(error: {
						readonly code?: string;
						readonly details?: { readonly message?: { readonly key?: string } };
					}) => {
						assert.deepEqual([error.code, error.details?.message?.key], ["invalid", "appliesOnlyBelow"]);
						return true;
					},
					"a room made with a preset is refused",
				);
				const below = (await store.workspaces.children.page({ parent: p }, 10, context)).items;
				assert.deepEqual(
					below.map(({ workspace }) => workspace),
					[s],
					"no room made",
				);
			} finally {
				resetFixed();
			}
		});
	}

	it("a kind that only shapes workspaces made below: never moved into a session; into a place holding workspaces, yes", async () => {
		const preset = await store.make({ kind: Preset.name, workspace: p, name: "Preset", input: {}, by: BY }, context);
		await assert.rejects(
			store.move({ workspace: s, from: p, thing: preset }, context),
			(error: { readonly code?: string; readonly details?: { readonly message?: { readonly key?: string } } }) => {
				assert.deepEqual([error.code, error.details?.message?.key], ["invalid", "appliesOnlyBelow"]);
				return true;
			},
			"a preset moved into a session is refused",
		);
		const q = await store.makeWorkspace({ kind: TestArea.name, workspace: p, name: "Q", input: {}, by: BY }, context);
		await store.move({ workspace: q, from: p, thing: preset }, context);
		assert.equal((await store.places.one.page({ thing: preset }, 1, context)).items[0]?.workspace, q);
	});

	it("15: a kind giving agents no tick, never by agents, though their rung reaches its make", async () => {
		assert.deepEqual(await attempt(AGENTS(), s, Poster.name), { offered: false, made: "forbidden makeAgentsNoUse" });
		assert.deepEqual(await attempt(AGENTS(), s, Thread.name), { offered: true, made: "made" });
	});

	it("18: a fixed thing stays: removing or moving it is refused (`fixedStays`)", async () => {
		const owner = await store.machineOwner({}, context);
		const crew = await store.makeWorkspace(
			{ kind: TestCrew.name, workspace: pi, name: "Crew", input: {}, by: BY },
			context,
		);
		const [fixture] = (await store.places.here.page({ workspace: crew }, 1, context)).items;
		const caller = { kind: "person", person: owner.person } as const;
		for (const write of [
			() => store.remove({ workspace: crew, thing: fixture!.thing, caller }, context),
			() => store.move({ workspace: p, from: crew, thing: fixture!.thing, caller }, context),
		]) {
			await assert.rejects(
				write(),
				(error: { readonly details?: { readonly message?: { readonly key?: string } } }) => {
					assert.equal(error.details?.message?.key, "fixedStays");
					return true;
				},
			);
		}
	});

	it("21-23: a quiet place hides every thing from above, override kinds' too; its own stay; a shown override applies", async () => {
		const owner = await store.machineOwner({}, context);
		const asOwner: PiRoamPrincipal = { kind: "person", person: owner.person, name: owner.name };
		const notes = await store.make({ kind: Board.name, workspace: p, name: "Notes", input: {}, by: BY }, context);
		const pisDefaults = await store.make(
			{ kind: Defaults.name, workspace: pi, name: "Pi's", input: {}, by: BY },
			context,
		);
		await store.make({ kind: Tools.name, workspace: pi, name: "Coding tools", input: {}, by: BY }, context);
		const quiet = await store.makeWorkspace(
			{ kind: TestCrew.name, workspace: p, name: "Quiet", input: {}, by: BY },
			context,
		);
		const [fixture] = (await store.places.here.page({ workspace: quiet }, 1, context)).items;
		await store.setDefaults({ workspace: quiet, showsThings: false }, context);
		/** The owner's things at the quiet place: shown ones in the list's order (nearest last), and hidden ones. */
		const things = () =>
			w.host.root(
				async (ctx: Ctx<PiRoamPrincipal>) => {
					const ref = await ctx.get(
						ThingsList,
						{ workspace: quiet, kind: NO_KIND, from: "" },
						{ readyTimeout: 500 },
					);
					(await ref.list.watch(ctx)).start(async () => {});
					await until(ref.list, (list) => list !== undefined, within("the list", ctx));
					// The seeded switches (rows 12, 13) aside: this row is about the kinds above.
					const rows = ref.list.value.rows.filter(({ kind }) => kind !== Switches.name);
					return {
						shown: rows.filter(({ hidden }) => !hidden).map(({ thing }) => thing),
						hidden: rows
							.filter(({ hidden }) => hidden)
							.map(({ thing }) => thing)
							.sort(),
						defaults: rows
							.filter(({ kind, hidden }) => kind === Defaults.name && !hidden)
							.map(({ thing }) => thing),
					};
				},
				context,
				{ principal: asOwner },
			);
		assert.deepEqual(await things(), { shown: [fixture!.thing], hidden: [notes, pisDefaults].sort(), defaults: [] });
		const hide = (workspace: WorkspaceId, shown: boolean) =>
			w.host.root(
				async (ctx: Ctx<PiRoamPrincipal>) => {
					const ref = await ctx.get(Workspace, { workspace }, { readyTimeout: 500 });
					await until(ref.state, () => ref.hideThing !== undefined, within("Hide", ctx));
					return ref.hideThing!({ thing: pisDefaults, shown }, ctx).then(
						() => "done",
						(error: { readonly details?: { readonly message?: { readonly key?: string } } }) =>
							error.details?.message?.key,
					);
				},
				context,
				{ principal: asOwner },
			);
		// Shown again at the quiet place: allowed, and Pi's Defaults apply there.
		assert.equal(await hide(quiet, true), "done");
		assert.deepEqual((await things()).defaults, [pisDefaults]);
		// Its own (Override here): the nearest shown, last.
		const own = await store.make({ kind: Defaults.name, workspace: quiet, name: "Own", input: {}, by: BY }, context);
		assert.deepEqual((await things()).defaults, [pisDefaults, own], "the nearest shown, last");
		// Hiding Pi's Defaults at the place above (things-decisions 235): none from above reaches below it any more, its
		// switch at the quiet place no longer finds it; the one here stays.
		assert.equal(await hide(p, false), "done");
		assert.deepEqual((await things()).defaults, [own], "hidden above: only the one here");
	});
});

/** Makes `kind` named "New" in `workspace` as `principal` with `input`: its id, or the refusal's key. */
function makeAs(
	principal: PiRoamPrincipal,
	workspace: WorkspaceId,
	ask: { readonly kind: KindName; readonly input: unknown },
): Promise<string> {
	return w.host.root(
		async (ctx: Ctx<PiRoamPrincipal>) => {
			const ref = await ctx.get(Workspace, { workspace }, { readyTimeout: 500 });
			await until(ref.makes!, (makes) => makes !== undefined, within("makes", ctx));
			return ref.makeWorkspace!({ ...ask, name: "New" }, ctx).then(
				(made) => String(made.workspace),
				(error: { readonly details?: { readonly message?: { readonly key?: string } } }) =>
					`refused ${error.details?.message?.key}`,
			);
		},
		context,
		{ principal },
	);
}

/** The last row of `kind` Kim's things list at `workspace` shows: the one that applies there. */
async function applying(workspace: WorkspaceId, kind: KindName): Promise<ThingId | undefined> {
	return w.host.root(
		async (ctx: Ctx<PiRoamPrincipal>) => {
			const ref = await ctx.get(ThingsList, { workspace, kind, from: "" }, { readyTimeout: 500 });
			(await ref.list.watch(ctx)).start(async () => {});
			await until(ref.list, (list) => list !== undefined, within("the list", ctx));
			return ref.list.value.rows.findLast(({ hidden }) => !hidden)?.thing;
		},
		context,
		{ principal: kim.principal },
	);
}

describe("the making table (step 4's rows)", () => {
	it("12: a seeded override thing stays in Pi: removing or moving it is refused (`fixedStays`)", async () => {
		const owner = await store.machineOwner({}, context);
		const caller = { kind: "person", person: owner.person } as const;
		const seeded = await until(
			await w.host
				.get(ThingsList, { workspace: pi, kind: Switches.name, from: "here" }, context)
				.then((ref) => ref.list),
			(list) => list !== undefined && list.rows.length === 1,
			context,
		);
		const thing = seeded.rows[0]!.thing;
		for (const write of [
			() => store.remove({ workspace: pi, thing, caller }, context),
			() => store.move({ workspace: p, from: pi, thing, caller }, context),
		]) {
			await assert.rejects(
				write(),
				(error: { readonly details?: { readonly message?: { readonly key?: string } } }) => {
					assert.equal(error.details?.message?.key, "fixedStays");
					return true;
				},
			);
		}
	});

	it("13: Override here at P by an Editor: it applies at P and below; removing it brings Pi's back", async () => {
		await role(p, kim.party, "editor");
		const q = await store.makeWorkspace({ kind: TestArea.name, workspace: p, name: "Q", input: {}, by: BY }, context);
		const pis = await applying(p, Switches.name);
		assert.notEqual(pis, undefined);
		assert.equal(await applying(q, Switches.name), pis);
		assert.deepEqual(await attempt(kim.principal, p, Switches.name), { offered: true, made: "made" });
		const own = await applying(p, Switches.name);
		assert.notEqual(own, pis);
		assert.equal(await applying(q, Switches.name), own, "Q below P takes P's");
		// One here: no second (Override here isn't offered again).
		assert.deepEqual(await attempt(kim.principal, p, Switches.name), {
			offered: false,
			made: "forbidden oneHere",
		});
		await store.remove({ workspace: p, thing: own!, caller: kim.caller }, context);
		assert.equal(await applying(q, Switches.name), pis, "Pi's applies again");
	});

	// Mario, 2026-12-08 (things-decisions 235): a switch row keeps its shape; what a hidden one of an override kind
	// means is computed when the store opens, so a store with one opens as it is.
	it("13b: an override thing hidden at Q: none from above applies at Q and below, also after a restart", async (t) => {
		await role(p, kim.party, "editor");
		const q = await store.makeWorkspace({ kind: TestArea.name, workspace: p, name: "Q", input: {}, by: BY }, context);
		const below = await store.makeWorkspace(
			{ kind: TestArea.name, workspace: q, name: "Below", input: {}, by: BY },
			context,
		);
		const pis = (await applying(p, Switches.name))!;
		const own = await store.make({ kind: Switches.name, workspace: p, name: "P's", input: {}, by: BY }, context);
		await store.setSwitch({ workspace: q, item: { kind: "thing", thing: own }, shown: false }, context);
		const none = async () => [
			await applying(p, Switches.name),
			await applying(q, Switches.name),
			await applying(below, Switches.name),
		];
		assert.deepEqual(await none(), [own, undefined, undefined], "P's hidden at Q: Pi's doesn't come back");
		const first = w;
		await first.stop(context);
		w = await world(context, [MAKING, FIXED_FACET], { at: first.path });
		// The first world's directory holds the file: removed with the case, after the second closed.
		t.after(() => first.close(context));
		store = await w.host.get(ThingsStore, {}, context);
		assert.deepEqual(await none(), [own, undefined, undefined], "the same once the store opens again");
		// Pi's shown at Q by its own switch applies there and below; P's shown again is back in effect.
		await store.setSwitch({ workspace: q, item: { kind: "thing", thing: pis }, shown: true }, context);
		assert.deepEqual(await none(), [own, pis, pis]);
		await store.setSwitch({ workspace: q, item: { kind: "thing", thing: own }, shown: true }, context);
		assert.deepEqual(await none(), [own, own, own]);
	});

	it("25: a private workspace is one commit: Leo, an Editor at P, never sees it", async () => {
		await role(p, kim.party, "editor");
		const leo = await store.createPerson({ name: "Leo", madeBy: BY }, context);
		await role(p, { kind: "person", person: leo }, "editor");
		const made = ids.workspace(await makeAs(kim.principal, p, { kind: TestArea.name, input: { private: true } }));
		const [line] = (await store.workspaces.one.page({ workspace: made }, 1, context)).items;
		assert.equal(line?.private, true);
		const gives = await w.host.get(
			Gives,
			{ workspace: made, callerKey: callerKeyOf({ kind: "person", person: leo }) },
			context,
		);
		assert.deepEqual(gives.answers.value, {}, "nothing for Leo, from its first value on");
		await gives.release();
		const open = await makeAs(kim.principal, p, { kind: TestArea.name, input: {} });
		const [shared] = (await store.workspaces.one.page({ workspace: ids.workspace(open) }, 1, context)).items;
		assert.equal(shared?.private, false, "left out, it is shared");
	});
});

describe("a session's agents with a role outside it (target §11)", () => {
	const isPrivate = async () => (await store.workspaces.one.page({ workspace: s }, 1, context)).items[0]!.private;
	const agents = (): Party => ({ kind: "agent", session: sessionOf(s) });
	const thread = (workspace: WorkspaceId) =>
		store.make({ kind: Thread.name, workspace, name: "t", input: {}, by: BY }, context);
	const onThing = (workspace: WorkspaceId, thing: ThingId) =>
		store.setRole({ workspace, thing, party: agents(), role: "editor", source: BY, by: BY }, context);
	const refusal = (promise: Promise<unknown>) =>
		promise.then(
			() => "done",
			(error: { readonly details?: { readonly message?: { readonly key?: string } } }) =>
				error.details?.message?.key,
		);

	// Astra 1, roles-1503 M1, step 2 round 1: the maker row's place was read from the cache, before the make's commit.
	it("leave it shared when they make a thing in it, or get a row on a thing living there", async () => {
		assert.deepEqual(await attempt(AGENTS(), s, Thread.name), { offered: true, made: "made" });
		assert.equal(await isPrivate(), false, "a make in their own session");
		await onThing(s, await thread(s));
		assert.equal(await isPrivate(), false, "a row on a thing living there");
	});

	it("make it Private by a row on a thing living elsewhere, which stays until that row is gone", async () => {
		const elsewhere = await thread(p);
		await onThing(p, elsewhere);
		assert.equal(await isPrivate(), true);
		// Astra 8: not opened while the row stands, by anyone; once it is gone, opening is the Share holder's choice.
		assert.equal(await refusal(store.setPrivate({ workspace: s, private: false }, context)), "staysPrivate");
		await store.unsetRole({ workspace: p, thing: elsewhere, party: agents() }, context);
		assert.equal(await isPrivate(), true, "a row gone opens nothing by itself");
		assert.equal(await refusal(store.setPrivate({ workspace: s, private: false }, context)), "done");
		assert.equal(await isPrivate(), false);
	});

	// Astra, step 2's recheck: an outside row archived, the session opened, then the row restored, left it shared.
	it("make it Private again when an archive brings an outside row of theirs back", async () => {
		const q = await store.makeWorkspace({ kind: TestArea.name, workspace: p, name: "Q", input: {}, by: BY }, context);
		await store.setRole({ workspace: q, party: agents(), role: "editor", source: BY, by: BY }, context);
		assert.equal(await isPrivate(), true);
		await store.setArchived({ parent: p, workspace: q, archived: true }, context);
		assert.equal(await refusal(store.setPrivate({ workspace: s, private: false }, context)), "done");
		assert.equal(await isPrivate(), false);
		await store.setArchived({ parent: p, workspace: q, archived: false }, context);
		assert.equal(await isPrivate(), true, "the row back live: Private in the restore's commit");
		assert.equal(await refusal(store.setPrivate({ workspace: s, private: false }, context)), "staysPrivate");
	});

	it("make it Private when a thing they have a row on moves out of it", async () => {
		const mine = await thread(s);
		await onThing(s, mine);
		assert.equal(await isPrivate(), false);
		await store.move({ workspace: p, from: s, thing: mine }, context);
		assert.equal(await isPrivate(), true);
	});
});

describe("a group a workspace manages, named on a thing (decision 162)", () => {
	const refusal = (promise: Promise<unknown>) =>
		promise.then(
			() => "done",
			(error: { readonly details?: { readonly message?: { readonly key?: string } } }) =>
				error.details?.message?.key,
		);
	const thread = (workspace: WorkspaceId) =>
		store.make({ kind: Thread.name, workspace, name: "t", input: {}, by: BY }, context);

	// Astra 7, step 2 round 1: confinement checked the workspace the row was set from, not where the thing lives.
	it("is named only on a thing living at or below its workspace, wherever the row is set from", async () => {
		const crew = await store.makeWorkspaceGroup({ workspace: s, name: "Crew" }, context);
		const party: Party = { kind: "group", group: crew };
		const above = await thread(p);
		const give = (workspace: WorkspaceId, thing: ThingId) =>
			refusal(store.setRole({ workspace, thing, party, role: "viewer", source: BY, by: BY }, context));
		assert.equal(await give(s, above), "groupOutsideSubtree", "a thing from above, set from S");
		assert.equal(await give(s, await thread(s)), "done");
	});

	it("keeps a thing with such a row where the group may be named: a move out of its subtree is refused", async () => {
		const crew = await store.makeWorkspaceGroup({ workspace: s, name: "Crew" }, context);
		const mine = await thread(s);
		await store.setRole(
			{ workspace: s, thing: mine, party: { kind: "group", group: crew }, role: "viewer", source: BY, by: BY },
			context,
		);
		assert.equal(await refusal(store.move({ workspace: p, from: s, thing: mine }, context)), "groupOutsideSubtree");
	});
});

// Mario, 2026-12-14: instructions are many per place (a set of rules at a place; a session below hides those it
// doesn't want).
describe("an additive kind (instructions' shape): any number per place", () => {
	const guide = (workspace: WorkspaceId) =>
		store.make({ kind: Guide.name, workspace, name: "g", input: {}, by: BY }, context);

	it("makes a second one in a place, still offered there, and moves one into a place that has one", async () => {
		await role(p, kim.party, "editor");
		assert.deepEqual(await attempt(kim.principal, p, Guide.name), { offered: true, made: "made" });
		assert.deepEqual(
			await attempt(kim.principal, p, Guide.name),
			{ offered: true, made: "made" },
			"a second guide made at one place",
		);
		assert.equal(await attempt(kim.principal, p, Guide.name).then(({ offered }) => offered), true);
		const below = await guide(s);
		await store.move({ workspace: p, from: s, thing: below }, context);
		assert.equal((await store.places.one.page({ thing: below }, 1, context)).items[0]?.workspace, p);
	});

	it("lists every one on the path, Pi's first and the nearest last; each hideable, all hidden by a quiet place", async () => {
		const q = await store.makeWorkspace({ kind: TestArea.name, workspace: p, name: "Q", input: {}, by: BY }, context);
		const ones = [await guide(pi), await guide(p), await guide(p), await guide(q)];
		const listed = async () => {
			let things: readonly string[] = [];
			await w.host.root(
				async (ctx: Ctx<PiRoamPrincipal>) => {
					const ref = await ctx.get(
						ThingsList,
						{ workspace: q, kind: Guide.name, from: "" },
						{ readyTimeout: 500 },
					);
					(await ref.list.watch(ctx)).start(async () => {});
					await until(ref.list, (list) => list !== undefined, within("the list", ctx));
					things = ref.list.value.rows.filter(({ hidden }) => !hidden).map(({ thing }) => thing);
				},
				context,
				{ principal: kim.principal },
			);
			return things;
		};
		await role(pi, kim.party, "editor");
		assert.deepEqual(await listed(), ones, "every one, nearest last");
		await store.setSwitch({ workspace: q, item: { kind: "thing", thing: ones[1]! }, shown: false }, context);
		assert.deepEqual(await listed(), [ones[0], ones[2], ones[3]], "one hidden, the other of its place still there");
		await store.setDefaults({ workspace: q, showsThings: false }, context);
		assert.deepEqual(await listed(), [ones[3]], "a quiet place: only its own");
	});
});
