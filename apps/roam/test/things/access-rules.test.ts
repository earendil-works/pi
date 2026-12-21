// The access rules at a write's turn (`access-rules.ts`, through the store's checked writes): a caller the permission
// refuses gets that refusal whatever the target (no existence oracle), a caller it lets in the target's own refusal; a
// write racing a demotion is decided after it; a check reads the target's path and the caller's parties, never what is
// below.

import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it, type TestContext } from "node:test";
import {
	type Caller,
	BACKGROUND_CONTEXT as context,
	defineFacet,
	type Reference,
	type Role,
	type Source,
	until,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { ThingKinds } from "@earendil-works/pi-roam/v1/server";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import { ThingsStore } from "../../src/things/contract.server.ts";
import { NO_PARENT } from "../../src/things/tables.ts";
import type { World as TheWorld } from "../../src/things/world.ts";
import { BOARD_PATH, Board, TestArea } from "./kinds.ts";
import { type World, worldWithEngine } from "./world.ts";

const BY: Source = { kind: "plugin", plugin: ids.plugin("test.maker") };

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
	store.makeWorkspace({ kind: TestArea.name, workspace: parent, name, input: {}, by: BY }, context);

const board = (workspace: WorkspaceId, name: string) =>
	store.make({ kind: Board.name, workspace, name, input: {}, by: BY }, context);

/** A person with `role` in `workspace`, as a caller and a party. */
async function person(name: string, workspace: WorkspaceId, role: Role = "editor") {
	const id = await store.createPerson({ name, madeBy: BY }, context);
	const party = { kind: "person", person: id } as const;
	await store.setRole({ workspace, party, role, source: BY, by: BY }, context);
	const caller: Caller = party;
	return { caller, party };
}

describe("a checked write decides the caller's permission before its target", () => {
	it("a caller without the permission gets its refusal for a missing or wrong target, on every checked write", async () => {
		const team = await plain(pi, "Team");
		// A Viewer of Team: present, with no workspace tick that writes.
		const { caller, party } = await person("Ada", team, "viewer");
		const cases: [string, () => Promise<unknown>, RegExp][] = [
			["remove", () => store.remove({ workspace: team, thing: ids.thing("missing"), caller }, context), /no move/i],
			[
				"move",
				() => store.move({ workspace: team, from: pi, thing: ids.thing("missing"), caller }, context),
				/no move/i,
			],
			[
				"setRole",
				() =>
					store.setRole(
						{
							workspace: team,
							party: { kind: "group", group: ids.group("missing") },
							role: "editor",
							source: BY,
							by: BY,
							caller,
						},
						context,
					),
				/no share/i,
			],
			[
				"addToGroup",
				() =>
					store.addToGroup(
						{ group: ids.group("missing"), person: ids.person("missing"), source: BY, caller },
						context,
					),
				/not the manager/i,
			],
			[
				"invite",
				() =>
					store.createInvite(
						{ workspace: team, role: "editor", group: ids.group("missing"), by: BY, caller },
						context,
					),
				/no share/i,
			],
			[
				"make",
				() =>
					store.makeWorkspace(
						{
							kind: TestArea.name,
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
				/no move/i,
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
			// Astra 6, step 2 round 1: these wrote with no caller, refusing their structure before any permission.
			[
				"renameThing",
				() => store.rename({ thing: ids.thing("missing"), name: "x", from: { workspace: team, caller } }, context),
				/no rename/i,
			],
			[
				"setView",
				() =>
					store.setView(
						{ thing: ids.thing("missing"), view: ids.view(""), from: { workspace: team, caller } },
						context,
					),
				/no rename/i,
			],
			[
				"hideThing",
				() =>
					store.setSwitch(
						{ workspace: team, item: { kind: "thing", thing: ids.thing("missing") }, shown: false, caller },
						context,
					),
				/no hide/i,
			],
			[
				"setShowsThings",
				() => store.setDefaults({ workspace: team, showsThings: false, caller }, context),
				/no hide/i,
			],
			[
				"removeWorkspace",
				() => store.removeWorkspace({ parent: team, workspace: ids.workspace("missing"), caller }, context),
				/no move/i,
			],
			[
				"setPrivate",
				() => store.setPrivate({ workspace: ids.workspace("missing"), private: true, caller }, context),
				/no share/i,
			],
			[
				"revokeInvite",
				() => store.revokeInvite({ workspace: team, invite: "missing", removePeople: false, caller }, context),
				/no share/i,
			],
			[
				"renameGroup",
				() => store.renameGroup({ group: ids.group("missing"), name: "x", caller }, context),
				/not the manager/i,
			],
			[
				"removeMember",
				() => store.removeMember({ group: ids.group("missing"), person: ids.person("missing"), caller }, context),
				/not the manager/i,
			],
			[
				"removeGroup",
				() => store.removeGroup({ workspace: team, group: ids.group("missing"), caller }, context),
				/no share/i,
			],
		];
		for (const [write, call, permission] of cases) await assert.rejects(call(), permission, write);
	});

	it("a caller without Move moving a thing whose kind is uninstalled gets the permission's refusal", async () => {
		const team = await plain(pi, "Team");
		const { caller } = await person("Ada", team, "viewer");
		const thing = await board(pi, "b");
		await w.reload(
			BOARD_PATH,
			context,
			defineFacet(() => {}),
		);
		const kinds = await w.host.registry(ThingKinds, context);
		await until(kinds, (table) => !table.has(Board.name), context);
		await assert.rejects(store.move({ workspace: team, from: pi, thing, caller }, context), /no move/i);
	});

	it("a caller the permission lets in gets the target's own refusal", async () => {
		const team = await plain(pi, "Team");
		const { caller } = await person("Ada", team, "admin");
		await assert.rejects(
			store.setArchived({ parent: team, workspace: ids.workspace("missing"), archived: true, caller }, context),
			/is not a workspace below/,
		);
		// Server code skips the permission: the structure decides.
		await assert.rejects(store.remove({ workspace: team, thing: ids.thing("missing") }, context), /missing/);
		await assert.rejects(
			store.createInvite({ workspace: team, role: "editor", group: ids.group("missing"), by: BY }, context),
			/no group missing/,
		);
	});
});

describe("a checked write at its turn", () => {
	it("a move racing a demotion asked before it is refused; asked without it, it goes", async () => {
		const team = await plain(pi, "Team");
		// Admin: Share at `from` too, which moving a thing asks.
		const { caller, party } = await person("Ada", pi, "admin");
		const [first, second] = [await board(pi, "first"), await board(pi, "second")];
		await store.move({ workspace: team, from: pi, thing: first, caller }, context);
		// Both asked in one turn: the demotion commits first, the move's check reads it.
		const demoted = store.setRole({ workspace: pi, party, role: "viewer", source: BY, by: BY }, context);
		const moved = store.move({ workspace: team, from: pi, thing: second, caller }, context);
		await demoted;
		await assert.rejects(moved, /no move/i);
		assert.equal(engine.c.places.get({ thing: second })?.workspace, pi);
	});

	it("a check reads the target's path and the caller's parties, never the workspaces below", async (t) => {
		const team = await plain(pi, "Team");
		// Admin: Share at `from` too, which moving a thing asks.
		const { caller, party } = await person("Ada", pi, "admin");
		const below: string[] = [];
		for (let i = 0; i < 16; i++) {
			const child = await plain(team, `c${i}`);
			below.push(child);
			await board(child, `b${i}`);
			await store.setRole({ workspace: child, party, role: "editor", source: BY, by: BY }, context);
		}
		const plan = await board(pi, "plan");
		const reads = countCheckReads(t, engine);
		await store.move({ workspace: team, from: pi, thing: plan, caller }, context);
		// Nothing below Team, no list of children: the path (Pi, Team), the thing, the caller's parties.
		assert.deepEqual(
			below.filter((child) => reads.some((one) => one.includes(child))),
			[],
		);
		const path = new Set<string>([pi, team]);
		assert.deepEqual(
			reads.filter(
				(one) =>
					one.startsWith("workspaces.children") || (one.startsWith("links.here") && !path.has(one.split(" ")[1]!)),
			),
			[],
		);
		assert.ok(reads.some((one) => one.startsWith("roles.get")));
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
