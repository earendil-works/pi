// The owners' All people (`all-people.ts`, `AllPeople`; target §10, §14): every person in the Pi, an owner among them,
// with each role row naming them at a live place (a workspace, or a thing at the workspace it lives in, None rows
// too) and their groups once each; whole and live (a person made, renamed, given or taken a role or a membership
// anywhere, removed); owners only. Its acts: `removePerson` takes in one commit every role row, membership, mark and
// invite link of the person with them (the rows they set for others, the things they made and whom they brought in
// stay) and ends their sign-ins after it; `endSignIns` ends them and keeps the person; the store refuses a caller who
// is no owner, and any owner as the person (the caller included), at the write's turn.

import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { afterEach, beforeEach, describe, it } from "node:test";
import {
	AllPeople,
	type Ctx,
	BACKGROUND_CONTEXT as context,
	type P4Principal,
	type PersonId,
	type PiPersonRow,
	type Reference,
	until,
	type WorkspaceId,
} from "@earendil-works/p4/v1";
import { ids } from "@earendil-works/p4/v1/testing";
import { eventually, within } from "../../../test/until.ts";
import { ThingsStore } from "../contract.server.ts";
import type { Source } from "../contract.ts";
import { NO_PARENT } from "../tables.ts";
import { refused } from "./kind-server.ts";
import { Board } from "./kinds.ts";
import { signOutsStub, type World, world } from "./world.ts";

const BY: Source = { kind: "plugin", plugin: ids.plugin("test.maker") };

let w: World;
let store: Reference<typeof ThingsStore>;
let pi: WorkspaceId;
let owner: Extract<P4Principal, { kind: "person" }>;
/** The persons whose sign-ins the store ended, in order (`SignOuts`). */
let ended: string[];
/** The worlds a case stopped before it opened their store again (closed last: closing one removes its file). */
let stopped: World[];

beforeEach(async () => {
	stopped = [];
	await open();
	pi = (await store.workspaces.children.page({ parent: NO_PARENT }, 1, context)).items[0]!.workspace;
	const found = await store.machineOwner({}, context);
	owner = { kind: "person", person: found.person, name: found.name };
});

afterEach(async () => {
	await w.close(context);
	for (const each of stopped) await each.close(context);
});

/** Opens the world (its store at `at` when given), the sign-outs recorded. */
async function open(at?: string): Promise<void> {
	const stub = signOutsStub();
	ended = stub.ended;
	w = await world(context, [stub.plugin], at === undefined ? {} : { at });
	store = await w.host.get(ThingsStore, {}, context);
}

/**
 * Turns `person` into an owner, as no write of the store does (the owner flag is set at the first start only): the
 * store stopped, its row changed in the file, opened again.
 */
async function turnOwner(person: PersonId): Promise<void> {
	await w.stop(context);
	stopped.push(w);
	const file = new DatabaseSync(w.path);
	try {
		file.prepare(`UPDATE "pi.things.store:pi.things.persons" SET owner = 1 WHERE person = ?`).run(person);
	} finally {
		file.close();
	}
	await open(w.path);
}

const plain = (name: string, parent = pi) =>
	store.makeWorkspace({ kind: ids.kind("pi.things.plain"), workspace: parent, name, input: {}, by: BY }, context);

/** A person made by the test plugin; their principal. */
async function person(name: string): Promise<Extract<P4Principal, { kind: "person" }>> {
	return { kind: "person", person: await store.createPerson({ name, madeBy: BY }, context), name };
}

/** Runs `fn` as `principal` holding `AllPeople`, its list followed (as the sheet follows it). */
function holding<T>(
	principal: P4Principal,
	fn: (ref: Reference<typeof AllPeople>, ctx: Ctx<P4Principal>) => Promise<T>,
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
const callerOf = (who: Extract<P4Principal, { kind: "person" }>) => ({ kind: "person", person: who.person }) as const;

describe("every person in the Pi", () => {
	it("lists each person with their roles by live place and their groups once each; an owner among them", async () => {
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
		const kids = await store.makeGroup({ name: "Kids", managedBy: { kind: "people" } }, context);
		await store.addToGroup({ group: kids, person: leo.person, source: BY }, context);
		await store.addToGroup({ group: kids, person: leo.person, source: { kind: "manual" } }, context);
		await holding(owner, async (ref) => {
			const row = rowOf(ref, leo.person)!;
			assert.equal(row.owner, false);
			assert.deepEqual(
				row.roles
					.map(({ workspace, place, thing, role }) => [workspace, place, thing?.name ?? null, role])
					.sort((a, b) => String(a).localeCompare(String(b))),
				[
					[family, "Family", null, "editor"],
					[family, "Family", "Plan", "viewer"],
					[pi, "Root", null, "none"],
				].sort((a, b) => String(a).localeCompare(String(b))),
				"an archived place's rows are left out, a thing's there too",
			);
			assert.deepEqual(row.groups, [{ group: kids, name: "Kids", managedBy: { kind: "people" } }]);
			assert.equal(rowOf(ref, owner.person)?.owner, true);
		});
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
			await until(ref.list, () => rowOf(ref, leo.person)?.roles.length === 1, within("a role far below", ctx));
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

	it("ends a person's sign-ins and keeps them", async () => {
		const leo = await person("Leo");
		await holding(owner, (ref, ctx) => ref.endSignIns({ person: leo.person }, ctx));
		await eventually(
			() => ended,
			(persons) => persons.includes(leo.person),
		);
		assert.ok(
			w.rows("persons").some((row) => row.person === leo.person),
			"they stay",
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
			store.endSignIns({ person: kim.person, caller: callerOf(leo) }, context),
			"forbidden",
			"ownersOnly",
		);
		for (const write of [store.removePerson, store.endSignIns])
			await refused(write({ person: owner.person, caller: callerOf(owner) }, context), "invalid", "ownerNotRemoved");
		await refused(store.removePerson({ person: ids.person("nobody"), caller: callerOf(owner) }, context), "invalid");
		await turnOwner(kim.person);
		await refused(
			store.removePerson({ person: kim.person, caller: callerOf(owner) }, context),
			"invalid",
			"ownerNotRemoved",
		);
		await holding(owner, async (ref, ctx) => {
			await refused(ref.endSignIns({ person: kim.person }, ctx), "invalid", "ownerNotRemoved");
		});
		assert.deepEqual(ended, [], "nobody signed out");
		assert.equal(w.rows("persons").length, 3, "nobody removed");
	});
});
