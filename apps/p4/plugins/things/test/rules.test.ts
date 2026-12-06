// The rules as stories (`rules.ts`, target §11; main's stories ported), each on the same small world, written through
// `ThingsStore` and asked through `Gives`:
//
//   Pi                        the coding tools (a board here) are linked; Ann is the machine's owner
//   ├── Team                  Ada is put in; the Sketch is linked here
//   │   └── Fix the build     its agent is put in; hides the coding tools; takes Draw from the agents
//   └── Club                  the groups coaches (Jo, Kim) and players (Jo, Lu) are put in; the Plan is linked here
//
// Then the rules alone, on hand-made entries: below a gone workspace nothing counts, a giving row stored below its
// link counts for nothing, an answer needs one tick (decision 146: no `@open`).

import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import {
	type CallerKey,
	BACKGROUND_CONTEXT as context,
	type GroupId,
	method,
	obj,
	type PartyKey,
	type PersonId,
	plugin,
	type Reference,
	str,
	type ThingId,
	type WorkspaceId,
} from "@earendil-works/p4/v1";
import { ids } from "@earendil-works/p4/v1/testing";
import { eventually } from "../../../test/until.ts";
import { Gives, ThingsStore } from "../contract.server.ts";
import { AGENTS, callerKeyOf, EVERYONE, type Party, partyKey, partyOf, type Source, sessionOf } from "../contract.ts";
import {
	ABOVE_THE_ROOT,
	accessHere,
	agentCounts,
	answerOf,
	GONE,
	type KindsLookup,
	ownerAnswer,
	ownerOwnAnswer,
	ownHere,
	personCounts,
	type TickEntry,
	type WorkspaceAccess,
	type WorkspaceEntries,
} from "../rules.ts";
import { NO_PARENT } from "../tables.ts";
import { BOARD_PLUGIN, Board, boardFacetOf, Tools } from "./kinds.ts";
import { type World, world } from "./world.ts";

const testNames = plugin("test");

/** What a workspace ends up with, its own thing taken from its entries (as the index computes and keeps it). */
const accessOf = (above: WorkspaceAccess, own: WorkspaceEntries, kinds: KindsLookup) =>
	accessHere(above, own, kinds, ownHere(own, kinds));

const MARIO: Source = { kind: "person", person: ids.person("mario") };
const KIND_PLUGIN: Source = { kind: "plugin", plugin: BOARD_PLUGIN };
const BY: Source = { kind: "plugin", plugin: ids.plugin("test") };
const everyone: Party = { kind: "everyone" };
const tickLabel = (key: string) => ({ namespace: "test", key, params: [] });
const agents: Party = { kind: "agents" };

/** The stories' world: idList of its workspaces, persons, groups and things. */
type Cast = {
	pi: WorkspaceId;
	team: WorkspaceId;
	fix: WorkspaceId;
	club: WorkspaceId;
	owner: PersonId;
	ada: PersonId;
	jo: PersonId;
	kim: PersonId;
	lu: PersonId;
	coaches: GroupId;
	players: GroupId;
	tools: ThingId;
	sketch: ThingId;
	plan: ThingId;
};

let w: World;
let store: Reference<typeof ThingsStore>;
let c: Cast;

/** A person party. */
const person = (id: string): Party => ({ kind: "person", person: ids.person(id) });

/** Gives `party` `ticks` on `thing` in `workspace`, one row each, as `source`. */
function grant(workspace: WorkspaceId, thing: ThingId, party: Party, ticks: string[], source: Source = MARIO) {
	return store.setTicks(
		{ source, ticks: ticks.map((tick) => ({ workspace, thing, party, tick, gives: true })) },
		context,
	);
}

/** Withholds `ticks` from `party` on `thing` in `workspace`, as `source`. */
function withhold(workspace: WorkspaceId, thing: ThingId, party: Party, ticks: string[], source: Source = MARIO) {
	return store.setTicks(
		{ source, ticks: ticks.map((tick) => ({ workspace, thing, party, tick, gives: false })) },
		context,
	);
}

/** Removes `source`'s rows of `ticks` for `party` on `thing` in `workspace`. */
function reset(workspace: WorkspaceId, thing: ThingId, party: Party, ticks: string[], source: Source = MARIO) {
	return store.setTicks({ source, ticks: ticks.map((tick) => ({ workspace, thing, party, tick })) }, context);
}

/** What `caller` (`person:<id>` or `worker:<session>`) gets for `thing` in `workspace`: its ticks, or none. */
async function ticks(workspace: WorkspaceId, thing: ThingId, caller: CallerKey): Promise<string[] | undefined> {
	const gives = await w.host.get(Gives, { workspace, callerKey: caller }, context);
	try {
		return gives.answers.value[thing]?.ticks;
	} finally {
		gives.release();
	}
}

/** A plain workspace `name` under `parent`. */
const space = (name: string, parent: WorkspaceId) =>
	store.makeWorkspace(
		{ kind: ids.kind("@earendil-works/p4-things.plain"), workspace: parent, name, input: {}, by: BY },
		context,
	);

/** Makes a board `name` in `workspace`, by a plugin (no maker's grant), its default ticks replaced by `ticks`. */
async function board(workspace: WorkspaceId, name: string, ticksOf: { everyone: string[]; agents: string[] }) {
	const thing = await store.make({ kind: Board.name, name, workspace, input: {}, by: BY }, context);
	for (const party of [everyone, agents]) await reset(workspace, thing, party, ["read"], KIND_PLUGIN);
	await grant(workspace, thing, everyone, ticksOf.everyone, KIND_PLUGIN);
	await grant(workspace, thing, agents, ticksOf.agents, KIND_PLUGIN);
	return thing;
}

beforeEach(async () => {
	w = await world(context);
	store = await w.host.get(ThingsStore, {}, context);
	const [root] = (await store.workspaces.children.page({ parent: NO_PARENT }, 1, context)).items;
	const pi = root!.workspace;
	const team = await space("Team", pi);
	const fix = await space("Fix the build", team);
	const club = await space("Club", pi);
	const make = (name: string) => store.createPerson({ name, madeBy: BY }, context);
	const [ada, jo, kim, lu] = [await make("Ada"), await make("Jo"), await make("Kim"), await make("Lu")];
	const owner = (await store.machineOwner({}, context)).person;
	const coaches = await store.makeGroup({ name: "coaches", managedBy: { kind: "people" }, outside: false }, context);
	const players = await store.makeGroup({ name: "players", managedBy: { kind: "people" }, outside: false }, context);
	for (const [group, member] of [
		[coaches, jo],
		[coaches, kim],
		[players, jo],
		[players, lu],
	] as const) {
		await store.addToGroup({ group, person: member, source: BY }, context);
	}
	await store.putParty({ workspace: team, party: person(ada), source: BY }, context);
	await store.putParty({ workspace: fix, party: { kind: "agent", session: sessionOf(fix) }, source: BY }, context);
	await store.putParty({ workspace: club, party: { kind: "group", group: coaches }, source: BY }, context);
	await store.putParty({ workspace: club, party: { kind: "group", group: players }, source: BY }, context);
	const tools = await board(pi, "Coding tools", { everyone: ["read", "write"], agents: ["read", "write", "bash"] });
	const sketch = await board(team, "Sketch", { everyone: ["draw"], agents: ["draw"] });
	const plan = await board(club, "Plan", { everyone: ["read"], agents: [] });
	await grant(club, plan, { kind: "group", group: coaches }, ["write", "draw"]);
	await withhold(fix, sketch, agents, ["draw"]);
	await store.setSwitch({ workspace: fix, item: { kind: "thing", thing: tools }, shown: false }, context);
	c = { pi, team, fix, club, owner, ada, jo, kim, lu, coaches, players, tools, sketch, plan };
});

afterEach(() => w.close(context));

describe("what the parties get", () => {
	it("Ada's own grant adds to everyone's: no precedence (item 106)", async () => {
		assert.deepEqual(await ticks(c.fix, c.sketch, callerKeyOf({ kind: "person", person: c.ada })), ["draw"]);
		await grant(c.team, c.sketch, person(c.ada), ["moderate"]);
		assert.deepEqual(await ticks(c.fix, c.sketch, callerKeyOf({ kind: "person", person: c.ada })), [
			"draw",
			"moderate",
		]);
		await reset(c.team, c.sketch, person(c.ada), ["moderate"]);
		assert.deepEqual(await ticks(c.fix, c.sketch, callerKeyOf({ kind: "person", person: c.ada })), ["draw"]);
	});

	it("two sources' grants for one party add up; removing one leaves the other", async () => {
		await grant(c.team, c.sketch, person(c.ada), ["moderate"]);
		await grant(c.team, c.sketch, person(c.ada), ["write"], { kind: "plugin", plugin: ids.plugin("review") });
		assert.deepEqual(await ticks(c.team, c.sketch, callerKeyOf({ kind: "person", person: c.ada })), [
			"draw",
			"moderate",
			"read",
			"write",
		]);
		await store.deleteEverythingFrom({ source: { kind: "plugin", plugin: ids.plugin("review") } }, context);
		assert.deepEqual(await ticks(c.team, c.sketch, callerKeyOf({ kind: "person", person: c.ada })), [
			"draw",
			"moderate",
		]);
	});

	it("two groups add up; Everyone here's Read reaches a person put in alone; with no tick left, no answer (146)", async () => {
		assert.deepEqual(await ticks(c.club, c.plan, callerKeyOf({ kind: "person", person: c.kim })), [
			"draw",
			"read",
			"write",
		]);
		assert.deepEqual(await ticks(c.club, c.plan, callerKeyOf({ kind: "person", person: c.lu })), ["read"]);
		assert.deepEqual(await ticks(c.club, c.plan, callerKeyOf({ kind: "person", person: c.jo })), [
			"draw",
			"read",
			"write",
		]);
		await store.putParty({ workspace: c.club, party: person(c.ada), source: MARIO }, context);
		assert.deepEqual(await ticks(c.club, c.plan, callerKeyOf({ kind: "person", person: c.ada })), ["read"]);
		await reset(c.club, c.plan, everyone, ["read"], KIND_PLUGIN);
		assert.equal(await ticks(c.club, c.plan, callerKeyOf({ kind: "person", person: c.ada })), undefined);
	});

	it("a person taken out of a workspace loses what they got there, live", async () => {
		assert.deepEqual(await ticks(c.team, c.sketch, callerKeyOf({ kind: "person", person: c.ada })), ["draw"]);
		await store.removeParty({ workspace: c.team, party: person(c.ada) }, context);
		assert.equal(await ticks(c.team, c.sketch, callerKeyOf({ kind: "person", person: c.ada })), undefined);
		assert.equal(await ticks(c.fix, c.sketch, callerKeyOf({ kind: "person", person: c.ada })), undefined);
	});

	it("a member who is also a guest loses nothing; deleting the share takes its group with everything naming it", async () => {
		const share: Source = { kind: "thing", thing: ids.thing("share") };
		const guests = await store.makeGroup({ name: "guests", managedBy: share, outside: true }, context);
		await store.putParty({ workspace: c.fix, party: { kind: "group", group: guests }, source: share }, context);
		await store.addToGroup({ group: guests, person: c.kim, source: BY }, context);
		await store.addToGroup({ group: guests, person: c.ada, source: share }, context);
		await grant(c.team, c.sketch, { kind: "group", group: guests }, ["read"], share);
		assert.deepEqual(await ticks(c.fix, c.sketch, callerKeyOf({ kind: "person", person: c.kim })), ["read"]);
		assert.deepEqual(await ticks(c.fix, c.sketch, callerKeyOf({ kind: "person", person: c.ada })), ["draw", "read"]);
		await store.deleteEverythingFrom({ source: share }, context);
		assert.equal(await ticks(c.fix, c.sketch, callerKeyOf({ kind: "person", person: c.kim })), undefined);
		assert.deepEqual(await ticks(c.fix, c.sketch, callerKeyOf({ kind: "person", person: c.ada })), ["draw"]);
		assert.ok(!w.rows("groups").some(({ group }) => group === guests));
	});
});

describe("below a link only less", () => {
	it("the agents lose Draw in Fix the build (no tick left: no answer); a person keeps it; a giving grant below is refused", async () => {
		assert.equal(await ticks(c.fix, c.sketch, callerKeyOf({ kind: "agent", session: sessionOf(c.fix) })), undefined);
		await store.putParty(
			{ workspace: c.team, party: { kind: "agent", session: ids.session("setup") }, source: MARIO },
			context,
		);
		assert.deepEqual(await ticks(c.team, c.sketch, callerKeyOf({ kind: "agent", session: ids.session("setup") })), [
			"draw",
		]);
		assert.deepEqual(await ticks(c.fix, c.sketch, callerKeyOf({ kind: "person", person: c.ada })), ["draw"]);
		await assert.rejects(
			grant(c.fix, c.sketch, person(c.ada), ["moderate"]),
			(error: Error & { details?: { message?: { key: string } } }) => error.details?.message?.key === "belowLink",
		);
	});

	it("a withholding naming a person removes the tick from them by every route (item 106), from nobody else", async () => {
		await withhold(c.fix, c.sketch, person(c.ada), ["draw"]);
		assert.equal(await ticks(c.fix, c.sketch, callerKeyOf({ kind: "person", person: c.ada })), undefined);
		assert.deepEqual(await ticks(c.team, c.sketch, callerKeyOf({ kind: "person", person: c.ada })), ["draw"]);
		// Kim counts only through her group in Club: a withholding naming her applies there too; Jo keeps Write.
		await withhold(c.club, c.plan, person(c.kim), ["write"]);
		assert.deepEqual(await ticks(c.club, c.plan, callerKeyOf({ kind: "person", person: c.kim })), ["draw", "read"]);
		assert.deepEqual(await ticks(c.club, c.plan, callerKeyOf({ kind: "person", person: c.jo })), [
			"draw",
			"read",
			"write",
		]);
	});

	it("a tick withheld from one session's agent is withheld from it by every route, the agents' too (106)", async () => {
		for (const session of ["setup", "other"]) {
			await store.putParty(
				{ workspace: c.team, party: { kind: "agent", session: ids.session(session) }, source: MARIO },
				context,
			);
		}
		assert.deepEqual(await ticks(c.team, c.sketch, callerKeyOf({ kind: "agent", session: ids.session("setup") })), [
			"draw",
		]);
		await withhold(c.team, c.sketch, { kind: "agent", session: ids.session("setup") }, ["draw"]);
		assert.equal(
			await ticks(c.team, c.sketch, callerKeyOf({ kind: "agent", session: ids.session("setup") })),
			undefined,
		);
		assert.deepEqual(await ticks(c.team, c.sketch, callerKeyOf({ kind: "agent", session: ids.session("other") })), [
			"draw",
		]);
	});

	it("unlinking a thing where it is not linked changes nothing: the withholdings written there stay", async () => {
		await store.unlink({ workspace: c.fix, thing: c.sketch }, context);
		assert.equal(
			w.rows("ticks").filter(({ workspace, thing }) => workspace === c.fix && thing === c.sketch).length,
			1,
		);
	});

	it("unlink takes the link's grants; a withholding further below stays and applies again when it comes back", async () => {
		await store.link({ workspace: c.club, thing: c.sketch }, context);
		await store.unlink({ workspace: c.team, thing: c.sketch }, context);
		assert.equal(await ticks(c.fix, c.sketch, callerKeyOf({ kind: "person", person: c.ada })), undefined);
		const left = w.rows("ticks").filter(({ thing }) => thing === c.sketch);
		assert.deepEqual(
			left.filter((g) => g.workspace === c.team),
			[],
		);
		assert.equal(left.filter((g) => g.workspace === c.fix).length, 1);
		await store.link({ workspace: c.pi, thing: c.sketch }, context);
		await store.putParty(
			{ workspace: c.pi, party: { kind: "agent", session: sessionOf(c.fix) }, source: MARIO },
			context,
		);
		// Pi's default ticks give the agents Read; Fix the build's withholding of Draw changes nothing of it.
		assert.deepEqual(await ticks(c.pi, c.sketch, callerKeyOf({ kind: "agent", session: sessionOf(c.fix) })), [
			"read",
		]);
		assert.deepEqual(await ticks(c.fix, c.sketch, callerKeyOf({ kind: "agent", session: sessionOf(c.fix) })), [
			"read",
		]);
		await store.unlink({ workspace: c.pi, thing: c.sketch }, context);
		await store.unlink({ workspace: c.club, thing: c.sketch }, context);
		assert.deepEqual((await store.things.one.page({ thing: c.sketch }, 1, context)).items, []);
		assert.deepEqual(
			w.rows("ticks").filter(({ thing }) => thing === c.sketch),
			[],
		);
	});
});

describe("what is here, who is here", () => {
	it("the coding tools are switched off in Fix the build: gone there and below; a switch below cannot show them", async () => {
		const sub = await space("sub", c.fix);
		await store.setSwitch({ workspace: sub, item: { kind: "thing", thing: c.tools }, shown: true }, context);
		assert.deepEqual(await ticks(c.team, c.tools, callerKeyOf({ kind: "person", person: c.ada })), ["read", "write"]);
		assert.equal(await ticks(c.fix, c.tools, callerKeyOf({ kind: "person", person: c.ada })), undefined);
		assert.equal(await ticks(sub, c.tools, callerKeyOf({ kind: "person", person: c.ada })), undefined);
	});

	it("a people switch on a person hides them by every route, until a workspace below puts them in (item 106)", async () => {
		await store.setSwitch({ workspace: c.club, item: { kind: "party", party: person(c.jo) }, shown: false }, context);
		assert.equal(await ticks(c.club, c.plan, callerKeyOf({ kind: "person", person: c.jo })), undefined);
		assert.deepEqual(await ticks(c.club, c.plan, callerKeyOf({ kind: "person", person: c.kim })), [
			"draw",
			"read",
			"write",
		]);
		const below = await space("below", c.club);
		assert.equal(await ticks(below, c.plan, callerKeyOf({ kind: "person", person: c.jo })), undefined);
		await store.putParty({ workspace: below, party: person(c.jo), source: MARIO }, context);
		assert.deepEqual(await ticks(below, c.plan, callerKeyOf({ kind: "person", person: c.jo })), [
			"draw",
			"read",
			"write",
		]);
	});

	it("a private workspace: people from above hidden until a switch shows one", async () => {
		const own = await space("private", c.team);
		await store.setDefaults({ workspace: own, showsPeople: false }, context);
		assert.equal(await ticks(own, c.sketch, callerKeyOf({ kind: "person", person: c.ada })), undefined);
		await store.setSwitch({ workspace: own, item: { kind: "party", party: person(c.ada) }, shown: true }, context);
		assert.deepEqual(await ticks(own, c.sketch, callerKeyOf({ kind: "person", person: c.ada })), ["draw"]);
	});
});

describe("the owner", () => {
	it("gets every tick for people on what is available, nothing on what is switched off (78, 99)", async () => {
		assert.deepEqual(await ticks(c.team, c.sketch, callerKeyOf({ kind: "person", person: c.owner })), [
			"draw",
			"look",
			"moderate",
			"read",
			"write",
		]);
		assert.equal(await ticks(c.fix, c.tools, callerKeyOf({ kind: "person", person: c.owner })), undefined);
		assert.equal(await ticks(c.pi, c.sketch, callerKeyOf({ kind: "person", person: c.owner })), undefined);
	});

	it("gets nothing of a kind with no people tick (target §3: nobody is let in on it as a person)", async () => {
		const tools = await store.make({ kind: Tools.name, name: "tools", workspace: c.pi, input: {}, by: BY }, context);
		assert.equal(await ticks(c.pi, tools, callerKeyOf({ kind: "person", person: c.owner })), undefined);
		await store.putParty(
			{ workspace: c.pi, party: { kind: "agent", session: ids.session("pi-agent") }, source: MARIO },
			context,
		);
		assert.deepEqual(await ticks(c.pi, tools, callerKeyOf({ kind: "agent", session: ids.session("pi-agent") })), [
			"run",
		]);
	});
});

describe("ticks and kinds", () => {
	it("a tick is given only to whom it is for: refused when written", async () => {
		await assert.rejects(
			grant(c.team, c.sketch, person(c.ada), ["bash"]),
			(error: Error & { details?: { message?: { key: string } } }) => error.details?.message?.key === "tickNotFor",
		);
		await assert.rejects(grant(c.team, c.sketch, agents, ["look"]));
		await assert.rejects(grant(c.team, c.sketch, everyone, ["fly"]), /has no tick fly/);
		await store.putParty(
			{ workspace: c.pi, party: { kind: "agent", session: ids.session("pi-agent") }, source: MARIO },
			context,
		);
		assert.deepEqual(await ticks(c.pi, c.tools, callerKeyOf({ kind: "agent", session: ids.session("pi-agent") })), [
			"bash",
			"read",
			"write",
		]);
	});

	it("a maker gets every tick of what it makes that fits it: a person those for people, an agent those for agents (90)", async () => {
		const byAda = await store.make(
			{ kind: Board.name, name: "Ada's", workspace: c.team, input: {}, by: { kind: "person", person: c.ada } },
			context,
		);
		assert.deepEqual(await ticks(c.team, byAda, callerKeyOf({ kind: "person", person: c.ada })), [
			"draw",
			"look",
			"moderate",
			"read",
			"write",
		]);
		const byAgent = await store.make(
			{
				kind: Board.name,
				name: "agent's",
				workspace: c.fix,
				input: {},
				by: { kind: "agent", session: sessionOf(c.fix) },
			},
			context,
		);
		assert.deepEqual(await ticks(c.fix, byAgent, callerKeyOf({ kind: "agent", session: sessionOf(c.fix) })), [
			"bash",
			"draw",
			"moderate",
			"read",
			"write",
		]);
	});
});

describe("a tick's audience", () => {
	it("a tick whose `for` narrowed after rows were written counts for nobody it is no longer for", async () => {
		await store.putParty(
			{ workspace: c.team, party: { kind: "agent", session: ids.session("setup") }, source: MARIO },
			context,
		);
		assert.deepEqual(await ticks(c.team, c.sketch, callerKeyOf({ kind: "agent", session: ids.session("setup") })), [
			"draw",
		]);
		// The board's plugin again at version 1, Draw for people only now (things data, no new version).
		const narrowed = testNames.thing("board", {
			version: 1,
			state: { title: str(), notes: obj({ text: str() }) },
			methods: {
				doRead: method(undefined, str()),
				doWrite: method(),
				doDraw: method(),
				doModerate: method(),
				doBash: method(),
				doLook: method(),
			},
			ticks: {
				read: { label: tickLabel("read"), gives: ["doRead"] },
				write: { label: tickLabel("write"), gives: ["doWrite"] },
				draw: { label: tickLabel("draw"), for: "people", gives: ["doDraw"] },
				moderate: { label: tickLabel("moderate"), gives: ["doModerate", "notes"] },
				bash: { label: tickLabel("bash"), for: "agents", gives: ["doBash"] },
				look: { label: tickLabel("look"), for: "people", gives: ["doLook"] },
			},
			defaultTicks: { everyone: ["read"], agents: ["read"] },
		});
		await w.reload(BOARD_PLUGIN, context, boardFacetOf(narrowed));
		await eventually(
			() => ticks(c.team, c.sketch, callerKeyOf({ kind: "agent", session: ids.session("setup") })),
			(got) => got === undefined,
		);
		assert.deepEqual(await ticks(c.fix, c.sketch, callerKeyOf({ kind: "person", person: c.ada })), ["draw"]);
	});
});

/** The sketch's answered facts (its name). */
const SKETCH = { name: "Sketch" };

describe("the rules alone", () => {
	/** A workspace's entries: nothing, then `own`. */
	const entries = (own: Partial<WorkspaceEntries>): WorkspaceEntries => ({
		workspace: ids.workspace("w"),
		kind: ids.kind("@earendil-works/p4-things.plain"),
		name: "w",
		ownTicks: [],
		parent: NO_PARENT,
		showsThings: true,
		showsPeople: true,
		links: new Map(),
		members: new Set(),
		switches: new Map(),
		ticks: [],
		...own,
	});
	const kindsOf = (tickFor: KindsLookup["tickFor"], names: string[]): KindsLookup => ({
		tickFor,
		ticksOf: () => names,
		peopleTicksOf: () => names.filter((tick) => tickFor(ids.kind("board"), tick) !== "agents").sort(),
		givenBy: () => new Set(),
		versionOf: () => 1,
		guestsOf: () => [],
		stackingOf: () => "all",
		interfaceOf: () => ids.kind(""),
	});
	const lookup = kindsOf(() => "all", ["draw", "read"]);
	const grantOf = (own: Partial<TickEntry<ThingId>>): TickEntry<ThingId> => ({
		thing: ids.thing("sketch"),
		partyKey: EVERYONE,
		who: { kind: "everyone" } as const,
		source: { kind: "plugin", plugin: ids.plugin("test") } as const,
		audience: "people",
		tick: "read",
		gives: true,
		...own,
	});

	it("below a gone workspace (its line cut by a removal) nothing counts, whatever is written there", () => {
		const below = accessOf(
			GONE,
			entries({
				links: new Map([[ids.thing("sketch"), ids.kind("k")]]),
				members: new Set([partyKey({ kind: "person", person: ids.person("ada") })]),
				ticks: [grantOf({})],
			}),
			lookup,
		);
		assert.equal(below, GONE);
		assert.equal(below.things.size + below.present.size, 0);
	});

	it("a giving grant stored below the link anyway counts for nothing", () => {
		const top = accessOf(
			ABOVE_THE_ROOT,
			entries({
				links: new Map([[ids.thing("sketch"), ids.kind("k")]]),
				members: new Set([partyKey({ kind: "person", person: ids.person("ada") })]),
				ticks: [grantOf({})],
			}),
			lookup,
		);
		const below = accessOf(top, entries({ ticks: [grantOf({ tick: "draw" })] }), lookup);
		const ada = personCounts(below, partyKey({ kind: "person", person: ids.person("ada") }), {
			owner: false,
			groups: [],
		});
		assert.deepEqual(answerOf(below.things.get(ids.thing("sketch"))!, ada, lookup, 1, SKETCH), {
			kind: "k",
			version: 1,
			ticks: ["read"],
			depth: 1,
			name: "Sketch",
			implements: "",
		});
	});

	it("a row of a tick that counts lets its party in; one that counts for nothing, or withheld, lets nobody in (146)", () => {
		const onlyRead = kindsOf((_kind, tick) => (tick === "read" ? "all" : undefined), ["read"]);
		const answer = (...grants: TickEntry<ThingId>[]) => {
			const here = accessOf(
				ABOVE_THE_ROOT,
				entries({
					links: new Map([[ids.thing("sketch"), ids.kind("k")]]),
					members: new Set([partyKey({ kind: "person", person: ids.person("ada") })]),
					ticks: grants,
				}),
				onlyRead,
			);
			const ada = personCounts(here, partyKey({ kind: "person", person: ids.person("ada") }), {
				owner: false,
				groups: [],
			});
			return answerOf(here.things.get(ids.thing("sketch"))!, ada, onlyRead, 0, SKETCH)?.ticks;
		};
		assert.equal(
			answer(grantOf({ partyKey: partyKey({ kind: "person", person: ids.person("ada") }), tick: "fly" })),
			undefined,
		);
		assert.deepEqual(answer(grantOf({ partyKey: partyKey({ kind: "person", person: ids.person("ada") }) })), [
			"read",
		]);
		assert.equal(answer(grantOf({}), grantOf({ gives: false })), undefined);
	});

	/** Sketch linked in a workspace where Ada, her group, Bo's Guests group and session s's agent are present. */
	const shared = (ticks: TickEntry<ThingId>[], kinds = lookup) =>
		accessOf(
			ABOVE_THE_ROOT,
			entries({
				links: new Map([[ids.thing("sketch"), ids.kind("k")]]),
				members: new Set([
					partyKey({ kind: "person", person: ids.person("ada") }),
					partyKey({ kind: "agent", session: ids.session("s") }),
					partyKey({ kind: "group", group: ids.group("guests") }),
					partyKey({ kind: "person", person: ids.person("ann") }),
				]),
				ticks,
			}),
			kinds,
		);
	const agent = (here: WorkspaceAccess) => agentCounts(here, partyKey({ kind: "agent", session: ids.session("s") }));
	const who = (partyKey: PartyKey): Party => partyOf(partyKey);

	it("a ✕ on the Agents row vetoes the tick for every agent route: a named agent's row counts for nothing under it", () => {
		const here = shared([
			grantOf({
				partyKey: partyKey({ kind: "agent", session: ids.session("s") }),
				who: who(partyKey({ kind: "agent", session: ids.session("s") })),
				audience: "agents",
				tick: "draw",
			}),
			grantOf({ partyKey: AGENTS, who: who(AGENTS), audience: "agents", tick: "read" }),
			grantOf({ partyKey: AGENTS, who: who(AGENTS), audience: "agents", tick: "draw", gives: false }),
		]);
		const given = here.things.get(ids.thing("sketch"))!;
		assert.deepEqual([...given.vetoed], ["draw"]);
		assert.deepEqual(answerOf(given, agent(here), lookup, 0, SKETCH)?.ticks, ["read"]);
		// A person is untouched by the agents' veto.
		const ada = personCounts(here, partyKey({ kind: "person", person: ids.person("ada") }), {
			owner: false,
			groups: [],
		});
		assert.deepEqual(
			answerOf(
				shared([
					grantOf({
						partyKey: partyKey({ kind: "person", person: ids.person("ada") }),
						who: who(partyKey({ kind: "person", person: ids.person("ada") })),
						tick: "draw",
					}),
					grantOf({ partyKey: AGENTS, who: who(AGENTS), audience: "agents", tick: "draw", gives: false }),
				]).things.get(ids.thing("sketch"))!,
				ada,
				lookup,
				0,
				SKETCH,
			)?.ticks,
			["draw"],
		);
		// Withheld on the Agents row below the link: the veto comes down from there.
		const below = accessOf(
			here,
			entries({
				workspace: ids.workspace("b"),
				parent: ids.workspace("w"),
				members: new Set([partyKey({ kind: "agent", session: ids.session("t") })]),
				ticks: [grantOf({ partyKey: AGENTS, who: who(AGENTS), audience: "agents", tick: "read", gives: false })],
			}),
			lookup,
		);
		assert.equal(
			answerOf(
				below.things.get(ids.thing("sketch"))!,
				agentCounts(below, partyKey({ kind: "agent", session: ids.session("t") })),
				lookup,
				1,
				SKETCH,
			),
			undefined,
		);
	});

	it("the owner's route can be withheld like anyone's; on a workspace never their Manage ticks", () => {
		const here = shared([
			grantOf({
				partyKey: partyKey({ kind: "person", person: ids.person("ann") }),
				who: who(partyKey({ kind: "person", person: ids.person("ann") })),
				tick: "draw",
				gives: false,
			}),
		]);
		const taken = here.things
			.get(ids.thing("sketch"))!
			.takenFromNamed.get(partyKey({ kind: "person", person: ids.person("ann") }));
		assert.deepEqual(ownerAnswer(ids.kind("k"), lookup, 0, SKETCH, taken)?.ticks, ["read"]);
		const all = shared([
			grantOf({
				partyKey: partyKey({ kind: "person", person: ids.person("ann") }),
				who: who(partyKey({ kind: "person", person: ids.person("ann") })),
				tick: "draw",
				gives: false,
			}),
			grantOf({
				partyKey: partyKey({ kind: "person", person: ids.person("ann") }),
				who: who(partyKey({ kind: "person", person: ids.person("ann") })),
				tick: "read",
				gives: false,
			}),
		]);
		assert.equal(
			ownerAnswer(
				ids.kind("k"),
				lookup,
				0,
				SKETCH,
				all.things
					.get(ids.thing("sketch"))!
					.takenFromNamed.get(partyKey({ kind: "person", person: ids.person("ann") })),
			),
			undefined,
		);
		const workspaceTicks = kindsOf(() => "all", ["manageTicks", "rename"]);
		const own = new Set(["manageTicks", "rename"]);
		assert.deepEqual(
			ownerOwnAnswer(ids.kind("@earendil-works/p4-things.workspace"), workspaceTicks, { name: "w" }, own).ticks,
			["manageTicks"],
		);
	});

	it("a Guests group counts as itself only, never Everyone; its ticks the guests defaults Everyone has here", () => {
		const guestsKinds: KindsLookup = { ...lookup, guestsOf: () => ["read", "draw"] };
		const bo = {
			owner: false,
			groups: [{ partyKey: partyKey({ kind: "group", group: ids.group("guests") }), outside: true, guests: true }],
		};
		const withRead = shared([grantOf({})], guestsKinds);
		const counted = personCounts(withRead, partyKey({ kind: "person", person: ids.person("bo") }), bo);
		// Never Everyone; their own person counts (a row naming them reaches them), Everyone's rows never do.
		assert.deepEqual(counted.parties, [
			partyKey({ kind: "group", group: ids.group("guests") }),
			partyKey({ kind: "person", person: ids.person("bo") }),
		]);
		// Everyone has Read here: the guest gets Read (Draw is a guests default, but Everyone has no Draw).
		assert.deepEqual(answerOf(withRead.things.get(ids.thing("sketch"))!, counted, guestsKinds, 0, SKETCH)?.ticks, [
			"read",
		]);
		// A ✕ on Everyone here takes it from the guests too, with no write of theirs.
		const withheld = shared([grantOf({}), grantOf({ gives: false })], guestsKinds);
		assert.equal(
			answerOf(
				withheld.things.get(ids.thing("sketch"))!,
				personCounts(withheld, partyKey({ kind: "person", person: ids.person("bo") }), bo),
				guestsKinds,
				0,
				SKETCH,
			),
			undefined,
		);
		// A row naming the guest adds up as for anyone, where they are put in by name too.
		const named = accessOf(
			ABOVE_THE_ROOT,
			entries({
				links: new Map([[ids.thing("sketch"), ids.kind("k")]]),
				members: new Set([
					partyKey({ kind: "group", group: ids.group("guests") }),
					partyKey({ kind: "person", person: ids.person("bo") }),
				]),
				ticks: [
					grantOf({
						partyKey: partyKey({ kind: "person", person: ids.person("bo") }),
						who: who(partyKey({ kind: "person", person: ids.person("bo") })),
						tick: "draw",
					}),
				],
			}),
			guestsKinds,
		);
		const both = personCounts(named, partyKey({ kind: "person", person: ids.person("bo") }), bo);
		assert.deepEqual(answerOf(named.things.get(ids.thing("sketch"))!, both, guestsKinds, 0, SKETCH)?.ticks, ["draw"]);
	});

	it("a Guests group's rows add to its route and take a default away, each tick capped by Everyone's", () => {
		const guestsKinds: KindsLookup = { ...lookup, guestsOf: () => ["read"] };
		const bo = {
			owner: false,
			groups: [{ partyKey: partyKey({ kind: "group", group: ids.group("guests") }), outside: true, guests: true }],
		};
		const guestsRow = (own: Partial<TickEntry<ThingId>>) =>
			grantOf({
				partyKey: partyKey({ kind: "group", group: ids.group("guests") }),
				who: who(partyKey({ kind: "group", group: ids.group("guests") })),
				...own,
			});
		const ticksOf = (here: WorkspaceAccess) =>
			answerOf(
				here.things.get(ids.thing("sketch"))!,
				personCounts(here, partyKey({ kind: "person", person: ids.person("bo") }), bo),
				guestsKinds,
				0,
				SKETCH,
			)?.ticks;
		// Draw given on the Guests row, Everyone here has Draw: the guest draws, besides the Read default.
		const everyoneDraws = [grantOf({}), grantOf({ tick: "draw" })];
		assert.deepEqual(ticksOf(shared([...everyoneDraws, guestsRow({ tick: "draw" })], guestsKinds)), ["draw", "read"]);
		// Everyone here has no Draw: the Guests row's Draw is capped.
		assert.deepEqual(
			ticksOf(shared([grantOf({}), guestsRow({ tick: "draw" })], guestsKinds)),
			["read"],
			"the Guests row's Draw is capped by Everyone",
		);
		// A ✕ on the Guests row's Read takes the default away (the default is no row), here and below.
		assert.equal(
			ticksOf(shared([grantOf({}), guestsRow({ gives: false })], guestsKinds)),
			undefined,
			"a ✕ on the Guests row takes the default away",
		);
		const top = shared(everyoneDraws, guestsKinds);
		const below = accessOf(
			top,
			entries({ workspace: ids.workspace("b"), parent: ids.workspace("w"), ticks: [guestsRow({ gives: false })] }),
			guestsKinds,
		);
		assert.equal(ticksOf(below), undefined, "withheld below the link");
		assert.deepEqual(ticksOf(top), ["read"], "the workspace above keeps it");
		// Its rows give nothing to anyone but its members: Everyone here's answer is unchanged.
		const counted = { parties: [EVERYONE], plain: [EVERYONE], named: undefined, guests: [], agent: false };
		const withRow = shared([grantOf({}), guestsRow({ tick: "draw" })], guestsKinds);
		assert.deepEqual(answerOf(withRow.things.get(ids.thing("sketch"))!, counted, guestsKinds, 0, SKETCH)?.ticks, [
			"read",
		]);
	});

	it("reads Everyone's cap once per answer, however many Guests groups a guest counts through", () => {
		let reads = 0;
		const counting: KindsLookup = {
			...lookup,
			guestsOf: () => ["read"],
			givenBy: () => {
				reads++;
				return new Set();
			},
		};
		const two = {
			owner: false,
			groups: [
				{ partyKey: partyKey({ kind: "group", group: ids.group("guests") }), outside: true, guests: true },
				{ partyKey: partyKey({ kind: "group", group: ids.group("more") }), outside: true, guests: true },
			],
		};
		const here = accessOf(
			ABOVE_THE_ROOT,
			entries({
				links: new Map([[ids.thing("sketch"), ids.kind("k")]]),
				members: new Set([
					partyKey({ kind: "group", group: ids.group("guests") }),
					partyKey({ kind: "group", group: ids.group("more") }),
				]),
				ticks: [grantOf({})],
			}),
			counting,
		);
		const counted = personCounts(here, partyKey({ kind: "person", person: ids.person("bo") }), two);
		assert.deepEqual(counted.guests, [
			partyKey({ kind: "group", group: ids.group("guests") }),
			partyKey({ kind: "group", group: ids.group("more") }),
		]);
		reads = 0;
		assert.deepEqual(answerOf(here.things.get(ids.thing("sketch"))!, counted, counting, 0, SKETCH)?.ticks, ["read"]);
		// Everyone's one tick closed once (the cap), the answer's one tick closed once.
		assert.equal(reads, 2, "the cap read once for both groups");
	});

	it("splits a guest's parties once: plain groups beside the Guests groups add no reads of them (Astra)", () => {
		const guestsKinds: KindsLookup = { ...lookup, guestsOf: () => ["read"] };
		/**
		 * How often an answer reads the Guests groups' list, for a person in 4 Guests groups and `plain` other groups.
		 */
		const reads = (plain: number) => {
			const groups = [
				...Array.from({ length: 4 }, (_, i) => ({
					partyKey: partyKey({ kind: "group", group: ids.group(`guests${i}`) }),
					outside: true,
					guests: true,
				})),
				...Array.from({ length: plain }, (_, i) => ({
					partyKey: partyKey({ kind: "group", group: ids.group(`plain${i}`) }),
					outside: false,
					guests: false,
				})),
			];
			const here = { ...ABOVE_THE_ROOT, present: new Set(groups.map(({ partyKey }) => partyKey)) };
			const counted = personCounts(here, partyKey({ kind: "person", person: ids.person("bo") }), {
				owner: false,
				groups,
			});
			let read = 0;
			const guests = new Proxy(counted.guests, {
				get: (list, key, receiver) => {
					if (typeof key === "string" && /^\d+$/.test(key)) read++;
					return Reflect.get(list, key, receiver);
				},
			});
			const given = shared([grantOf({})], guestsKinds).things.get(ids.thing("sketch"))!;
			assert.deepEqual(answerOf(given, { ...counted, guests }, guestsKinds, 0, SKETCH)?.ticks, ["read"]);
			return read;
		};
		assert.equal(reads(13), reads(1), "12 more plain groups read the Guests groups no more often");
	});

	it("splits a guest's parties as it counts them: no comparison of plain groups with the Guests groups (Astra)", () => {
		const includes = Array.prototype.includes;
		/**
		 * The reads of a 4-long list of Guests group keys while counting a person in 4 Guests groups and `plain` others.
		 */
		const comparisons = (plain: number) => {
			const groups = [
				...Array.from({ length: 4 }, (_, i) => ({
					partyKey: partyKey({ kind: "group", group: ids.group(`guests${i}`) }),
					outside: true,
					guests: true,
				})),
				...Array.from({ length: plain }, (_, i) => ({
					partyKey: partyKey({ kind: "group", group: ids.group(`plain${i}`) }),
					outside: false,
					guests: false,
				})),
			];
			const here = { ...ABOVE_THE_ROOT, present: new Set(groups.map(({ partyKey }) => partyKey)) };
			let read = 0;
			Array.prototype.includes = function (this: unknown[], value: unknown, from?: number) {
				if (this.length === 4 && this[0] === partyKey({ kind: "group", group: ids.group("guests0") }))
					read += this.length;
				return includes.call(this, value, from);
			};
			try {
				personCounts(here, partyKey({ kind: "person", person: ids.person("bo") }), { owner: false, groups });
			} finally {
				Array.prototype.includes = includes;
			}
			return read;
		};
		assert.equal(comparisons(13), comparisons(1), "12 more plain groups add no comparisons with the Guests groups");
	});

	it("the grants of a wide workspace are classified in linear time", () => {
		const n = 128;
		let visits = 0;
		const idList = Array.from({ length: n }, (_, i) => ids.thing(String(i)));
		const grants = idList.map((id) => ({
			...grantOf({ thing: id }),
			get thing() {
				visits++;
				return id;
			},
		}));
		accessOf(
			ABOVE_THE_ROOT,
			entries({ links: new Map(idList.map((id) => [id, ids.kind("k")])), ticks: grants }),
			lookup,
		);
		assert.ok(visits <= 2 * n, `${visits} reads of a grant's thing for ${n} links and ${n} grants`);
	});

	it("the withheld rows of a wide workspace are applied in linear time", () => {
		const n = 128;
		const idList = Array.from({ length: n }, (_, i) => ids.thing(String(i)));
		const top = accessOf(
			ABOVE_THE_ROOT,
			entries({
				links: new Map(idList.map((id) => [id, ids.kind("k")])),
				ticks: idList.map((id) => grantOf({ thing: id })),
			}),
			lookup,
		);
		let visits = 0;
		const withheld = idList.map((id) => ({
			...grantOf({ thing: id, gives: false }),
			get thing() {
				visits++;
				return id;
			},
		}));
		accessOf(top, entries({ workspace: ids.workspace("b"), parent: ids.workspace("w"), ticks: withheld }), lookup);
		assert.ok(visits <= 3 * n, `${visits} reads of a withheld row's thing for ${n} rows`);
	});
});
