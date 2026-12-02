// The paths to presence (`presence-paths.ts`, through the World's `attachOnPath`; target §8, "Inert ancestors"): a
// workspace is on an asker's paths when it is at or above one where a member row of their parties puts them and they
// are present; built at the first hold in O(memberships x depth) keyed reads (each member row its own seed, never a
// search of the asker's parties), built again by a change of their parties' rows, told in that commit, and ended with
// the World.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { probe } from "./world-probe.ts";

const by = { kind: "plugin", plugin: "test" } as const;
const ann = { person: "ann", name: "Ann", owner: 0, madeBy: by, madeByKey: "plugin/test" } as const;
const asker = { kind: "person", person: "ann" } as const;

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
			put.line(tx, "pi");
			put.line(tx, "a", "pi");
			put.line(tx, "c", "a");
			put.line(tx, "b", "pi");
			tx.put(tables.persons, ann);
			put.member(tx, "c", { kind: "person", person: "ann" });
		});
		const on = async (workspace: string) => {
			const held = (await world.attachOnPath(workspace, asker, observer()))!;
			held.detach();
			return held.value;
		};
		assert.deepEqual([await on("pi"), await on("a"), await on("c"), await on("b")], [true, true, true, false]);
	});

	it("follow a put-in and a take-out, told in that commit", async (t) => {
		const { world, put, write, tables } = await probe(t);
		await write((tx) => {
			put.line(tx, "pi");
			put.line(tx, "a", "pi");
			put.line(tx, "c", "a");
			tx.put(tables.persons, ann);
		});
		const seen = observer();
		const held = (await world.attachOnPath("a", asker, seen))!;
		assert.equal(held.value, false);
		await write((tx) => put.member(tx, "c", { kind: "person", person: "ann" }));
		assert.equal(seen.seen.value, true);
		await write((tx) => tx.delete(tables.workspaceMembers, { workspace: "c", partyKey: "person/ann" }));
		assert.equal(seen.seen.value, false);
		held.detach();
	});

	it("leave out a group's member row where the person's own key is switched off and has no row of its own", async (t) => {
		const { world, put, write, tables } = await probe(t);
		await write((tx) => {
			put.line(tx, "pi");
			put.line(tx, "a", "pi");
			put.line(tx, "c", "a");
			tx.put(tables.persons, ann);
			tx.put(tables.groups, {
				group: "crew",
				name: "Crew",
				managedBy: { kind: "people" },
				managedByKey: "people",
				outside: false,
			});
			tx.put(tables.groupMembers, { group: "crew", person: "ann", source: by, sourceKey: "plugin/test" });
			put.member(tx, "c", { kind: "group", group: "crew" });
			tx.put(tables.switches, {
				workspace: "c",
				itemKey: "person/ann",
				item: { kind: "party", party: { kind: "person", person: "ann" } },
				shown: false,
			});
		});
		const held = (await world.attachOnPath("a", asker, observer()))!;
		assert.equal(held.value, false);
		held.detach();
	});

	// Astra 2, round 1: each member row is its own seed; a search of the parties per row was quadratic.
	it("are built in reads linear in the asker's memberships at a fixed depth", async (t) => {
		const { world, put, write, tables, caches } = await probe(t);
		const reads = t.mock.method(caches.members, "get");
		await write((tx) => {
			put.line(tx, "pi");
			tx.put(tables.persons, ann);
		});
		const counts: number[] = [];
		for (const size of [16, 32]) {
			await write((tx) => {
				for (let i = size === 16 ? 0 : 16; i < size; i++) {
					const group = `g${i}`;
					const workspace = `s${i}`;
					put.line(tx, workspace, "pi");
					tx.put(tables.groups, {
						group,
						name: group,
						managedBy: { kind: "workspace", workspace },
						managedByKey: `workspace/${workspace}`,
						outside: true,
					});
					tx.put(tables.groupMembers, { group, person: "ann", source: by, sourceKey: "plugin/test" });
					put.member(tx, workspace, { kind: "group", group });
				}
			});
			const before = reads.mock.callCount();
			const held = (await world.attachOnPath("pi", asker, observer()))!;
			assert.equal(held.value, true);
			counts.push(reads.mock.callCount() - before);
			held.detach();
		}
		assert.ok(counts[1]! <= counts[0]! * 2 + 2, `16 then 32 memberships: ${counts.join(" then ")} member reads`);
	});

	it("are built once per change that can move them: none for another's rows", async (t) => {
		const { world, put, write, tables, count } = await probe(t);
		await write((tx) => {
			put.line(tx, "pi");
			put.line(tx, "a", "pi");
			tx.put(tables.persons, ann);
			tx.put(tables.persons, { ...ann, person: "bo", name: "Bo" });
			put.member(tx, "a", { kind: "person", person: "ann" });
		});
		const held = (await world.attachOnPath("pi", asker, observer()))!;
		const built = count("things.world.paths");
		await write((tx) => put.member(tx, "a", { kind: "person", person: "bo" }));
		assert.equal(count("things.world.paths"), built);
		await write((tx) => put.line(tx, "b", "a"));
		await write((tx) => put.member(tx, "b", { kind: "person", person: "ann" }));
		assert.equal(count("things.world.paths"), built + 1);
		held.detach();
	});

	// Astra 7, round 1: the World's close ended its other sources' observers, not these.
	it("end their observers with the World, as its other sources do", async (t) => {
		const { world, put, write } = await probe(t);
		await write((tx) => put.line(tx, "pi"));
		const path = observer();
		const line = observer();
		await world.attachOnPath("pi", asker, path);
		await world.attachLine("pi", line);
		world.close();
		assert.deepEqual([path.seen.ended, line.seen.ended], [true, true]);
		assert.equal(world.held().paths, 0);
	});
});
