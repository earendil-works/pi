// Persons (`people.ts`, T1a; target §10): the machine owner's person made at the store's first start, named
// after the machine's user and marked, once (a reload or a restart makes no second); persons made by a source, with no
// owner flag; groups and their members, one row per source (another source's row keeps a person in), and
// `removeMember` keeping a provider's and a share's rows (theirs to rewrite); persons' and groups' ids are UUIDv7s, sorting
// in the order they were made.

import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context, type Reference, type Source } from "@earendil-works/pi-roam/v1";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import { ThingsStore } from "../../src/things/contract.server.ts";
import { THINGS, type World, world } from "./world.ts";

const BY: Source = { kind: "plugin", plugin: ids.plugin("test.maker") };

let w: World;
let store: Reference<typeof ThingsStore>;

beforeEach(async () => {
	w = await world(context);
	store = await w.host.get(ThingsStore, {}, context);
});

afterEach(() => w.close(context));

describe("persons", () => {
	it("start with the machine owner's person, named after the machine's user, made once", async () => {
		const owner = await store.machineOwner({}, context);
		assert.equal(owner.name, "Ann");
		assert.deepEqual(
			(await store.persons.owners.page({}, 10, context)).items.map(({ person }) => person),
			[owner.person],
		);
		await w.reload(THINGS.name, context);
		const again = await w.host.get(ThingsStore, {}, context);
		assert.deepEqual(await again.machineOwner({}, context), owner);
		assert.equal(w.rows("persons").length, 1);
	});

	it("are made by a source with no owner flag", async () => {
		const ada = await store.createPerson({ name: "Ada", madeBy: BY }, context);
		const [row] = (await store.persons.one.page({ person: ada }, 1, context)).items;
		assert.deepEqual(row, { person: ada, name: "Ada", owner: false, madeBy: BY });
	});
});

describe("ids", () => {
	it("of persons and groups are UUIDv7s, sorting in the order they were made", async () => {
		const made: string[] = [];
		for (const name of ["Ada", "Bea", "Cy"]) {
			made.push(await store.createPerson({ name, madeBy: BY }, context));
			made.push(await store.makeGroup({ name, managedBy: { kind: "people" } }, context));
		}
		for (const id of made) assert.match(id, /^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
		assert.deepEqual([...made].sort(), made);
	});
});

describe("groups", () => {
	it("hold a person once per source; another source's row keeps them in; `removeMember` keeps a share's row", async () => {
		const ada = await store.createPerson({ name: "Ada", madeBy: BY }, context);
		const kids = await store.makeGroup({ name: "Kids", managedBy: { kind: "people" } }, context);
		const share: Source = { kind: "thing", thing: ids.thing("share") };
		await store.addToGroup({ group: kids, person: ada, source: BY }, context);
		await store.addToGroup({ group: kids, person: ada, source: share }, context);
		const rows = async () =>
			(await store.groupMembers.one.page({ group: kids, person: ada }, 10, context)).items
				.map(({ source }) => source.kind)
				.sort();
		assert.deepEqual(await rows(), ["plugin", "thing"]);
		await store.removeFromGroup({ group: kids, person: ada, source: BY }, context);
		assert.deepEqual(await rows(), ["thing"]);
		await store.addToGroup(
			{ group: kids, person: ada, source: { kind: "person", person: ids.person("mario") } },
			context,
		);
		await store.removeMember({ group: kids, person: ada }, context);
		assert.deepEqual(await rows(), ["thing"]);
	});
});

describe("a provider's groups", () => {
	it("are replaced per person by `setProviderGroups`, made when missing, other sources' rows kept", async () => {
		const ada = await store.createPerson({ name: "Ada", madeBy: BY }, context);
		await store.setProviderGroups(
			{ provider: ids.thing("radius"), person: ada, groups: ["staff", "admins"] },
			context,
		);
		const names = async () => {
			const rows = (await store.groupMembers.ofPerson.page({ person: ada }, 10, context)).items;
			const groups = (await store.groups.ofIds.page({ groups: rows.map(({ group }) => group) }, 10, context)).items;
			return groups.map(({ name, managedBy }) => `${name} ${managedBy.kind}`).sort();
		};
		assert.deepEqual(await names(), ["admins provider", "staff provider"]);
		const kids = await store.makeGroup({ name: "Kids", managedBy: { kind: "people" } }, context);
		await store.addToGroup({ group: kids, person: ada, source: BY }, context);
		await store.setProviderGroups({ provider: ids.thing("radius"), person: ada, groups: ["staff"] }, context);
		assert.deepEqual(await names(), ["Kids people", "staff provider"]);
		// The same name again is the same group.
		const before = w.rows("groups").length;
		await store.setProviderGroups(
			{ provider: ids.thing("radius"), person: ada, groups: ["staff", "admins"] },
			context,
		);
		assert.equal(w.rows("groups").length, before);
	});
});
