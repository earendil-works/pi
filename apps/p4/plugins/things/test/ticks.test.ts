// Tick rows (`ticks.ts`, item 112, target §11, §23): one row per tick, given only where the thing is linked, withheld
// anywhere, removed with `gives` left out; a tick the kind lacks, or one for another audience, refused; all of one
// write or none; a link starts with the kind's default ticks (but those `without` names) and linking again changes
// nothing; a kind of one workspace is linked once; `setTick` sets a cell's manual row only, under its name now, every
// other source's rows staying;
// a party's older rows are written back at the version now with its next write (a reset leaves none, a withheld row
// stays withheld). Make ticks are rows at a workspace's own line only, naming a registered kind, workspace kind or
// interface (its owner's, or one a registered kind implements), given to whom its `makers` admit (none for a
// plugin's; an interface's to all, each kind of it capped where offered); the internal tick `make` is never written.

import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import {
	BACKGROUND_CONTEXT as context,
	defineFacet,
	plugin,
	type Reference,
	type ThingOrWorkspaceId,
	until,
	type WorkspaceId,
} from "@earendil-works/p4/v1";
import { ids } from "@earendil-works/p4/v1/testing";
import { within } from "../../../test/until.ts";
import { Gives, ThingsStore } from "../contract.server.ts";
import { callerKeyOf, type Party, type Source } from "../contract.ts";
import { MAKE_ANY, makeTick } from "../makes.ts";
import { NO_PARENT } from "../tables.ts";
import { thingServer } from "../thing-server.ts";
import { Pi, Plain } from "../workspace.ts";
import { BOARD_PLUGIN, Board, boardFacetOf, Login, TestSession, Tools } from "./kinds.ts";
import { type World, world } from "./world.ts";

const testNames = plugin("test");

const BY: Source = { kind: "plugin", plugin: ids.plugin("test") };
const label = (key: string) => ({ namespace: "test", key, params: [] });

let w: World;
let store: Reference<typeof ThingsStore>;
let pi: WorkspaceId;

beforeEach(async () => {
	w = await world(context);
	store = await w.host.get(ThingsStore, {}, context);
	pi = (await store.workspaces.children.page({ parent: NO_PARENT }, 1, context)).items[0]!.workspace;
});

afterEach(() => w.close(context));

/** A board in `workspace`, by a plugin. */
const board = (workspace: WorkspaceId) =>
	store.make({ kind: Board.name, name: "b", workspace, input: {}, by: BY }, context);

/** A plain workspace under Pi. */
const plain = (name: string) =>
	store.makeWorkspace(
		{ kind: ids.kind("@earendil-works/p4-things.plain"), workspace: pi, name, input: {}, by: BY },
		context,
	);

/** Writes `party`'s rows of `ticks` on `thing` in `at` as `source` (`gives` left out: removed). */
const write = (
	at: WorkspaceId,
	thing: ThingOrWorkspaceId,
	party: Party,
	ticks: string[],
	gives?: boolean,
	source: Source = BY,
) =>
	store.setTicks(
		{
			source,
			ticks: ticks.map((tick) => ({
				workspace: at,
				thing,
				party,
				tick,
				...(gives === undefined ? {} : { gives }),
			})),
		},
		context,
	);

/** The source keys of `party`'s rows of `tick` on `thing`, sorted. */
const sourcesOf = (thing: ThingOrWorkspaceId, party: Party, tick: string) =>
	w
		.rows("ticks")
		.filter((row) => row.thing === thing && row.tick === tick && String(row.party) === JSON.stringify(party))
		.map((row) => String(row.sourceKey))
		.sort();

/** The stored rows of `party` on `thing`: `tick/version` (`!` for a withheld one), sorted. */
const rowsOf = (thing: ThingOrWorkspaceId, party: Party) =>
	w
		.rows("ticks")
		.filter((row) => row.thing === thing && String(row.party) === JSON.stringify(party))
		.map((row) => `${row.gives === 1 ? "" : "!"}${row.tick}/${row.version}`)
		.sort();

describe("tick rows (item 112)", () => {
	it("are one per tick: given only where linked, withheld anywhere, removed with `gives` left out", async () => {
		const team = await plain("Team");
		const thing = await board(pi);
		const party = { kind: "group", group: ids.group("g") } as const;
		await write(pi, thing, party, ["draw"], true);
		await write(team, thing, party, ["draw"], false);
		await assert.rejects(write(team, thing, party, ["draw"], true), /not linked in/);
		await assert.rejects(write(pi, thing, party, ["@make:*"], true), /has no tick @make:\*/);
		await assert.rejects(write(team, thing, party, ["fly"], false), /has no tick fly/);
		assert.deepEqual(rowsOf(thing, party), ["!draw/1", "draw/1"]);
		await write(pi, thing, party, ["draw"]);
		await write(team, thing, party, ["draw"]);
		assert.deepEqual(rowsOf(thing, party), []);
	});

	it("refuses a tick for another audience, and all of a write when one row is refused", async () => {
		const thing = await board(pi);
		const ada = { kind: "person", person: ids.person("ada") } as const;
		await assert.rejects(write(pi, thing, ada, ["bash"], true), /cannot be given|tickNotFor|bash/);
		await assert.rejects(write(pi, thing, { kind: "agents" }, ["look"], true));
		const before = w.rows("ticks");
		await assert.rejects(
			store.setTicks(
				{
					source: BY,
					ticks: [
						{ workspace: pi, thing, party: ada, tick: "read", gives: true },
						{ workspace: pi, thing, party: { kind: "everyone" }, tick: "read" },
						{ workspace: pi, thing, party: ada, tick: "fly", gives: true },
					],
				},
				context,
			),
			/has no tick fly/,
		);
		assert.deepEqual(w.rows("ticks"), before);
	});
});

describe("linking", () => {
	it("starts a link with the kind's default ticks but those `without` names; linking again changes nothing", async () => {
		const [team, club] = [await plain("Team"), await plain("Club")];
		const thing = await board(pi);
		await store.link({ workspace: team, thing }, context);
		await store.link({ workspace: team, thing }, context);
		const parties = (at: WorkspaceId) =>
			w
				.rows("ticks")
				.filter((row) => row.thing === thing && row.workspace === at)
				.map((row) => `${JSON.parse(String(row.party)).kind} ${row.tick}`)
				.sort();
		assert.deepEqual(parties(team), ["agents read", "everyone read"]);
		await store.link({ workspace: club, thing, without: { agents: "all" } }, context);
		assert.deepEqual(parties(club), ["everyone read"]);
		await assert.rejects(store.link({ workspace: team, thing: ids.thing("none") }, context), /no thing none/);
	});

	it("links a kind of one workspace in one only", async (t) => {
		const Single = testNames.thing("single", {
			version: 1,
			workspaces: "one",
			ticks: { use: { label: label("use") } },
		});
		const at = await world(context, [
			{ name: "single", facet: defineFacet((host) => thingServer(host, Single, { implement: () => ({}) })) },
		]);
		t.after(() => at.close(context));
		const things = await at.host.get(ThingsStore, {}, context);
		const root = (await things.workspaces.children.page({ parent: NO_PARENT }, 1, context)).items[0]!.workspace;
		const team = await things.makeWorkspace(
			{ kind: ids.kind("@earendil-works/p4-things.plain"), workspace: root, name: "T", input: {}, by: BY },
			context,
		);
		const thing = await things.make({ kind: Single.name, name: "s", workspace: root, input: {}, by: BY }, context);
		await things.link({ workspace: root, thing }, context);
		await assert.rejects(things.link({ workspace: team, thing }, context), /linked in one workspace only/);
		assert.deepEqual(
			at
				.rows("links")
				.filter((row) => row.thing === thing)
				.map(({ workspace }) => workspace),
			[root],
		);
	});
});

describe("a cell (`setTick`, target §11)", () => {
	it("sets the cell's manual row only: every other source's rows of the cell stay, as routes: a cell is one manual row", async () => {
		const thing = await board(pi);
		const ada = { kind: "person", person: ids.person("ada") } as const;
		await write(pi, thing, ada, ["draw"], true);
		await write(pi, thing, ada, ["draw"], true, { kind: "plugin", plugin: ids.plugin("other") });
		await store.setTick({ workspace: pi, thing, party: ada, tick: "draw", gives: false }, context);
		assert.deepEqual(rowsOf(thing, ada), ["!draw/1", "draw/1", "draw/1"]);
		assert.deepEqual(sourcesOf(thing, ada, "draw"), ["manual", "plugin/other", "plugin/test"]);
		await store.setTick({ workspace: pi, thing, party: ada, tick: "draw", gives: true }, context);
		assert.deepEqual(rowsOf(thing, ada), ["draw/1", "draw/1", "draw/1"]);
		await store.setTick({ workspace: pi, thing, party: ada, tick: "draw" }, context);
		assert.deepEqual(sourcesOf(thing, ada, "draw"), ["plugin/other", "plugin/test"]);
	});

	it("a manual ✕ beside a given row of another source withholds; clearing it gives again (the routes add up)", async () => {
		const thing = await board(pi);
		const ada = { kind: "person", person: ids.person("ada") } as const;
		await store.putParty({ workspace: pi, party: ada, source: BY }, context);
		await write(pi, thing, ada, ["draw"], true);
		await store.setTick({ workspace: pi, thing, party: ada, tick: "draw", gives: false }, context);
		const off = await store.answerOf(
			{ workspace: pi, thing, callerKey: callerKeyOf({ kind: "person", person: ids.person("ada") }) },
			context,
		);
		assert.equal(off?.ticks.includes("draw") === true, false);
		await store.setTick({ workspace: pi, thing, party: ada, tick: "draw" }, context);
		const on = await store.answerOf(
			{ workspace: pi, thing, callerKey: callerKeyOf({ kind: "person", person: ids.person("ada") }) },
			context,
		);
		assert.equal(on?.ticks.includes("draw"), true);
	});

	it("clears the manual row by its tick's name now, its older row too (Astra, main's round 1)", async () => {
		const thing = await board(pi);
		const ada = { kind: "person", person: ids.person("ada") } as const;
		await store.putParty({ workspace: pi, party: ada, source: BY }, context);
		await store.setTick({ workspace: pi, thing, party: ada, tick: "draw", gives: true }, context);
		const gives = await w.host.get(
			Gives,
			{ workspace: pi, callerKey: callerKeyOf({ kind: "person", person: ids.person("ada") }) },
			context,
		);
		await w.reload(BOARD_PLUGIN, context, boardFacetOf(Board.evolve((e) => e.renameTick("draw", "paint"))));
		await until(gives.answers, (answers) => answers[thing]?.ticks.includes("paint") === true, within("v2", context));
		await store.setTick({ workspace: pi, thing, party: ada, tick: "paint" }, context);
		const answer = await store.answerOf(
			{ workspace: pi, thing, callerKey: callerKeyOf({ kind: "person", person: ids.person("ada") }) },
			context,
		);
		assert.equal(answer?.ticks.includes("paint") === true, false);
		assert.deepEqual(rowsOf(thing, ada), []);
		gives.release();
	});
});

describe("writing stored ticks back", () => {
	it("writes a party's older rows back at the version now with its next write; a reset leaves none", async () => {
		const thing = await board(pi);
		const ada = { kind: "person", person: ids.person("ada") } as const;
		await store.putParty({ workspace: pi, party: ada, source: BY }, context);
		await write(pi, thing, ada, ["draw", "read"], true);
		await write(pi, thing, ada, ["write"], false);
		const gives = await w.host.get(
			Gives,
			{ workspace: pi, callerKey: callerKeyOf({ kind: "person", person: ids.person("ada") }) },
			context,
		);
		await w.reload(BOARD_PLUGIN, context, boardFacetOf(Board.evolve((e) => e.renameTick("draw", "paint"))));
		await until(gives.answers, (answers) => answers[thing]?.version === 2, within("version 2", context));
		assert.deepEqual(rowsOf(thing, ada), ["!write/1", "draw/1", "read/1"]);
		// Paint given again under its name now: her rows are written back first, so it is one row, not two.
		await write(pi, thing, ada, ["paint"], true);
		assert.deepEqual(rowsOf(thing, ada), ["!write/2", "paint/2", "read/2"]);
		await write(pi, thing, ada, ["paint"]);
		assert.deepEqual(rowsOf(thing, ada), ["!write/2", "read/2"]);
		gives.release();
	});
});

describe("Make ticks (`setTicks` on a workspace's own thing)", () => {
	it("are given at a workspace itself only, naming a registered kind or workspace kind, to whom its makers admit", async () => {
		const team = await plain("Team");
		const ada = { kind: "person", person: ids.person("ada") } as const;
		const agents = { kind: "agents" } as const;
		await write(team, team, { kind: "everyone" }, [MAKE_ANY], true);
		await write(team, team, agents, [MAKE_ANY, makeTick(Board), makeTick(TestSession)], true);
		await write(team, team, ada, [makeTick(Login), makeTick(Plain)], true);
		await write(team, team, ada, [makeTick(Board)], false);
		assert.deepEqual(rowsOf(team, agents), [`${MAKE_ANY}/2`, `${makeTick(Board)}/2`, `${makeTick(TestSession)}/2`]);
		assert.deepEqual(rowsOf(team, ada), [`!${makeTick(Board)}/2`, `${makeTick(Plain)}/2`, `${makeTick(Login)}/2`]);
		// A kind or member only people make, to the agents; one only its plugin makes (Pi, the tools), to anyone.
		await assert.rejects(write(team, team, agents, [makeTick(Login)], true), /cannot be given/);
		await assert.rejects(write(team, team, agents, [makeTick(Plain)], true), /cannot be given/);
		await assert.rejects(write(team, team, ada, [makeTick(Tools)], true), /has no tick @make:test.tools/);
		await assert.rejects(write(team, team, ada, [makeTick(Pi)], true), /has no tick/);
		// Not registered: a name nobody registers, and the old form naming a family member.
		await assert.rejects(write(team, team, ada, ["@make:test.nothing"], true), /test\.nothing/);
		await assert.rejects(
			write(team, team, ada, ["@make:@earendil-works/p4-things.workspace/test.nothing"], true),
			/has no tick/,
		);
		// The internal tick `make` is never stored; a Make tick on a thing that is no workspace's own is no tick of it.
		await assert.rejects(write(team, team, ada, ["make"], true), /has no tick make/);
		const thing = await board(team);
		await assert.rejects(write(team, thing, ada, [makeTick(Board)], true), /has no tick @make:test.board/);
	});

	it("of an interface go to all, for one its owner registers or a registered kind implements", async () => {
		const Machine = testNames.interface("machine", { version: 1, ticks: { use: { label: label("use") } } });
		const Box = testNames.thing("box", { implements: Machine, version: 1, makers: "people", ticks: {} });
		const machines = defineFacet((host) => thingServer(host, Box, { implement: () => ({}) }));
		await w.close(context);
		w = await world(context, [{ name: "test-machines", facet: machines }]);
		store = await w.host.get(ThingsStore, {}, context);
		pi = (await store.workspaces.children.page({ parent: NO_PARENT }, 1, context)).items[0]!.workspace;
		const team = await plain("Team");
		// Its owner isn't installed: the kind implementing it names it. Each kind of it is capped by its own makers
		// where `makes` offers it, so the tick itself goes to the agents too.
		await write(team, team, { kind: "agents" }, [makeTick(Machine)], true);
		assert.deepEqual(rowsOf(team, { kind: "agents" }), [`${makeTick(Machine)}/2`]);
		await assert.rejects(write(team, team, { kind: "agents" }, ["@make:test.no-interface"], true), /has no tick/);
	});
});
