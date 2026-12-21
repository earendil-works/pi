// The `Person` object (`person-object.ts`; target §10): a person holds themself with the tick `rename`
// (`renamePerson`), an owner holds anyone without it (live as the flag is given or taken), everyone else (another
// member, a session's agent, the server) is denied; a removed person denies every holder, live. Its info follows the
// person's row (a rename included); its groups come whole, one row per source in the one row shape (an outside group
// too), each with its home (its managing workspace, else Pi), and follow memberships live.

import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import {
	type Ctx,
	BACKGROUND_CONTEXT as context,
	type GroupId,
	type ManagedBy,
	Person,
	type PersonId,
	type PiRoamPrincipal,
	type Reference,
	type Source,
	until,
} from "@earendil-works/pi-roam/v1";
import { ids, refused, within } from "@earendil-works/pi-roam/v1/testing";
import { ThingsStore } from "../../src/things/contract.server.ts";
import { NO_PARENT } from "../../src/things/tables.ts";
import { type World, world } from "./world.ts";

const BY: Source = { kind: "plugin", plugin: ids.plugin("test.maker") };
const SHARE: Source = { kind: "thing", thing: ids.thing("a-share") };

let w: World;
let store: Reference<typeof ThingsStore>;
let owner: Extract<PiRoamPrincipal, { kind: "person" }>;

beforeEach(async () => {
	w = await world(context);
	store = await w.host.get(ThingsStore, {}, context);
	const found = await store.machineOwner({}, context);
	owner = { kind: "person", person: found.person, name: found.name };
});

afterEach(() => w.close(context));

/** A person made by `madeBy`; their principal. */
async function person(name: string, madeBy: Source = BY): Promise<Extract<PiRoamPrincipal, { kind: "person" }>> {
	return { kind: "person", person: await store.createPerson({ name, madeBy }, context), name };
}

/** Runs `fn` as `principal` holding person `person`, its groups followed (as a page showing them follows them). */
function holding<T>(
	principal: PiRoamPrincipal,
	person: PersonId,
	fn: (ref: Reference<typeof Person>, ctx: Ctx<PiRoamPrincipal>) => Promise<T>,
): Promise<T> {
	return w.host.root(
		async (ctx) => {
			const ref = await ctx.get(Person, { person }, { readyTimeout: 500 });
			(await ref.groups.watch(ctx)).start(async () => {});
			return fn(ref, ctx);
		},
		context,
		{ principal },
	);
}

describe("who holds a person", () => {
	it("admits the person with `rename` and an owner without it", async () => {
		const leo = await person("Leo");
		await holding(leo, leo.person, async (ref) => {
			assert.ok(ref.granted.has("rename"));
			assert.notEqual(ref.renamePerson, undefined);
			assert.deepEqual(ref.info.value, { person: leo.person, name: "Leo", owner: false });
		});
		await holding(owner, leo.person, async (ref) => {
			assert.equal(ref.granted.has("rename"), false);
			assert.equal(ref.renamePerson, undefined);
			assert.equal(ref.info.value.name, "Leo");
		});
		await holding(owner, owner.person, async (ref) => {
			assert.ok(ref.granted.has("rename"));
			assert.equal(ref.info.value.owner, true);
		});
	});

	it("denies another person, a session's agent and the server", async () => {
		const leo = await person("Leo");
		const kim = await person("Kim");
		for (const principal of [kim, { kind: "worker", session: ids.session("s1") }, { kind: "server" }] as const) {
			await refused(
				holding(principal, leo.person, async () => null),
				"forbidden",
				"notGiven",
			);
		}
	});

	it("admits a person made an owner, live, and denies their hold once the flag is taken", async () => {
		const leo = await person("Leo");
		const kim = await person("Kim");
		await refused(
			holding(kim, leo.person, async () => null),
			"forbidden",
		);
		await store.setOwner({ person: kim.person, owner: true }, context);
		await holding(kim, leo.person, async (ref, ctx) => {
			assert.equal(ref.granted.has("rename"), false);
			assert.equal(ref.info.value.name, "Leo");
			await store.setOwner({ person: kim.person, owner: false }, context);
			await until(
				ref.state,
				(state) => state.kind === "failed" && state.cause.kind === "denied",
				within("the former owner's hold denied", ctx),
			);
		});
	});

	it("follows the person's own owner flag in their info", async () => {
		const leo = await person("Leo");
		await holding(leo, leo.person, async (ref, ctx) => {
			await store.setOwner({ person: leo.person, owner: true }, context);
			await until(ref.info, (info) => info.owner, within("made an owner", ctx));
			await store.setOwner({ person: leo.person, owner: false }, context);
			await until(ref.info, (info) => !info.owner, within("removed as owner", ctx));
		});
	});

	it("denies every holder once the person is removed, live", async () => {
		const leo = await person("Leo", SHARE);
		await holding(owner, leo.person, async (ref, ctx) => {
			await store.deleteEverythingFrom({ source: SHARE }, context);
			await until(
				ref.state,
				(state) => state.kind === "failed" && state.cause.kind === "denied",
				within("the owner's hold denied", ctx),
			);
		});
	});
});

describe("a person's info and rename", () => {
	it("renames the person themself and follows the row: their info and every reader of the row", async () => {
		const leo = await person("Leo");
		await holding(leo, leo.person, async (ref, ctx) => {
			await ref.renamePerson!({ name: "Leonardo" }, ctx);
			await until(ref.info, (info) => info.name === "Leonardo", within("the new name", ctx));
		});
		assert.equal((await store.persons.one.page({ person: leo.person }, 1, context)).items[0]?.name, "Leonardo");
	});

	it("keeps the name as sent: the page trims, the method doesn't", async () => {
		// Astra, ERNDL-1273 round 1: the method's comment said it trims.
		const leo = await person("Leo");
		await holding(leo, leo.person, async (ref, ctx) => {
			await ref.renamePerson!({ name: " Leo " }, ctx);
		});
		assert.equal((await store.persons.one.page({ person: leo.person }, 1, context)).items[0]?.name, " Leo ");
	});

	it("refuses an empty name and one of more than 200 characters", async () => {
		const leo = await person("Leo");
		await holding(leo, leo.person, async (ref, ctx) => {
			await refused(ref.renamePerson!({ name: "" }, ctx), "invalid");
			await refused(ref.renamePerson!({ name: "x".repeat(201) }, ctx), "invalid");
		});
	});

	it("the store refuses a rename of a person who isn't there", async () => {
		await refused(store.renamePerson({ person: ids.person("nobody"), name: "Kim" }, context), "invalid");
	});
});

describe("a person's groups", () => {
	it("come whole, one row per source with the group's name and manager, an outside group too, live", async () => {
		const leo = await person("Leo");
		const groups: GroupId[] = [];
		// More groups than a list page (50): whole from the first value.
		for (let i = 0; i < 60; i++) {
			const group = await store.makeGroup({ name: `g${i}`, managedBy: { kind: "people" } }, context);
			await store.addToGroup({ group, person: leo.person, source: BY }, context);
			groups.push(group);
		}
		const guests = await store.makeGroup(
			{ name: "Guests", managedBy: { kind: "workspace", workspace: ids.workspace("w1") } },
			context,
		);
		await store.addToGroup({ group: guests, person: leo.person, source: BY }, context);
		await store.addToGroup({ group: guests, person: leo.person, source: { kind: "manual" } }, context);
		await holding(leo, leo.person, async (ref, ctx) => {
			await until(ref.groups, (list) => list.rows.length > 0, within("the groups", ctx));
			assert.equal(ref.groups.value.rows.length, 62);
			assert.equal(ref.groups.value.moreAfter, false);
			assert.deepEqual(
				ref.groups.value.rows
					.filter(({ group }) => group === guests)
					.sort((a, b) => a.source.kind.localeCompare(b.source.kind))
					.map(({ name, managedBy, source }) => [name, managedBy, source]),
				[
					["Guests", { kind: "workspace", workspace: ids.workspace("w1") }, { kind: "manual" }],
					["Guests", { kind: "workspace", workspace: ids.workspace("w1") }, BY],
				],
			);
			await store.removeFromGroup({ group: groups[0]!, person: leo.person, source: BY }, context);
			await until(
				ref.groups,
				(list) => !list.rows.some(({ group }) => group === groups[0]),
				within("out of g0", ctx),
			);
		});
	});

	// Astra, ERNDL-1723 round 1 (must 3): a member present nowhere opens their group at its home, Pi's id included.
	it("gives each group row its home: its managing workspace, else Pi's id", async () => {
		const leo = await person("Leo");
		const pi = (await store.workspaces.children.page({ parent: NO_PARENT }, 1, context)).items[0]!.workspace;
		const managers = [
			{ kind: "people" },
			{ kind: "workspace", workspace: ids.workspace("w1") },
			{ kind: "plugin", plugin: ids.plugin("pi.sign-in"), name: "radius" },
			{ kind: "plugin", plugin: ids.plugin("acme.polls") },
		] as const;
		for (const managedBy of managers) {
			const group = await store.makeGroup({ name: managerName(managedBy), managedBy }, context);
			await store.addToGroup({ group, person: leo.person, source: BY }, context);
		}
		await holding(leo, leo.person, async (ref, ctx) => {
			await until(ref.groups, (list) => list.rows.length === managers.length, within("the groups", ctx));
			assert.deepEqual(
				Object.fromEntries(ref.groups.value.rows.map((row) => [row.name, row.home])),
				{ people: pi, workspace: ids.workspace("w1"), "plugin radius": pi, plugin: pi },
				"a group row's home is its managing workspace, else Pi",
			);
		});
	});

	it("reads each manager back from its key: owners, a workspace, a plugin's named source, a plugin", async () => {
		const leo = await person("Leo");
		const managers = [
			{ kind: "people" },
			{ kind: "workspace", workspace: ids.workspace("w1") },
			{ kind: "plugin", plugin: ids.plugin("pi.sign-in"), name: "radius" },
			{ kind: "plugin", plugin: ids.plugin("acme.polls") },
		] as const;
		for (const managedBy of managers) {
			const group = await store.makeGroup({ name: managerName(managedBy), managedBy }, context);
			await store.addToGroup({ group, person: leo.person, source: BY }, context);
		}
		await holding(leo, leo.person, async (ref, ctx) => {
			await until(ref.groups, (list) => list.rows.length === managers.length, within("the groups", ctx));
			const byName = new Map(ref.groups.value.rows.map((row) => [row.name, row.managedBy]));
			for (const managedBy of managers) assert.deepEqual(byName.get(managerName(managedBy)), managedBy);
		});
	});
});

/** A test group's name for its manager `managedBy`: its kind, and a named source's name. */
function managerName(managedBy: ManagedBy): string {
	return managedBy.kind === "plugin" && managedBy.name !== undefined ? `plugin ${managedBy.name}` : managedBy.kind;
}
