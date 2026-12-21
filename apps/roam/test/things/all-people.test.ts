// The owners' All people (`all-people.ts`, `AllPeople`; target §10, §14): every person in the Pi, an owner among them,
// with a summary of the role rows naming them at a live place (a workspace, or a thing at the workspace it lives in,
// None rows too: the first by place, how many), their every row held alone (`PersonRoles`); whole and live (a person
// made, renamed, given or taken a role anywhere, removed); owners only. Its acts: `removePerson` takes in one commit
// every role row, membership, mark and invite link of the person with them (the rows they set for others, the things
// they made and whom they brought in stay) and runs the plugins' steps for them after it (their sign-ins end); the
// store refuses a caller who is no owner, and any owner as the person (the caller included), at the write's turn.
// `setOwner` gives a person the owner flag with their Admin row at Pi in one commit, or takes both (their other rows
// stay); one already so writes nothing; it refuses a caller who is no owner and taking the flag from the machine's
// owner (the last owner too), at the write's turn; the machine's owner's row says so (`machineOwner`).

import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import {
	AllPeople,
	type Ctx,
	BACKGROUND_CONTEXT as context,
	type PersonId,
	type PiPersonRow,
	type PiRoamPrincipal,
	type Reference,
	type Source,
	until,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { ids, refused, within } from "@earendil-works/pi-roam/v1/testing";
import { ThingsStore } from "../../src/things/contract.server.ts";
import { partyKey } from "../../src/things/contract.ts";
import { PersonRoles } from "../../src/things/lists.ts";
import { RoleWrites } from "../../src/things/role-rows.ts";
import { NO_PARENT } from "../../src/things/tables.ts";
import { eventually } from "../until.ts";
import { Board, TestArea } from "./kinds.ts";
import { personsRemovedStub, type World, world } from "./world.ts";

const BY: Source = { kind: "plugin", plugin: ids.plugin("test.maker") };

let w: World;
let store: Reference<typeof ThingsStore>;
let pi: WorkspaceId;
let owner: Extract<PiRoamPrincipal, { kind: "person" }>;
/** The persons whose sign-ins the store ended, in order (`PersonsRemoved`). */
let ended: string[];

beforeEach(async () => {
	await open();
	pi = (await store.workspaces.children.page({ parent: NO_PARENT }, 1, context)).items[0]!.workspace;
	const found = await store.machineOwner({}, context);
	owner = { kind: "person", person: found.person, name: found.name };
});

afterEach(() => w.close(context));

/** Opens the world, the sign-outs recorded. */
async function open(): Promise<void> {
	const stub = personsRemovedStub();
	ended = stub.ended;
	w = await world(context, [stub.plugin]);
	store = await w.host.get(ThingsStore, {}, context);
}

const plain = (name: string, parent = pi) =>
	store.makeWorkspace({ kind: TestArea.name, workspace: parent, name, input: {}, by: BY }, context);

/** A person made by the test plugin; their principal. */
async function person(name: string): Promise<Extract<PiRoamPrincipal, { kind: "person" }>> {
	return { kind: "person", person: await store.createPerson({ name, madeBy: BY }, context), name };
}

/** Runs `fn` as `principal` holding `AllPeople`, its list followed (as the sheet follows it). */
function holding<T>(
	principal: PiRoamPrincipal,
	fn: (ref: Reference<typeof AllPeople>, ctx: Ctx<PiRoamPrincipal>) => Promise<T>,
): Promise<T> {
	return w.host.root(
		async (ctx) => {
			const ref = await ctx.get(AllPeople, {}, { readyTimeout: 500 });
			(await ref.list.watch(ctx)).start(async () => {});
			await until(ref.list, (list) => list.rows.length > 0, within("the people", ctx));
			return fn(ref, ctx);
		},
		context,
		{ principal },
	);
}

/** The row of `person` in `ref`'s list now. */
const rowOf = (ref: Reference<typeof AllPeople>, person: PersonId): PiPersonRow | undefined =>
	ref.list.value.rows.find((row) => row.person === person);

/** The caller a store write names for `who`. */
const callerOf = (who: Extract<PiRoamPrincipal, { kind: "person" }>) =>
	({ kind: "person", person: who.person }) as const;

describe("every person in the Pi", () => {
	it("lists each person with a summary of their roles by live place, their rows held alone; an owner among them", async () => {
		const family = await plain("Family");
		const plan = await store.make({ kind: Board.name, name: "Plan", workspace: family, input: {}, by: BY }, context);
		const gone = await plain("Gone");
		const leo = await person("Leo");
		const party = { kind: "person", person: leo.person } as const;
		await store.setRole({ workspace: family, party, role: "editor", source: BY, by: BY }, context);
		await store.setRole({ workspace: family, thing: plan, party, role: "viewer", source: BY, by: BY }, context);
		await store.setRole({ workspace: pi, party, role: "none", source: BY, by: BY }, context);
		await store.setRole({ workspace: gone, party, role: "admin", source: BY, by: BY }, context);
		const away = await store.make({ kind: Board.name, name: "Away", workspace: gone, input: {}, by: BY }, context);
		await store.setRole({ workspace: gone, thing: away, party, role: "editor", source: BY, by: BY }, context);
		await store.setArchived({ parent: pi, workspace: gone, archived: true }, context);
		await holding(owner, async (ref) => {
			const row = rowOf(ref, leo.person)!;
			assert.equal(row.owner, false);
			assert.deepEqual(
				[row.roleCount, row.firstRole?.place, row.firstRole?.thing, row.firstRole?.role],
				[3, "Family", null, "editor"],
				"an archived place's rows are left out, a thing's there too; the first by place, the place's own row first",
			);
			assert.equal(rowOf(ref, owner.person)?.owner, true);
		});
		await w.host.root(
			async (ctx) => {
				const roles = await ctx.get(PersonRoles, { person: leo.person });
				const rows = await until(roles.roles, (list) => list !== undefined, within("Leo's roles", ctx));
				assert.deepEqual(
					rows!.rows
						.map(({ at, workspace, place, thing, role }) => [at, workspace, place, thing?.name ?? null, role])
						.sort((a, b) => String(a).localeCompare(String(b))),
					[
						[family, family, "Family", null, "editor"],
						[plan, family, "Family", "Plan", "viewer"],
						[pi, pi, "Root", null, "none"],
					].sort((a, b) => String(a).localeCompare(String(b))),
					"every row, keyed by where it is set",
				);
			},
			context,
			{ principal: owner },
		);
	});

	it("follows a person made, renamed, given a role elsewhere and removed, live", async () => {
		await holding(owner, async (ref, ctx) => {
			const leo = await person("Leo");
			await until(ref.list, () => rowOf(ref, leo.person) !== undefined, within("Leo made", ctx));
			await store.renamePerson({ person: leo.person, name: "Leonardo" }, context);
			await until(ref.list, () => rowOf(ref, leo.person)?.name === "Leonardo", within("renamed", ctx));
			const far = await plain("Far", await plain("Near"));
			const party = { kind: "person", person: leo.person } as const;
			await store.setRole({ workspace: far, party, role: "participant", source: BY, by: BY }, context);
			await until(ref.list, () => rowOf(ref, leo.person)?.roleCount === 1, within("a role far below", ctx));
			await ref.removePerson({ person: leo.person }, ctx);
			assert.equal(rowOf(ref, leo.person), undefined, "gone in the removal's commit");
		});
	});

	it("admits owners only", async () => {
		const leo = await person("Leo");
		await refused(
			holding(leo, async () => null),
			"forbidden",
		);
		await refused(
			holding({ kind: "server" }, async () => null),
			"forbidden",
		);
	});
});

describe("an owner removes a person or ends their sign-ins", () => {
	it("removes what names them in one commit; the rows they set for others and what they made stay", async () => {
		const family = await plain("Family");
		const leo = await person("Leo");
		const ann = await person("Ann");
		const leos = { kind: "person", person: leo.person } as const;
		const asLeo: Source = { kind: "person", person: leo.person };
		await store.setRole({ workspace: family, party: leos, role: "admin", source: BY, by: BY }, context);
		// Leo gives Ann a role and makes a thing and a link there.
		const anns = { kind: "person", person: ann.person } as const;
		await store.setRole(
			{ workspace: family, party: anns, role: "viewer", source: { kind: "manual" }, by: asLeo },
			context,
		);
		const plan = await store.make(
			{ kind: Board.name, name: "Plan", workspace: family, input: {}, by: asLeo },
			context,
		);
		await store.createInvite({ workspace: family, role: "viewer", by: asLeo }, context);
		const crew = await store.makeGroup({ name: "Crew", managedBy: { kind: "people" } }, context);
		await store.addToGroup({ group: crew, person: leo.person, source: BY }, context);
		await holding(owner, (ref, ctx) => ref.removePerson({ person: leo.person }, ctx));
		const named = (row: Record<string, unknown>) => String(row.partyKey) === `person/${leo.person}`;
		assert.deepEqual(
			[
				w.rows("persons").some((row) => row.person === leo.person),
				w.rows("roles").some(named),
				w.rows("group-members").some((row) => row.person === leo.person),
				w.rows("invites").length,
			],
			[false, false, false, 0],
			"their row, roles, memberships and links",
		);
		assert.ok(
			w.rows("roles").some((row) => String(row.partyKey) === `person/${ann.person}`),
			"Ann keeps her role",
		);
		assert.ok(
			w.rows("things").some((row) => row.thing === plan),
			"what they made stays",
		);
		await eventually(
			() => ended,
			(persons) => persons.includes(leo.person),
		);
	});

	it("the store refuses a caller who is no owner, and any owner as the person, the caller included", async () => {
		const leo = await person("Leo");
		const kim = await person("Kim");
		await refused(
			store.removePerson({ person: kim.person, caller: callerOf(leo) }, context),
			"forbidden",
			"ownersOnly",
		);
		await refused(
			store.removePerson({ person: owner.person, caller: callerOf(owner) }, context),
			"invalid",
			"ownerNotRemoved",
		);
		await refused(store.removePerson({ person: ids.person("nobody"), caller: callerOf(owner) }, context), "invalid");
		await store.setOwner({ person: kim.person, owner: true }, context);
		await refused(
			store.removePerson({ person: kim.person, caller: callerOf(owner) }, context),
			"invalid",
			"ownerNotRemoved",
		);
		await holding(owner, async (ref, ctx) => {
			await refused(ref.removePerson({ person: kim.person }, ctx), "invalid", "ownerNotRemoved");
		});
		assert.deepEqual(ended, [], "nobody signed out");
		assert.equal(w.rows("persons").length, 3, "nobody removed");
	});
});

describe("an owner makes a person an owner or removes them as one", () => {
	/** `person`'s role rows at `at`: `[role, source]` each. */
	const rowsAt = (at: WorkspaceId, person: PersonId) =>
		w
			.rows("roles")
			.filter((row) => row.at === at && row.partyKey === partyKey({ kind: "person", person }))
			.map((row) => [row.role, JSON.parse(String(row.source))]);
	const flag = (person: PersonId) => w.rows("persons").find((row) => row.person === person)?.owner;
	const OWNER_ROW = ["admin", { kind: "system", as: "owner" }];

	it("gives the flag with the Admin row at Pi in one commit; taking it takes the row, their other rows stay", async () => {
		const family = await plain("Family");
		const leo = await person("Leo");
		const leos = { kind: "person", person: leo.person } as const;
		await store.setRole({ workspace: pi, party: leos, role: "viewer", source: BY, by: BY }, context);
		await store.setRole({ workspace: family, party: leos, role: "editor", source: BY, by: BY }, context);
		await holding(owner, async (ref, ctx) => {
			await ref.setOwner({ person: leo.person, owner: true }, ctx);
			assert.equal(rowOf(ref, leo.person)?.owner, true, "All people says so in the commit's frames");
			assert.equal(flag(leo.person), 1);
			assert.deepEqual(rowsAt(pi, leo.person), [OWNER_ROW], "their row at Pi replaced by the owner's");
			await ref.setOwner({ person: leo.person, owner: false }, ctx);
			assert.equal(rowOf(ref, leo.person)?.owner, false);
		});
		assert.equal(flag(leo.person), 0);
		assert.deepEqual(rowsAt(pi, leo.person), [], "the owner's row at Pi goes with the flag");
		assert.deepEqual(rowsAt(family, leo.person), [["editor", BY]], "their other rows stay");
	});

	it("writes nothing for one already so: a non-owner's own row at Pi stays", async (t) => {
		const leo = await person("Leo");
		const leos = { kind: "person", person: leo.person } as const;
		await store.setRole({ workspace: pi, party: leos, role: "viewer", source: BY, by: BY }, context);
		await store.setOwner({ person: leo.person, owner: false, caller: callerOf(owner) }, context);
		assert.deepEqual(rowsAt(pi, leo.person), [["viewer", BY]], "not an owner: their row at Pi is theirs");
		await store.setOwner({ person: leo.person, owner: true, caller: callerOf(owner) }, context);
		// Astra, ERNDL-1787 round 1: a second promotion rewrote the same row unseen.
		const written = t.mock.method(RoleWrites.prototype, "systemRow");
		const removed = t.mock.method(RoleWrites.prototype, "remove");
		await store.setOwner({ person: leo.person, owner: true, caller: callerOf(owner) }, context);
		assert.deepEqual([written.mock.callCount(), removed.mock.callCount()], [0, 0], "no owner row written twice");
		assert.deepEqual(rowsAt(pi, leo.person), [OWNER_ROW]);
		assert.equal(flag(leo.person), 1);
	});

	it("refuses a caller who is no owner (an agent and a former owner too) and a person who isn't there", async () => {
		const leo = await person("Leo");
		const kim = await person("Kim");
		const agent = { kind: "agent", session: ids.session("s1") } as const;
		for (const caller of [callerOf(leo), agent]) {
			await refused(store.setOwner({ person: kim.person, owner: true, caller }, context), "forbidden", "ownersOnly");
		}
		await store.setOwner({ person: leo.person, owner: true, caller: callerOf(owner) }, context);
		await store.setOwner({ person: leo.person, owner: false, caller: callerOf(owner) }, context);
		await refused(
			store.setOwner({ person: kim.person, owner: true, caller: callerOf(leo) }, context),
			"forbidden",
			"ownersOnly",
		);
		await refused(
			store.setOwner({ person: ids.person("nobody"), owner: true, caller: callerOf(owner) }, context),
			"invalid",
		);
		assert.equal(flag(kim.person), 0, "nothing changed");
		await refused(
			holding(leo, async () => null),
			"forbidden",
		);
	});

	it("keeps the machine's owner an owner, as the last owner and beside others; their row says so", async () => {
		await refused(
			store.setOwner({ person: owner.person, owner: false, caller: callerOf(owner) }, context),
			"invalid",
			"machineOwnerStays",
		);
		const kim = await person("Kim");
		await store.setOwner({ person: kim.person, owner: true, caller: callerOf(owner) }, context);
		await refused(
			store.setOwner({ person: owner.person, owner: false, caller: callerOf(kim) }, context),
			"invalid",
			"machineOwnerStays",
		);
		await holding(kim, async (ref, ctx) => {
			await refused(ref.setOwner({ person: owner.person, owner: false }, ctx), "invalid", "machineOwnerStays");
			assert.deepEqual(
				ref.list.value.rows.filter((row) => row.machineOwner).map((row) => row.person),
				[owner.person],
				"only the machine's owner's row is marked",
			);
		});
		assert.equal(flag(owner.person), 1);
		assert.deepEqual(rowsAt(pi, owner.person), [OWNER_ROW]);
		// Kim, an owner but not the machine's, steps down through another owner (or themself: the server allows it).
		await store.setOwner({ person: kim.person, owner: false, caller: callerOf(kim) }, context);
		assert.equal(flag(kim.person), 0);
	});
});
