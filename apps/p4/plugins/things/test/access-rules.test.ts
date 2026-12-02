// The access rules at a write's turn (`access-rules.ts`, through the store's checked writes): a caller the permission
// refuses gets that refusal whatever the target (no existence oracle), a caller it lets in the target's own refusal; a
// write racing a revocation is decided after it; a check reads the target's path and the caller's parties, never what
// is below.

import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it, mock } from "node:test";
import { BACKGROUND_CONTEXT as context, type Reference } from "@earendil-works/p4/v1";
import { ThingsStore } from "../contract.server.ts";
import type { Caller, Party, Source } from "../contract.ts";
import { World as TheWorld } from "../world.ts";
import { Board } from "./kinds.ts";
import { type World, world } from "./world.ts";

const BY: Source = { kind: "plugin", plugin: "test" };

let w: World;
let store: Reference<typeof ThingsStore>;
let engine: TheWorld;
let pi: string;

beforeEach(async () => {
	// The store's World, as it opens (its first commit): its caches are what the checks read through their step.
	const flush = mock.method(TheWorld.prototype, "apply");
	w = await world(context);
	engine = flush.mock.calls[0]!.this as TheWorld;
	flush.mock.restore();
	store = await w.host.get(ThingsStore, {}, context);
	pi = (await store.workspaces.children.page({ parent: "" }, 1, context)).items[0]!.workspace;
});

afterEach(() => w.close(context));

const plain = (parent: string, name: string) =>
	store.makeWorkspace({ kind: "things.plain", workspace: parent, name, input: {}, by: BY }, context);

const board = (workspace: string, name: string) =>
	store.make({ kind: Board.name, workspace, name, input: {}, by: BY }, context);

/** A person put into `workspace`, as a caller and a party. */
async function person(name: string, workspace: string) {
	const id = await store.createPerson({ name, madeBy: BY }, context);
	const party = { kind: "person", person: id } as const;
	await store.putParty({ workspace, party, source: BY }, context);
	const caller: Caller = party;
	return { caller, party };
}

/** Gives `party` the workspace ticks `ticks` at `workspace` itself. */
const give = (workspace: string, party: Party, ticks: readonly string[]) =>
	store.setTicks(
		{ source: BY, ticks: ticks.map((tick) => ({ workspace, thing: workspace, party, tick, gives: true })) },
		context,
	);

describe("a checked write decides the caller's permission before its target", () => {
	it("a caller without the permission gets its refusal for a missing or wrong target, on every checked write", async () => {
		const team = await plain(pi, "Team");
		const { caller, party } = await person("Ada", team);
		const cases: [string, () => Promise<unknown>, RegExp][] = [
			["link", () => store.link({ workspace: team, thing: "missing", caller }, context), /no Link where/],
			[
				"move",
				() => store.move({ workspace: team, from: pi, thing: "missing", caller }, context),
				/no Link where .* is and here/,
			],
			[
				"setTick",
				() =>
					store.setTick({ workspace: team, thing: "missing", party, tick: "read", gives: true, caller }, context),
				/is not available in/,
			],
			[
				"putParty",
				() =>
					store.putParty(
						{ workspace: "missing", party: { kind: "group", group: "missing" }, source: BY, caller },
						context,
					),
				/is not offered to the caller/,
			],
			[
				"addToGroup",
				() => store.addToGroup({ group: "missing", person: "missing", source: BY, caller }, context),
				/is not offered to the caller/,
			],
			[
				"invite",
				() =>
					store.createInvite(
						{ workspace: team, name: "x", role: "member", group: "missing", by: BY, caller },
						context,
					),
				/may not add people/,
			],
			[
				"make",
				() =>
					store.makeWorkspace(
						{ kind: "things.plain", workspace: "missing", name: "x", input: {}, by: party, caller },
						context,
					),
				/no Make for/,
			],
			[
				"setArchived",
				() => store.setArchived({ parent: team, thing: "missing", archived: true, by: BY, caller }, context),
				/no Link in/,
			],
			[
				"setMark",
				() =>
					store.setMark(
						{
							person: party.person,
							workspace: team,
							row: "missing",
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

	it("a caller the permission lets in gets the target's own refusal", async () => {
		const team = await plain(pi, "Team");
		const { caller, party } = await person("Ada", team);
		await give(team, party, ["link", "managePeople"]);
		await assert.rejects(
			store.setArchived({ parent: team, thing: "missing", archived: true, by: BY, caller }, context),
			/is not a workspace right below/,
		);
		// Server code skips the permission: the structure decides.
		await assert.rejects(store.link({ workspace: team, thing: "missing" }, context), /no thing missing/);
		await assert.rejects(
			store.createInvite({ workspace: team, name: "x", role: "member", group: "missing", by: BY }, context),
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
		const read = new Set<string>();
		for (const cache of [engine.c.links, engine.c.members, engine.c.switches, engine.c.ticks] as const) {
			const index = cache.index.bind(cache) as (name: string) => { get(workspace: string): unknown };
			t.mock.method(cache, "index", (name: string) => {
				const entries = index(name);
				if (name !== "here") return entries;
				// The entry reads counted by workspace; every other member the index's own.
				return new Proxy(entries, {
					get: (target, key) => {
						if (key === "get") {
							return (workspace: string) => {
								read.add(workspace);
								return target.get(workspace);
							};
						}
						const value = Reflect.get(target, key);
						return typeof value === "function" ? value.bind(target) : value;
					},
				});
			});
		}
		await store.link({ workspace: team, thing: plan, caller }, context);
		assert.deepEqual(
			below.filter((child) => read.has(child)),
			[],
		);
		assert.ok(
			[...read].every((workspace) => workspace === pi || workspace === team),
			[...read].join(),
		);
	});
});
