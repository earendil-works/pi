// The access rules at a write's turn (`access-rules.ts`, through the store's checked writes): a caller the permission
// refuses gets that refusal whatever the target (no existence oracle), a caller it lets in the target's own refusal; a
// write racing a revocation is decided after it; a check reads the target's path and the caller's parties, never what
// is below.

import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it, type TestContext } from "node:test";
import {
	BACKGROUND_CONTEXT as context,
	defineFacet,
	type Reference,
	until,
	type WorkspaceId,
} from "@earendil-works/p4/v1";
import { ids } from "@earendil-works/p4/v1/testing";
import { ThingKinds, ThingsStore } from "../contract.server.ts";
import type { Caller, Party, Source } from "../contract.ts";
import { NO_PARENT } from "../tables.ts";
import type { World as TheWorld } from "../world.ts";
import { BOARD_PLUGIN, Board } from "./kinds.ts";
import { type World, worldWithEngine } from "./world.ts";

const BY: Source = { kind: "plugin", plugin: ids.plugin("test") };

let w: World;
let store: Reference<typeof ThingsStore>;
let engine: TheWorld;
let pi: WorkspaceId;

beforeEach(async () => {
	// The store's World: its caches are what the checks read through their step.
	({ w, engine } = await worldWithEngine(context));
	store = await w.host.get(ThingsStore, {}, context);
	pi = (await store.workspaces.children.page({ parent: NO_PARENT }, 1, context)).items[0]!.workspace;
});

afterEach(() => w.close(context));

const plain = (parent: WorkspaceId, name: string) =>
	store.makeWorkspace(
		{ kind: ids.kind("@earendil-works/p4-things.plain"), workspace: parent, name, input: {}, by: BY },
		context,
	);

const board = (workspace: WorkspaceId, name: string) =>
	store.make({ kind: Board.name, workspace, name, input: {}, by: BY }, context);

/** A person put into `workspace`, as a caller and a party. */
async function person(name: string, workspace: WorkspaceId) {
	const id = await store.createPerson({ name, madeBy: BY }, context);
	const party = { kind: "person", person: id } as const;
	await store.putParty({ workspace, party, source: BY }, context);
	const caller: Caller = party;
	return { caller, party };
}

/** Gives `party` the workspace ticks `ticks` at `workspace` itself. */
const give = (workspace: WorkspaceId, party: Party, ticks: readonly string[]) =>
	store.setTicks(
		{ source: BY, ticks: ticks.map((tick) => ({ workspace, thing: workspace, party, tick, gives: true })) },
		context,
	);

describe("a checked write decides the caller's permission before its target", () => {
	it("a caller without the permission gets its refusal for a missing or wrong target, on every checked write", async () => {
		const team = await plain(pi, "Team");
		const { caller, party } = await person("Ada", team);
		const cases: [string, () => Promise<unknown>, RegExp][] = [
			["link", () => store.link({ workspace: team, thing: ids.thing("missing"), caller }, context), /no Link where/],
			[
				"move",
				() => store.move({ workspace: team, from: pi, thing: ids.thing("missing"), caller }, context),
				/no Link where .* is and here/,
			],
			[
				"setTick",
				() =>
					store.setTick(
						{ workspace: team, thing: ids.thing("missing"), party, tick: "read", gives: true, caller },
						context,
					),
				/is not available in/,
			],
			[
				"putParty",
				() =>
					store.putParty(
						{
							workspace: ids.workspace("missing"),
							party: { kind: "group", group: ids.group("missing") },
							source: BY,
							caller,
						},
						context,
					),
				/is not offered to the caller/,
			],
			[
				"addToGroup",
				() =>
					store.addToGroup(
						{ group: ids.group("missing"), person: ids.person("missing"), source: BY, caller },
						context,
					),
				/is not offered to the caller/,
			],
			[
				"invite",
				() =>
					store.createInvite(
						{ workspace: team, role: "member", group: ids.group("missing"), by: BY, caller },
						context,
					),
				/may not add people/,
			],
			[
				"make",
				() =>
					store.makeWorkspace(
						{
							kind: ids.kind("@earendil-works/p4-things.plain"),
							workspace: ids.workspace("missing"),
							name: "x",
							input: {},
							by: party,
							caller,
						},
						context,
					),
				/no Make for/,
			],
			[
				"setArchived",
				() =>
					store.setArchived(
						{ parent: team, workspace: ids.workspace("missing"), archived: true, caller },
						context,
					),
				/no Link in/,
			],
			[
				"setMark",
				() =>
					store.setMark(
						{
							person: party.person,
							workspace: team,
							row: ids.thing("missing"),
							mark: "test.none",
							value: true,
						},
						context,
					),
				/is not given in/,
			],
		];
		for (const [write, call, permission] of cases) await assert.rejects(call(), permission, write);
	});

	it("a caller without Link linking or moving a thing whose kind is uninstalled gets the permission's refusal", async () => {
		const team = await plain(pi, "Team");
		const { caller } = await person("Ada", team);
		const thing = await board(pi, "b");
		await w.reload(
			BOARD_PLUGIN,
			context,
			defineFacet(() => {}),
		);
		const kinds = await w.host.registry(ThingKinds, context);
		await until(kinds, (table) => !table.has(Board.name), context);
		await assert.rejects(store.link({ workspace: team, thing, caller }, context), /no Link where/);
		await assert.rejects(
			store.move({ workspace: team, from: pi, thing, caller }, context),
			/no Link where .* is and here/,
		);
	});

	it("a caller the permission lets in gets the target's own refusal", async () => {
		const team = await plain(pi, "Team");
		const { caller, party } = await person("Ada", team);
		await give(team, party, ["link", "managePeople"]);
		await assert.rejects(
			store.setArchived({ parent: team, workspace: ids.workspace("missing"), archived: true, caller }, context),
			/is not a workspace below/,
		);
		// Server code skips the permission: the structure decides.
		await assert.rejects(store.link({ workspace: team, thing: ids.thing("missing") }, context), /no thing missing/);
		await assert.rejects(
			store.createInvite({ workspace: team, role: "member", group: ids.group("missing"), by: BY }, context),
			/no group missing/,
		);
	});
});

describe("a checked write at its turn", () => {
	it("a link racing a revocation asked before it is refused; asked without it, it goes", async () => {
		const team = await plain(pi, "Team");
		const { caller, party } = await person("Ada", team);
		await store.putParty({ workspace: pi, party, source: BY }, context);
		await give(pi, party, ["link"]);
		await give(team, party, ["link"]);
		const [first, second] = [await board(pi, "first"), await board(pi, "second")];
		await store.link({ workspace: team, thing: first, caller }, context);
		// Both asked in one turn: the revocation commits first, the link's check reads it.
		const revoked = store.setTicks(
			{
				source: BY,
				ticks: [
					{ workspace: pi, thing: pi, party, tick: "link" },
					{ workspace: team, thing: team, party, tick: "link" },
				],
			},
			context,
		);
		const linked = store.link({ workspace: team, thing: second, caller }, context);
		await revoked;
		await assert.rejects(linked, /no Link where/);
		assert.equal(engine.c.links.get({ workspace: team, thing: second }), undefined);
	});

	it("a check reads the target's path and the caller's parties, never the workspaces below", async (t) => {
		const team = await plain(pi, "Team");
		const { caller, party } = await person("Ada", team);
		await store.putParty({ workspace: pi, party, source: BY }, context);
		await give(pi, party, ["link"]);
		await give(team, party, ["link"]);
		const below: string[] = [];
		for (let i = 0; i < 16; i++) {
			const child = await plain(team, `c${i}`);
			below.push(child);
			await board(child, `b${i}`);
			await store.putParty({ workspace: child, party, source: BY }, context);
		}
		const plan = await board(pi, "plan");
		const reads = countCheckReads(t, engine);
		await store.link({ workspace: team, thing: plan, caller }, context);
		const named = new Map([
			[pi, "pi"],
			[team, "team"],
			[plan, "plan"],
			[caller.kind === "person" ? caller.person : "", "ada"],
		]);
		const read = reads.map((one) => one.replace(/[0-9a-f-]{36}/g, (id) => named.get(id) ?? `unknown ${id}`));
		// The caller's parties: their person and their groups, read once per question asked (the permission, the
		// target's answer).
		assert.deepEqual(
			read.filter((one) => one.startsWith("persons.") || one.startsWith("groupMembers.")),
			["groupMembers.byPerson ada", "persons.get ada", "groupMembers.byPerson ada", "persons.get ada"],
		);
		// The target's path (Pi, Team): each workspace's line and its four tables once (a memo for the one check),
		// the thing and its links there; nothing below, no other workspace, no list of children.
		assert.deepEqual(read.filter((one) => !one.startsWith("persons.") && !one.startsWith("groupMembers.")).sort(), [
			"links.get pi,plan",
			"links.get team,plan",
			"links.here pi",
			"links.here team",
			"members.here pi",
			"members.here team",
			"switches.here pi",
			"switches.here team",
			"things.get plan",
			"things.get plan",
			"ticks.here pi",
			"ticks.here team",
			"workspaces.get pi",
			"workspaces.get pi",
			"workspaces.get pi",
			"workspaces.get pi",
			"workspaces.get team",
			"workspaces.get team",
			"workspaces.get team",
		]);
		assert.deepEqual(
			below.filter((child) => reads.some((one) => one.includes(child))),
			[],
		);
	});
});

/**
 * Every read a step check makes through its `read` (the caches' views through the step), as `<cache>.get <key>` and
 * `<cache>.<index> <values>`: what a check's cost is. The views are Chord's (`CacheView`), made by each cache's
 * `chord.cache.viewAt` method, which is wrapped here.
 */
function countCheckReads(t: TestContext, engine: TheWorld): string[] {
	const reads: string[] = [];
	for (const [name, cache] of Object.entries(engine.c)) {
		// Chord's own symbol of a cache's step view (internal, not exported), found by its description: renamed, this
		// throws below at once rather than counting nothing.
		const viewAt = Object.getOwnPropertySymbols(Object.getPrototypeOf(cache)).find(
			(symbol) => symbol.description === "chord.cache.viewAt",
		)!;
		const make = (cache as unknown as Record<symbol, (...args: unknown[]) => object>)[viewAt]!;
		t.mock.method(
			cache,
			viewAt as never,
			((...args: unknown[]) => {
				const view = make.apply(cache, args) as {
					get(key: object): unknown;
					index(index: string): { get(...values: unknown[]): ReadonlyMap<unknown, unknown> };
				};
				return {
					get: (key: object) => {
						reads.push(`${name}.get ${Object.values(key).join(",")}`);
						return view.get(key);
					},
					index: (index: string) => ({
						get: (...values: unknown[]) => {
							reads.push(`${name}.${index} ${values.join(",")}`);
							return view.index(index).get(...values);
						},
					}),
				};
			}) as never,
		);
	}
	return reads;
}
