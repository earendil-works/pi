// What the rules read about one workspace and one person (`entries.ts`): a workspace's line facts, the things living
// there with their kinds and its switches, by key from the caches (none for a workspace that doesn't exist); a person's
// owner flag and the party keys of the groups they are in (each existing group once, whatever its rows' sources).

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import { itemKey, managedByKey, partyKey, sourceKey } from "../../src/things/contract.ts";
import { entriesOf, personOf } from "../../src/things/entries.ts";
import { Board } from "./kinds.ts";
import { probe } from "./world-probe.ts";

const PI = ids.workspace("pi");
const TEAM = ids.workspace("team");
const ADA = ids.person("ada");
const BY = { kind: "plugin", plugin: ids.plugin("test.maker") } as const;

describe("a workspace's entries", () => {
	it("are its line's facts, the things living there and its switches; none for a workspace that doesn't exist", async (t) => {
		const { write, put, tables, caches } = await probe(t);
		await write((tx) => {
			put.line(tx, PI);
			put.line(tx, TEAM, PI);
			put.board(tx, ids.thing("plan"), PI);
			put.board(tx, ids.thing("sketch"), TEAM);
			tx.put(tables.switches, {
				workspace: TEAM,
				item: { kind: "thing", thing: ids.thing("plan") },
				itemKey: itemKey({ kind: "thing", thing: ids.thing("plan") }),
				shown: false,
			});
		});
		const team = entriesOf(caches, TEAM)!;
		assert.deepEqual([team.workspace, team.parent, team.showsThings], [TEAM, PI, true]);
		assert.deepEqual([...team.things], [[ids.thing("sketch"), Board.name]]);
		assert.deepEqual([...team.switches], [[itemKey({ kind: "thing", thing: ids.thing("plan") }), false]]);
		assert.equal(entriesOf(caches, ids.workspace("missing")), undefined);
	});
});

describe("a person's entries", () => {
	it("are the owner flag and their groups, each existing group once", async (t) => {
		const { write, tables, caches } = await probe(t);
		await write((tx) => {
			tx.put(tables.persons, { person: ADA, name: "Ada", owner: 1, madeBy: BY, madeByKey: sourceKey(BY) });
			for (const group of ["kids", "chess"])
				tx.put(tables.groups, {
					group: ids.group(group),
					name: group,
					managedBy: { kind: "people" },
					managedByKey: managedByKey({ kind: "people" }),
				});
			// Two sources' rows in one group, and a row in a group that no longer exists.
			for (const [group, source] of [
				["kids", BY],
				["kids", { kind: "manual" }],
				["chess", BY],
				["gone", BY],
			] as const)
				tx.put(tables.groupMembers, {
					group: ids.group(group),
					person: ADA,
					source,
					sourceKey: sourceKey(source),
					byKey: sourceKey(source),
				});
		});
		const ada = personOf(caches, ADA);
		assert.equal(ada.owner, true);
		assert.deepEqual(
			[...ada.groups].sort(),
			[
				partyKey({ kind: "group", group: ids.group("chess") }),
				partyKey({ kind: "group", group: ids.group("kids") }),
			].sort(),
		);
		assert.deepEqual(personOf(caches, ids.person("nobody")), { owner: false, groups: [] });
	});
});
