// The persons with a role (`RolePersons`, `all-people.ts`'s `rolePersons`): an owner; a person a role row gives a rung
// at a live place, on a workspace or on a thing there; a person in a group such a row names. Not a person whose rows
// are `none` or only at an archived place, nor one of a group with no row. Live: a role given, a group joined or left,
// a place archived, a person made owner each change it at once; sorted by id. Asked for a workspace, only the places
// at or below it count (an owner reaches every place).

import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import {
	BACKGROUND_CONTEXT as context,
	type PersonId,
	PI_WORKSPACE,
	type Reference,
	type Source,
	type ThingId,
	until,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { ids, within } from "@earendil-works/pi-roam/v1/testing";
import { RolePersons, ThingsStore } from "../../src/things/contract.server.ts";
import { NO_PARENT } from "../../src/things/tables.ts";
import { Board, TestArea } from "./kinds.ts";
import { type World, world } from "./world.ts";

const BY: Source = { kind: "plugin", plugin: ids.plugin("test.maker") };

let w: World;
let store: Reference<typeof ThingsStore>;
let pi: WorkspaceId;
let owner: PersonId;

beforeEach(async () => {
	w = await world(context);
	store = await w.host.get(ThingsStore, {}, context);
	pi = (await store.workspaces.children.page({ parent: NO_PARENT }, 1, context)).items[0]!.workspace;
	owner = (await store.machineOwner({}, context)).person;
});

afterEach(() => w.close(context));

/** A person made by the test plugin. */
const person = (name: string) => store.createPerson({ name, madeBy: BY }, context);

/** Gives `person` role `role` at `workspace` (or `thing` there). */
const give = (person: PersonId, workspace: WorkspaceId, role: "none" | "viewer", thing?: ThingId) =>
	store.setRole(
		{
			workspace,
			...(thing === undefined ? {} : { thing }),
			party: { kind: "person", person },
			role,
			source: BY,
			by: BY,
		},
		context,
	);

/**
 * Waits until the persons with a role at or below `workspace` (Pi by default) are `expected` (sorted here); the
 * object's value then.
 */
async function rolePersons(
	expected: readonly PersonId[],
	what: string,
	workspace: WorkspaceId = PI_WORKSPACE,
): Promise<readonly PersonId[]> {
	const persons = (await w.host.get(RolePersons, { workspace }, context)).persons;
	const sorted = [...expected].sort();
	return until(
		persons,
		(now) => now.length === sorted.length && now.every((id, at) => id === sorted[at]),
		within(what, context),
	);
}

describe("the persons with a role", () => {
	it("are the owner and the persons a rung reaches at a live place, directly, on a thing or through a group", async () => {
		const family = await store.makeWorkspace(
			{ kind: TestArea.name, workspace: pi, name: "Family", input: {}, by: BY },
			context,
		);
		const gone = await store.makeWorkspace(
			{ kind: TestArea.name, workspace: pi, name: "Gone", input: {}, by: BY },
			context,
		);
		const plan = await store.make({ kind: Board.name, name: "Plan", workspace: family, input: {}, by: BY }, context);
		const [ada, bob, cy, dee, eve] = await Promise.all(["Ada", "Bob", "Cy", "Dee", "Eve"].map(person));
		await give(ada!, family, "viewer");
		await give(bob!, family, "viewer", plan);
		await give(dee!, pi, "none");
		await give(eve!, gone, "viewer");
		await store.setArchived({ parent: pi, workspace: gone, archived: true }, context);
		const crew = await store.makeGroup({ name: "Crew", managedBy: { kind: "people" } }, context);
		await store.addToGroup({ group: crew, person: cy!, source: BY }, context);
		await rolePersons([owner, ada!, bob!], "no row for the group yet");
		await store.setRole(
			{ workspace: family, party: { kind: "group", group: crew }, role: "viewer", source: BY, by: BY },
			context,
		);
		await rolePersons([owner, ada!, bob!, cy!], "the group's member");
		await store.removeFromGroup({ group: crew, person: cy!, source: BY }, context);
		await rolePersons([owner, ada!, bob!], "left the group");
		await store.setArchived({ parent: pi, workspace: gone, archived: false }, context);
		await rolePersons([owner, ada!, bob!, eve!], "the place back");
		await store.setArchived({ parent: pi, workspace: family, archived: true }, context);
		await rolePersons([owner, eve!], "the place archived");
		await store.setOwner({ person: dee!, owner: true }, context);
		const now = await rolePersons([owner, eve!, dee!], "an owner");
		assert.deepEqual(now, [...now].sort(), "sorted by id");
	});

	it("count only the places at or below the workspace asked for", async () => {
		const make = (name: string, parent: WorkspaceId) =>
			store.makeWorkspace({ kind: TestArea.name, workspace: parent, name, input: {}, by: BY }, context);
		const family = await make("Family", pi);
		const kids = await make("Kids", family);
		const work = await make("Work", pi);
		const [ada, bob] = await Promise.all(["Ada", "Bob"].map(person));
		await give(ada!, kids, "viewer");
		await give(bob!, work, "viewer");
		await rolePersons([owner, ada!], "Family: Ada, below it", family);
		await rolePersons([owner, bob!], "Work: Bob", work);
		await rolePersons([owner, ada!], "Kids: Ada", kids);
		await rolePersons([owner, ada!, bob!], "Pi: everyone");
	});
});
