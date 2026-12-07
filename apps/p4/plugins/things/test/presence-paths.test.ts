// The paths to presence (`presence-paths.ts`, through the World's `attachOnPath`; target §8, "Inert ancestors"): a
// workspace is on an asker's paths when it is at or above one where a member row of their parties puts them and they
// are present; built at the first hold in O(memberships x depth) keyed reads (each member row its own seed, never a
// search of the asker's parties), built again by a change of their parties' rows, told in that commit, and ended with
// the World.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { WorkspaceId } from "@earendil-works/p4/v1";
import { ids } from "@earendil-works/p4/v1/testing";
import { managedByKey, partyItemKey, partyKey, sourceKey } from "../contract.ts";
import { thingsPlugin } from "../plugin.ts";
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
			put.member(tx, ids.workspace("c"), { kind: "person", person: ids.person("ann") });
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
		await write((tx) => put.member(tx, ids.workspace("c"), { kind: "person", person: ids.person("ann") }));
		assert.equal(seen.seen.value, true);
		await write((tx) =>
			tx.delete(tables.workspaceMembers, {
				workspace: ids.workspace("c"),
				partyKey: partyKey({ kind: "person", person: ids.person("ann") }),
			}),
		);
		assert.equal(seen.seen.value, false);
		held.detach();
	});

	it("leave out a group's member row where the person's own key is switched off and has no row of its own", async (t) => {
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
				outside: false,
			});
			tx.put(tables.groupMembers, {
				group: ids.group("crew"),
				person: ids.person("ann"),
				source: by,
				sourceKey: sourceKey({ kind: "plugin", plugin: ids.plugin("test.maker") }),
			});
			put.member(tx, ids.workspace("c"), { kind: "group", group: ids.group("crew") });
			tx.put(tables.switches, {
				workspace: ids.workspace("c"),
				itemKey: partyItemKey(partyKey({ kind: "person", person: ids.person("ann") })),
				item: { kind: "party", party: { kind: "person", person: ids.person("ann") } },
				shown: false,
			});
		});
		const held = (await world.attachOnPath(ids.workspace("a"), asker, observer()))!;
		assert.equal(held.value, false);
		held.detach();
	});

	// Astra 2, round 1: each member row is its own seed; a search of the parties per row was quadratic.
	it("are built in reads linear in the asker's memberships at a fixed depth", async (t) => {
		const { world, put, write, tables, caches } = await probe(t);
		const reads = t.mock.method(caches.members, "get");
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
						outside: true,
					});
					tx.put(tables.groupMembers, {
						group: group,
						person: ids.person("ann"),
						source: by,
						sourceKey: sourceKey({ kind: "plugin", plugin: ids.plugin("test.maker") }),
					});
					put.member(tx, workspace, { kind: "group", group: group });
				}
			});
			const before = reads.mock.callCount();
			const held = (await world.attachOnPath(ids.workspace("pi"), asker, observer()))!;
			assert.equal(held.value, true);
			counts.push(reads.mock.callCount() - before);
			held.detach();
		}
		assert.ok(counts[1]! <= counts[0]! * 2 + 2, `16 then 32 memberships: ${counts.join(" then ")} member reads`);
	});

	it("are built once per change that can move them: none for another's rows", async (t) => {
		const { world, put, write, tables, count } = await probe(t);
		await write((tx) => {
			put.line(tx, ids.workspace("pi"));
			put.line(tx, ids.workspace("a"), ids.workspace("pi"));
			tx.put(tables.persons, ann);
			tx.put(tables.persons, { ...ann, person: ids.person("bo"), name: "Bo" });
			put.member(tx, ids.workspace("a"), { kind: "person", person: ids.person("ann") });
		});
		const held = (await world.attachOnPath(ids.workspace("pi"), asker, observer()))!;
		const built = count(thingsPlugin.id("world-paths"));
		await write((tx) => put.member(tx, ids.workspace("a"), { kind: "person", person: ids.person("bo") }));
		assert.equal(count(thingsPlugin.id("world-paths")), built);
		await write((tx) => put.line(tx, ids.workspace("b"), ids.workspace("a")));
		await write((tx) => put.member(tx, ids.workspace("b"), { kind: "person", person: ids.person("ann") }));
		assert.equal(count(thingsPlugin.id("world-paths")), built + 1);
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
});
