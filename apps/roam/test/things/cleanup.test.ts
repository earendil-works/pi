// The cleanup of an automated source (`cleanup.ts`, target §10): in one commit, what the source wrote (role rows, group
// members, invite links) goes, the groups it manages with everything naming them, and the persons it made whom no one
// else gave anything, their sign-ins ended through `PersonsRemoved` after the commit; a person someone else gave a role
// (at a place or on a thing) or made a member stays; what a person made or wrote keeps no one (a share's guest who
// wrote a note goes with the share, the note stays); the owner's person is never taken; a person's or an agent's acts
// by hand are `manual`, which no cleanup takes (its type refuses a person's source).

import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import {
	BACKGROUND_CONTEXT as context,
	type Reference,
	type Source,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import { ThingsStore } from "../../src/things/contract.server.ts";
import type { CleanupSource } from "../../src/things/contract.ts";
import { NO_PARENT } from "../../src/things/tables.ts";
import { eventually } from "../until.ts";
import { Board, TestArea } from "./kinds.ts";
import { personsRemovedStub, type World, world } from "./world.ts";

const BY: Source = { kind: "plugin", plugin: ids.plugin("test.maker") };
const share: CleanupSource = { kind: "thing", thing: ids.thing("share") };
/** A source that manages groups (a thing manages none). */
const directory: CleanupSource = { kind: "plugin", plugin: ids.plugin("directory") };

let w: World;
let store: Reference<typeof ThingsStore>;
let pi: WorkspaceId;
let ended: string[];

beforeEach(async () => {
	const stub = personsRemovedStub();
	ended = stub.ended;
	w = await world(context, [stub.plugin]);
	store = await w.host.get(ThingsStore, {}, context);
	pi = (await store.workspaces.children.page({ parent: NO_PARENT }, 1, context)).items[0]!.workspace;
});

afterEach(() => w.close(context));

describe("the cleanup of a source", () => {
	// Astra 9, step 2 round 1: the rows a link wrote were found only through the link's own row, gone once it was spent.
	it("takes the rows its links wrote, the links spent or expired too, and the persons they made", async () => {
		const redeemed = async (uses: number, name: string) => {
			const { link, invite } = await store.createInvite(
				{ workspace: pi, role: "viewer", uses, by: directory },
				context,
			);
			const made = await store.redeemInvite({ link, name }, context);
			assert.ok(made.kind === "made");
			return { link, invite, person: made.person };
		};
		// A one-use link spent by its newcomer: the link's row is kept, used up and unmarked; the row it wrote stands.
		const first = await redeemed(1, "Spent");
		const spent = first.person;
		assert.equal((await store.spendInvite({ link: first.link, person: spent }, context)).kind, "spent");
		const { person: open } = await redeemed(3, "Open");
		assert.partialDeepStrictEqual(
			w.rows("invites").filter(({ invite }) => invite === first.invite),
			[{ used: 1, redeemedBy: "" }],
			"the spent link is kept, used up and unmarked",
		);
		const rowsOf = () =>
			w
				.rows("roles")
				.filter(({ partyKey }) => [`person/${spent}`, `person/${open}`].includes(String(partyKey)))
				.map(({ partyKey }) => String(partyKey));
		assert.equal(rowsOf().length, 2);
		await store.deleteEverythingFrom({ source: directory }, context);
		assert.deepEqual(rowsOf(), []);
		assert.deepEqual(w.rows("invites"), [], "the links, the spent one too");
		assert.ok(!w.rows("persons").some(({ person }) => person === spent || person === open), "the persons they made");
	});

	it("takes the row and the membership its link wrote for a person someone else made, who stays", async () => {
		const kim = await store.createPerson({ name: "Kim", madeBy: BY }, context);
		const crew = await store.makeGroup({ name: "Crew", managedBy: { kind: "people" } }, context);
		const { link } = await store.createInvite(
			{ workspace: pi, role: "viewer", uses: 1, group: crew, by: directory },
			context,
		);
		assert.equal((await store.redeemInvite({ link, person: kim }, context)).kind, "joined");
		assert.partialDeepStrictEqual(
			w.rows("invites"),
			[{ used: 1, redeemedBy: "" }],
			"a signed-in redemption uses the link up; it is kept, unmarked",
		);
		const kims = () => [
			w.rows("roles").filter(({ partyKey }) => String(partyKey) === `person/${kim}`).length,
			w.rows("group-members").filter(({ person }) => person === kim).length,
		];
		assert.deepEqual(kims(), [1, 1]);
		await store.deleteEverythingFrom({ source: directory }, context);
		assert.deepEqual([kims(), w.rows("persons").some(({ person }) => person === kim)], [[0, 0], true]);
	});

	it("takes its rows and memberships, and the groups it manages with all naming them", async () => {
		const thing = await store.make({ kind: Board.name, name: "x", workspace: pi, input: {}, by: BY }, context);
		const kim = await store.createPerson({ name: "Kim", madeBy: BY }, context);
		const guests = await store.makeGroup({ name: "guests", managedBy: directory }, context);
		const kept = await store.makeGroup({ name: "kept", managedBy: { kind: "people" } }, context);
		await store.addToGroup({ group: guests, person: kim, source: BY }, context);
		await store.addToGroup({ group: kept, person: kim, source: directory }, context);
		await store.addToGroup({ group: kept, person: kim, source: BY }, context);
		const party = { kind: "group", group: guests } as const;
		// Another source wrote the group's rows: they go with the group.
		await store.setRole({ workspace: pi, party, role: "editor", source: BY, by: BY }, context);
		await store.setRole({ workspace: pi, thing, party, role: "viewer", source: BY, by: BY }, context);
		// The directory's own row for Kim goes with it.
		await store.setRole(
			{ workspace: pi, party: { kind: "person", person: kim }, role: "viewer", source: directory, by: directory },
			context,
		);
		await store.deleteEverythingFrom({ source: directory }, context);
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
		assert.ok(!w.rows("roles").some((row) => String(row.partyKey) === `group/${guests}`));
		assert.ok(!w.rows("roles").some((row) => String(row.partyKey) === `person/${kim}`));
	});

	it("takes the persons it made of whom nothing else is left, and ends their sign-ins after the commit", async () => {
		const [gone, held] = [
			await store.createPerson({ name: "Guest", madeBy: share }, context),
			await store.createPerson({ name: "Kept", madeBy: share }, context),
		];
		await store.setRole(
			{ workspace: pi, party: { kind: "person", person: gone }, role: "editor", source: share, by: share },
			context,
		);
		// Something of another source still holds the second one.
		await store.setRole(
			{ workspace: pi, party: { kind: "person", person: held }, role: "editor", source: BY, by: BY },
			context,
		);
		await store.deleteEverythingFrom({ source: share }, context);
		const persons = w.rows("persons").map(({ person }) => person);
		assert.ok(!persons.includes(gone) && persons.includes(held));
		await eventually(
			() => ended,
			(done) => done.includes(gone),
		);
		assert.ok(!ended.includes(held));
		await eventually(
			() => w.runs("pi.things.sign-out"),
			(count) => count === 0,
		);
	});

	it("takes a share's guest who only made things and wrote about themselves (a membership too); the thing they made stays (Mario)", async () => {
		const guest = await store.createPerson({ name: "Guest", madeBy: share }, context);
		await store.setRole(
			{ workspace: pi, party: { kind: "person", person: guest }, role: "editor", source: share, by: share },
			context,
		);
		// The guest made a board: they are its maker, with the maker's Admin row on it (the system's: it keeps no
		// one).
		const made = await store.make(
			{ kind: Board.name, name: "note", workspace: pi, input: {}, by: { kind: "person", person: guest } },
			context,
		);
		assert.ok(w.rows("roles").some((row) => String(row.partyKey) === `person/${guest}` && row.at === made));
		// And a member of a group as themselves (server code may record one so): no one else gave it.
		const own = await store.makeGroup({ name: "own", managedBy: { kind: "people" } }, context);
		await store.addToGroup({ group: own, person: guest, source: { kind: "person", person: guest } }, context);
		await store.deleteEverythingFrom({ source: share }, context);
		assert.ok(!w.rows("persons").some(({ person }) => person === guest));
		assert.ok(!w.rows("roles").some((row) => String(row.partyKey) === `person/${guest}`));
		assert.ok(!w.rows("group-members").some(({ person }) => person === guest));
		assert.ok(w.rows("things").some(({ thing }) => thing === made));
		await eventually(
			() => ended,
			(done) => done.includes(guest),
		);
	});

	it("keeps a person someone else gave something: a role at a place, a member of another group, a role on a thing", async () => {
		const team = await store.makeWorkspace(
			{ kind: TestArea.name, workspace: pi, name: "Team", input: {}, by: BY },
			context,
		);
		const thing = await store.make({ kind: Board.name, name: "x", workspace: pi, input: {}, by: BY }, context);
		const kept = await store.makeGroup({ name: "kept", managedBy: { kind: "people" } }, context);
		const [putIn, member, ticked] = [
			await store.createPerson({ name: "Put in", madeBy: share }, context),
			await store.createPerson({ name: "Member", madeBy: share }, context),
			await store.createPerson({ name: "Ticked", madeBy: share }, context),
		];
		const manual = { kind: "manual" } as const;
		await store.setRole(
			{ workspace: team, party: { kind: "person", person: putIn }, role: "editor", source: manual, by: manual },
			context,
		);
		await store.addToGroup({ group: kept, person: member, source: manual }, context);
		await store.setRole(
			{ workspace: pi, thing, party: { kind: "person", person: ticked }, role: "viewer", source: BY, by: BY },
			context,
		);
		await store.deleteEverythingFrom({ source: share }, context);
		const persons = w.rows("persons").map(({ person }) => person);
		assert.ok(
			[putIn, member, ticked].every((person) => persons.includes(person)),
			persons.join(),
		);
	});

	it("takes back no act by hand: a cleanup's source is an automated one by its type", () => {
		// @ts-expect-error A person's acts are `manual`, no source's: no cleanup reaches them.
		void (() => store.deleteEverythingFrom({ source: { kind: "person", person: ids.person("wife") } }, context));
		// @ts-expect-error Neither does an agent's (a setup agent manages people for the workspace's people).
		void (() => store.deleteEverythingFrom({ source: { kind: "agent", session: ids.session("s") } }, context));
		// @ts-expect-error Nor `manual` itself.
		void (() => store.deleteEverythingFrom({ source: { kind: "manual" } }, context));
	});

	it("clears every enrollment of a removed person without clearing other people's enrollments", async () => {
		const kim = await store.createPerson({ name: "Kim", madeBy: directory }, context);
		const members = [
			{ subject: "kim", name: "Kim", person: kim },
			{ subject: "sam", name: "Sam" },
		];
		const source = { plugin: ids.plugin("test.rosters"), provider: "test", scope: "first" };
		const first = await store.syncPluginPeople({ source, members }, context);
		const sam = first.find(({ subject }) => subject === "sam")?.person;
		assert.ok(sam);
		await store.syncPluginPeople({ source: { ...source, scope: "second" }, members }, context);
		assert.equal(w.rows("plugin-people").filter(({ person }) => person === kim).length, 2);

		const owner = await store.machineOwner({}, context);
		await store.removePerson({ person: kim, caller: { kind: "person", person: owner.person } }, context);
		assert.deepEqual(
			w.rows("plugin-people").map(({ person }) => person),
			[sam, sam],
			"person cleanup clears every roster row naming that person",
		);
	});

	it("never takes the machine owner's person", async () => {
		const owner = await store.machineOwner({}, context);
		await store.deleteEverythingFrom({ source: { kind: "plugin", plugin: ids.plugin("pi.things") } }, context);
		assert.deepEqual(await store.machineOwner({}, context), owner);
	});
});
