// The cleanup of a source (`cleanup.ts`, target §10): in one commit, what the source wrote (grants, group members,
// workspace members) goes, the groups it manages with everything naming them, and the persons it made of whom nothing
// else is left, their sign-ins ended through `SignOuts` after the commit (and at the next start when no `SignOuts` is
// there yet); a person something else still holds stays; the owner's person is never taken.

import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context, type Reference } from "@earendil-works/p4/v1";
import { eventually } from "../../../test/until.ts";
import { ThingsStore } from "../contract.server.ts";
import type { Source } from "../contract.ts";
import { Board } from "./kinds.ts";
import { signOutsStub, type World, world } from "./world.ts";

const BY: Source = { kind: "plugin", plugin: "test" };
const share: Source = { kind: "thing", thing: "share" };

let w: World;
let store: Reference<typeof ThingsStore>;
let pi: string;
let ended: string[];

beforeEach(async () => {
	const stub = signOutsStub();
	ended = stub.ended;
	w = await world(context, [stub.plugin]);
	store = await w.host.get(ThingsStore, {}, context);
	pi = (await store.workspaces.children.page({ parent: "" }, 1, context)).items[0]!.workspace;
});

afterEach(() => w.close(context));

describe("the cleanup of a source", () => {
	it("takes its grants, memberships and entries, and the groups it manages with all naming them", async () => {
		const thing = await store.make({ kind: Board.name, name: "x", workspace: pi, input: {}, by: BY }, context);
		const kim = await store.createPerson({ name: "Kim", madeBy: BY }, context);
		const guests = await store.makeGroup({ name: "guests", managedBy: share, outside: true }, context);
		const kept = await store.makeGroup({ name: "kept", managedBy: { kind: "people" }, outside: false }, context);
		await store.addToGroup({ group: guests, person: kim, source: BY }, context);
		await store.addToGroup({ group: kept, person: kim, source: share }, context);
		await store.addToGroup({ group: kept, person: kim, source: BY }, context);
		await store.putParty({ workspace: pi, party: { kind: "group", group: guests }, source: BY }, context);
		// A person wrote a grant for the share's group: it goes with the group.
		await store.setGrants(
			{
				source: BY,
				grants: [{ workspace: pi, thing, party: { kind: "group", group: guests }, tick: "read", gives: true }],
			},
			context,
		);
		await store.deleteEverythingFrom({ source: share }, context);
		assert.deepEqual(
			w.rows("groups").map(({ group }) => group),
			[kept],
		);
		assert.deepEqual(
			(await store.groupMembers.ofPerson.page({ person: kim }, 10, context)).items.map(({ group, source }) => [
				group,
				source,
			]),
			[[kept, BY]],
		);
		assert.deepEqual(
			(await store.workspaceMembers.here.page({ workspace: pi }, 10, context)).items.filter(
				({ party }) => party.kind === "group",
			),
			[],
		);
		assert.ok(!w.rows("grants").some((row) => String(row.party).includes(guests)));
	});

	it("takes the persons it made of whom nothing else is left, and ends their sign-ins after the commit", async () => {
		const [gone, held] = [
			await store.createPerson({ name: "Guest", madeBy: share }, context),
			await store.createPerson({ name: "Kept", madeBy: share }, context),
		];
		await store.putParty({ workspace: pi, party: { kind: "person", person: gone }, source: share }, context);
		// Something of another source still holds the second one.
		await store.putParty({ workspace: pi, party: { kind: "person", person: held }, source: BY }, context);
		await store.deleteEverythingFrom({ source: share }, context);
		const persons = w.rows("persons").map(({ person }) => person);
		assert.ok(!persons.includes(gone) && persons.includes(held));
		await eventually(
			() => ended,
			(done) => done.includes(gone),
		);
		assert.ok(!ended.includes(held));
		await eventually(
			() => w.rows("sign-outs").length,
			(count) => count === 0,
		);
	});

	it("never takes the machine owner's person", async () => {
		const owner = await store.machineOwner({}, context);
		await store.deleteEverythingFrom({ source: { kind: "plugin", plugin: "@earendil-works/p4-things" } }, context);
		assert.deepEqual(await store.machineOwner({}, context), owner);
	});
});
