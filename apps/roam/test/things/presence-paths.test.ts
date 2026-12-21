// The paths to presence (`presence-paths.ts`, through the World's `attachOnPath`; target §8, "Inert ancestors"): a
// workspace is on an asker's paths when it is at or above one where a role row of their parties puts them and they
// are present there (or the place of a thing whose row lets them in); built at the first hold in O(rows x depth) keyed
// reads (each row its own seed, never a search of the asker's parties), built again by a change of their parties'
// rows, told in that commit, and ended with the World.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { WorkspaceId } from "@earendil-works/pi-roam/v1";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import { managedByKey, partyKey, sourceKey } from "../../src/things/contract.ts";
import { thingsPlugin } from "../../src/things/plugin.ts";
import { probe } from "./world-probe.ts";

const by = { kind: "plugin", plugin: ids.plugin("test.maker") } as const;
const ann = {
	person: ids.person("ann"),
	name: "Ann",
	owner: 0,
	madeBy: by,
	madeByKey: sourceKey({ kind: "plugin", plugin: ids.plugin("test.maker") }),
} as const;
const asker = { kind: "person", person: ids.person("ann") } as const;

/** An observer of a value: what it was told last, and whether it ended. */
function observer() {
	const seen: { value: unknown; ended: boolean } = { value: undefined, ended: false };
	return {
		seen,
		advance: (call: { readonly kind: string; readonly value?: unknown }) => {
			if (call.kind === "value") seen.value = call.value;
		},
		end: () => {
			seen.ended = true;
		},
	};
}

describe("an asker's paths to presence", () => {
	it("hold every workspace at or above a member row's, where the asker is present, and nothing beside", async (t) => {
		const { world, put, write, tables } = await probe(t);
		await write((tx) => {
			put.line(tx, ids.workspace("pi"));
			put.line(tx, ids.workspace("a"), ids.workspace("pi"));
			put.line(tx, ids.workspace("c"), ids.workspace("a"));
			put.line(tx, ids.workspace("b"), ids.workspace("pi"));
			tx.put(tables.persons, ann);
			put.role(tx, ids.workspace("c"), { kind: "person", person: ids.person("ann") }, "editor");
		});
		const on = async (workspace: WorkspaceId) => {
			const held = (await world.attachOnPath(workspace, asker, observer()))!;
			held.detach();
			return held.value;
		};
		assert.deepEqual(
			[
				await on(ids.workspace("pi")),
				await on(ids.workspace("a")),
				await on(ids.workspace("c")),
				await on(ids.workspace("b")),
			],
			[true, true, true, false],
		);
	});

	it("follow a put-in and a take-out, told in that commit", async (t) => {
		const { world, put, write, tables } = await probe(t);
		await write((tx) => {
			put.line(tx, ids.workspace("pi"));
			put.line(tx, ids.workspace("a"), ids.workspace("pi"));
			put.line(tx, ids.workspace("c"), ids.workspace("a"));
			tx.put(tables.persons, ann);
		});
		const seen = observer();
		const held = (await world.attachOnPath(ids.workspace("a"), asker, seen))!;
		assert.equal(held.value, false);
		await write((tx) => put.role(tx, ids.workspace("c"), { kind: "person", person: ids.person("ann") }, "editor"));
		assert.equal(seen.seen.value, true);
		await write((tx) =>
			tx.delete(tables.roles, {
				at: ids.workspace("c"),
				partyKey: partyKey({ kind: "person", person: ids.person("ann") }),
			}),
		);
		assert.equal(seen.seen.value, false);
		held.detach();
	});

	it("leave out a group's row where the person's own None row removes them", async (t) => {
		const { world, put, write, tables } = await probe(t);
		await write((tx) => {
			put.line(tx, ids.workspace("pi"));
			put.line(tx, ids.workspace("a"), ids.workspace("pi"));
			put.line(tx, ids.workspace("c"), ids.workspace("a"));
			tx.put(tables.persons, ann);
			tx.put(tables.groups, {
				group: ids.group("crew"),
				name: "Crew",
				managedBy: { kind: "people" },
				managedByKey: managedByKey({ kind: "people" }),
			});
			tx.put(tables.groupMembers, {
				group: ids.group("crew"),
				person: ids.person("ann"),
				source: by,
				sourceKey: sourceKey({ kind: "plugin", plugin: ids.plugin("test.maker") }),
				byKey: sourceKey({ kind: "plugin", plugin: ids.plugin("test.maker") }),
			});
			put.role(tx, ids.workspace("c"), { kind: "group", group: ids.group("crew") }, "editor");
			put.role(tx, ids.workspace("c"), { kind: "person", person: ids.person("ann") }, "none");
		});
		const held = (await world.attachOnPath(ids.workspace("a"), asker, observer()))!;
		assert.equal(held.value, false);
		held.detach();
	});

	// Astra 2, round 1: each row is its own seed; a search of the parties per row was quadratic.
	it("are built in reads linear in the asker's memberships at a fixed depth", async (t) => {
		const { world, put, write, tables, caches } = await probe(t);
		const reads = t.mock.method(caches.roles, "get");
		await write((tx) => {
			put.line(tx, ids.workspace("pi"));
			tx.put(tables.persons, ann);
		});
		const counts: number[] = [];
		for (const size of [16, 32]) {
			await write((tx) => {
				for (let i = size === 16 ? 0 : 16; i < size; i++) {
					const group = ids.group(`g${i}`);
					const workspace = ids.workspace(`s${i}`);
					put.line(tx, workspace, ids.workspace("pi"));
					tx.put(tables.groups, {
						group: group,
						name: group,
						managedBy: { kind: "workspace", workspace },
						managedByKey: managedByKey({ kind: "workspace", workspace }),
					});
					tx.put(tables.groupMembers, {
						group: group,
						person: ids.person("ann"),
						source: by,
						sourceKey: sourceKey({ kind: "plugin", plugin: ids.plugin("test.maker") }),
						byKey: sourceKey({ kind: "plugin", plugin: ids.plugin("test.maker") }),
					});
					put.role(tx, workspace, { kind: "group", group: group }, "editor");
				}
			});
			const before = reads.mock.callCount();
			const held = (await world.attachOnPath(ids.workspace("pi"), asker, observer()))!;
			assert.equal(held.value, true);
			counts.push(reads.mock.callCount() - before);
			held.detach();
		}
		assert.ok(counts[1]! <= counts[0]! * 2 + 2, `16 then 32 memberships: ${counts.join(" then ")} role reads`);
	});

	it("are built once per change that can move them: none for another's rows", async (t) => {
		const { world, put, write, tables, count } = await probe(t);
		await write((tx) => {
			put.line(tx, ids.workspace("pi"));
			put.line(tx, ids.workspace("a"), ids.workspace("pi"));
			tx.put(tables.persons, ann);
			tx.put(tables.persons, { ...ann, person: ids.person("bo"), name: "Bo" });
			put.role(tx, ids.workspace("a"), { kind: "person", person: ids.person("ann") }, "editor");
		});
		const held = (await world.attachOnPath(ids.workspace("pi"), asker, observer()))!;
		const built = count(thingsPlugin.id("world-paths"));
		await write((tx) => put.role(tx, ids.workspace("a"), { kind: "person", person: ids.person("bo") }, "editor"));
		assert.equal(count(thingsPlugin.id("world-paths")), built);
		await write((tx) => put.line(tx, ids.workspace("b"), ids.workspace("a")));
		await write((tx) => put.role(tx, ids.workspace("b"), { kind: "person", person: ids.person("ann") }, "editor"));
		assert.equal(count(thingsPlugin.id("world-paths")), built + 1);
		held.detach();
	});

	it("put a thing's place on the path of a person with a row on the thing alone", async (t) => {
		const { world, put, write, tables } = await probe(t);
		await write((tx) => {
			put.line(tx, ids.workspace("pi"));
			put.line(tx, ids.workspace("a"), ids.workspace("pi"));
			put.line(tx, ids.workspace("c"), ids.workspace("a"));
			tx.put(tables.persons, ann);
			put.board(tx, ids.thing("plan"), ids.workspace("c"));
		});
		const seen = observer();
		const held = (await world.attachOnPath(ids.workspace("a"), asker, seen))!;
		assert.equal(held.value, false);
		await write((tx) => put.role(tx, ids.thing("plan"), asker, "viewer"));
		assert.equal(seen.seen.value, true);
		held.detach();
	});

	// Astra 7, round 1: the World's close ended its other sources' observers, not these.
	it("end their observers with the World, as its other sources do", async (t) => {
		const { world, put, write } = await probe(t);
		await write((tx) => put.line(tx, ids.workspace("pi")));
		const path = observer();
		const line = observer();
		await world.attachOnPath(ids.workspace("pi"), asker, path);
		await world.attachLine(ids.workspace("pi"), line);
		world.close();
		assert.deepEqual([path.seen.ended, line.seen.ended], [true, true]);
		assert.equal(world.held().paths, 0);
	});

	// Astra, step 2 round 1, must 3: a thing's move reached no paths watch of the parties with a row on it.
	it("follow a thing their asker has a row on when it moves: its new place's path told in the move's commit", async (t) => {
		const { world, put, write, tables } = await probe(t);
		const [pi, a, b] = [ids.workspace("pi"), ids.workspace("a"), ids.workspace("b")];
		const thing = ids.thing("board");
		await write((tx) => {
			put.line(tx, pi);
			put.line(tx, a, pi);
			put.line(tx, b, pi);
			put.board(tx, thing, a);
			put.role(tx, thing, asker, "viewer");
		});
		const [old, next] = [observer(), observer()];
		const heldOld = (await world.attachOnPath(a, asker, old))!;
		const heldNext = (await world.attachOnPath(b, asker, next))!;
		assert.deepEqual([heldOld.value, heldNext.value], [true, false]);
		await write((tx) => tx.update(tables.places, { thing }, { workspace: b }));
		assert.deepEqual([old.seen.value, next.seen.value], [false, true]);
		heldOld.detach();
		heldNext.detach();
	});
});
