// Tick rows (`ticks.ts`, item 112, target §11, §23): one row per tick, given only where the thing is linked, withheld
// anywhere, removed with `gives` left out; a tick the kind lacks, or one for another audience, refused; all of one
// write or none; a link starts with the kind's default ticks (but those `without` names) and linking again changes
// nothing; a kind of one workspace is linked once; `setTick` replaces every source's row of a cell, under its name now;
// a party's older rows are written back at the version now with its next write (a reset leaves none, a withheld row
// stays withheld). Make ticks are rows at a workspace's own thing only, naming a registered kind or installed family
// member, given to whom its `makers` admit (none for a plugin's); the internal tick `make` is never written.

import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context, defineFacet, obj, type Reference, until } from "@earendil-works/p4/v1";
import { within } from "../../../test/until.ts";
import { Gives, ThingsStore } from "../contract.server.ts";
import type { Party, Source } from "../contract.ts";
import { defineThingFamily, familyMemberParts } from "../family.ts";
import { defineThing } from "../kind.ts";
import { MAKE_ANY, makeTick } from "../makes.ts";
import { thingFamilyMemberServer, thingServer } from "../thing-server.ts";
import { Pi, Plain, WorkspaceKind } from "../workspace.ts";
import { BOARD_PLUGIN, Board, boardFacetOf, Login, TestSession, Tools } from "./kinds.ts";
import { type World, world } from "./world.ts";

const BY: Source = { kind: "plugin", plugin: "test" };
const label = (key: string) => ({ namespace: "test", key, params: [] });

let w: World;
let store: Reference<typeof ThingsStore>;
let pi: string;

beforeEach(async () => {
	w = await world(context);
	store = await w.host.get(ThingsStore, {}, context);
	pi = (await store.workspaces.children.page({ parent: "" }, 1, context)).items[0]!.workspace;
});

afterEach(() => w.close(context));

/** A board in `workspace`, by a plugin. */
const board = (workspace: string) => store.make({ kind: Board.name, name: "b", workspace, input: {}, by: BY }, context);

/** A plain workspace under Pi. */
const plain = (name: string) =>
	store.make(
		{ kind: "things.workspace", familyMember: "things.plain", workspace: pi, name, input: {}, by: BY },
		context,
	);

/** Writes `party`'s rows of `ticks` on `thing` in `at` as `source` (`gives` left out: removed). */
const write = (at: string, thing: string, party: Party, ticks: string[], gives?: boolean, source: Source = BY) =>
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

/** The stored rows of `party` on `thing`: `tick/version` (`!` for a withheld one), sorted. */
const rowsOf = (thing: string, party: Party) =>
	w
		.rows("ticks")
		.filter((row) => row.thing === thing && String(row.party) === JSON.stringify(party))
		.map((row) => `${row.gives === 1 ? "" : "!"}${row.tick}/${row.version}`)
		.sort();

describe("tick rows (item 112)", () => {
	it("are one per tick: given only where linked, withheld anywhere, removed with `gives` left out", async () => {
		const team = await plain("Team");
		const thing = await board(pi);
		const party = { kind: "group", group: "g" } as const;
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
		const ada = { kind: "person", person: "ada" } as const;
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
		const parties = (at: string) =>
			w
				.rows("ticks")
				.filter((row) => row.thing === thing && row.workspace === at)
				.map((row) => `${JSON.parse(String(row.party)).kind} ${row.tick}`)
				.sort();
		assert.deepEqual(parties(team), ["agents read", "everyone read"]);
		await store.link({ workspace: club, thing, without: { agents: "all" } }, context);
		assert.deepEqual(parties(club), ["everyone read"]);
		await assert.rejects(store.link({ workspace: team, thing: "none" }, context), /no thing none/);
	});

	it("links a kind of one workspace in one only", async (t) => {
		const Single = defineThing("test.single", {
			version: 1,
			workspaces: "one",
			ticks: { use: { label: label("use") } },
		});
		const at = await world(context, [
			{ name: "single", facet: defineFacet((host) => thingServer(host, Single, { implement: () => ({}) })) },
		]);
		t.after(() => at.close(context));
		const things = await at.host.get(ThingsStore, {}, context);
		const root = (await things.workspaces.children.page({ parent: "" }, 1, context)).items[0]!.workspace;
		const team = await things.make(
			{ kind: "things.workspace", familyMember: "things.plain", workspace: root, name: "T", input: {}, by: BY },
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

describe("a cell (`setTick`)", () => {
	it("replaces every source's row of a party's tick with one, or none", async () => {
		const thing = await board(pi);
		const ada = { kind: "person", person: "ada" } as const;
		await write(pi, thing, ada, ["draw"], true);
		await write(pi, thing, ada, ["draw"], true, { kind: "plugin", plugin: "other" });
		const editor: Source = { kind: "person", person: "mario" };
		await store.setTick({ workspace: pi, thing, party: ada, tick: "draw", gives: false, source: editor }, context);
		assert.deepEqual(rowsOf(thing, ada), ["!draw/1"]);
		await store.setTick({ workspace: pi, thing, party: ada, tick: "draw", source: editor }, context);
		assert.deepEqual(rowsOf(thing, ada), []);
	});

	it("resets all sources of a cell by its tick's name now, its older rows too (Astra, main's round 1)", async () => {
		const thing = await board(pi);
		const ada = { kind: "person", person: "ada" } as const;
		await store.putParty({ workspace: pi, party: ada, source: BY }, context);
		await write(pi, thing, ada, ["draw"], true);
		const gives = await w.host.get(Gives, { workspace: pi, caller: "person:ada" }, context);
		await w.reload(BOARD_PLUGIN, context, boardFacetOf(Board.evolve((e) => e.renameTick("draw", "paint"))));
		await until(gives.answers, (answers) => answers[thing]?.ticks.includes("paint") === true, within("v2", context));
		await store.setTick(
			{ workspace: pi, thing, party: ada, tick: "paint", source: { kind: "plugin", plugin: "editor" } },
			context,
		);
		const answer = await store.answerOf({ workspace: pi, thing, caller: "person:ada" }, context);
		assert.equal(answer?.ticks.includes("paint"), false);
		assert.deepEqual(rowsOf(thing, ada), []);
		gives.release();
	});
});

describe("writing stored ticks back", () => {
	it("writes a party's older rows back at the version now with its next write; a reset leaves none", async () => {
		const thing = await board(pi);
		const ada = { kind: "person", person: "ada" } as const;
		await store.putParty({ workspace: pi, party: ada, source: BY }, context);
		await write(pi, thing, ada, ["draw", "read"], true);
		await write(pi, thing, ada, ["write"], false);
		const gives = await w.host.get(Gives, { workspace: pi, caller: "person:ada" }, context);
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
	it("are given at a workspace itself only, naming a registered kind or installed member, to whom its makers admit", async () => {
		const team = await plain("Team");
		const ada = { kind: "person", person: "ada" } as const;
		const agents = { kind: "agents" } as const;
		await write(team, team, { kind: "everyone" }, [MAKE_ANY], true);
		await write(team, team, agents, [MAKE_ANY, makeTick(Board), makeTick(WorkspaceKind, TestSession)], true);
		await write(team, team, ada, [makeTick(Login), makeTick(WorkspaceKind, Plain)], true);
		await write(team, team, ada, [makeTick(Board)], false);
		assert.deepEqual(rowsOf(team, agents), [
			`${MAKE_ANY}/1`,
			`${makeTick(Board)}/1`,
			`${makeTick(WorkspaceKind, TestSession)}/1`,
		]);
		assert.deepEqual(rowsOf(team, ada), [
			`!${makeTick(Board)}/1`,
			`${makeTick(Login)}/1`,
			`${makeTick(WorkspaceKind, Plain)}/1`,
		]);
		// A kind or member only people make, to the agents; one only its plugin makes (Pi, the tools), to anyone.
		await assert.rejects(write(team, team, agents, [makeTick(Login)], true), /cannot be given/);
		await assert.rejects(write(team, team, agents, [makeTick(WorkspaceKind, Plain)], true), /cannot be given/);
		await assert.rejects(write(team, team, ada, [makeTick(Tools)], true), /has no tick @make:test.tools/);
		await assert.rejects(write(team, team, ada, [makeTick(WorkspaceKind, Pi)], true), /has no tick/);
		// Not registered: a kind (refused as any unknown kind), a member.
		await assert.rejects(write(team, team, ada, ["@make:test.nothing"], true), /test\.nothing/);
		await assert.rejects(write(team, team, ada, ["@make:things.workspace/test.nothing"], true), /has no tick/);
		// The internal tick `make` is never stored; a Make tick on a thing that is no workspace's own is no tick of it.
		await assert.rejects(write(team, team, ada, ["make"], true), /has no tick make/);
		const thing = await board(team);
		await assert.rejects(write(team, thing, ada, [makeTick(Board)], true), /has no tick @make:test.board/);
	});

	it("of a family member go to whom both its kind's and its own makers admit", async () => {
		const Crew = defineThingFamily("test.crew", {
			version: 1,
			makers: "people",
			ticks: { use: { label: label("use") } },
			familyMembers: familyMemberParts<{ server: object; worker: object; page: object }>(),
		});
		const Hand = Crew.familyMember("test.hand", { version: 1, makers: "anyone", config: obj({}), input: obj({}) });
		const crew = defineFacet((host) => {
			thingServer(host, Crew, { implement: () => ({}) });
			thingFamilyMemberServer(host, Hand, {});
		});
		await w.close(context);
		w = await world(context, [{ name: "test-crew", facet: crew }]);
		store = await w.host.get(ThingsStore, {}, context);
		pi = (await store.workspaces.children.page({ parent: "" }, 1, context)).items[0]!.workspace;
		const team = await plain("Team");
		await write(team, team, { kind: "everyone" }, [makeTick(Crew, Hand)], true);
		// The member anyone makes is capped by its family, only people make: never to the agents.
		await assert.rejects(write(team, team, { kind: "agents" }, [makeTick(Crew, Hand)], true), /cannot be given/);
	});
});
