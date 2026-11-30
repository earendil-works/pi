// The `Group` object and `GroupAccess` (`group-object.ts`, the index's group views in `access.ts`; target §10): a group's members show to its members, the owners, its managers and those it is present for (Leo
// holds Kids' members through Family, where Kids is put in; Kids taken out of Family turns his hold denied, live);
// anyone else is denied; a workspace-managed group's members are changed by a holder of Manage people in the managing
// workspace, a people-managed one's by owners only, a provider's or a share's by nobody here; an added member must be
// one the picker offers the caller (R18); the members list pages; a group view goes with its last holder (no growth,
// GC).

import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import {
	type Ctx,
	BACKGROUND_CONTEXT as context,
	type P4Principal,
	type Reference,
	until,
} from "@earendil-works/p4/v1";
import { collected, within } from "../../../test/until.ts";
import { GroupAccess, ThingsStore } from "../contract.server.ts";
import type { Party, Source } from "../contract.ts";
import { Group } from "../group.ts";
import { refused } from "./kind-server.ts";
import { type World, world } from "./world.ts";

const BY: Source = { kind: "plugin", plugin: "test" };

let w: World;
let store: Reference<typeof ThingsStore>;
let pi: string;

beforeEach(async () => {
	w = await world(context);
	store = await w.host.get(ThingsStore, {}, context);
	pi = (await store.workspaces.children.page({ parent: "" }, 1, context)).items[0]!.workspace;
});

afterEach(() => w.close(context));

/** A plain workspace under `parent`. */
const plain = (parent: string, name: string) =>
	store.make(
		{ kind: "things.workspace", familyMember: "things.plain", workspace: parent, name, input: {}, by: BY },
		context,
	);

/** A person (put into `workspace`, if given); their principal. */
async function person(name: string, workspace?: string): Promise<Extract<P4Principal, { kind: "person" }>> {
	const id = await store.createPerson({ name, madeBy: BY }, context);
	if (workspace !== undefined)
		await store.putParty({ workspace, party: { kind: "person", person: id }, source: BY }, context);
	return { kind: "person", id, name };
}

/** Runs `fn` as `principal` holding group `group`. */
function holding<T>(
	principal: P4Principal,
	group: string,
	fn: (ref: Reference<typeof Group>, ctx: Ctx<P4Principal>) => Promise<T>,
): Promise<T> {
	return w.host.root(
		async (ctx) => {
			const ref = await ctx.get(Group, { group }, { readyTimeout: 500 });
			// Followed, as a page showing it follows it (`members` has a value only while followed).
			(await ref.members.watch(ctx)).start(async () => {});
			return fn(ref, ctx);
		},
		context,
		{ principal },
	);
}

const groupParty = (group: string): Party => ({ kind: "group", group });

describe("who sees a group", () => {
	it("shows Kids' members to Leo, present in Family where Kids is put in; Kids taken out of Family denies him, live", async () => {
		const family = await plain(pi, "Family");
		const leo = await person("Leo", family);
		const kim = await person("Kim");
		const kids = await store.makeGroup({ name: "Kids", managedBy: { kind: "people" }, outside: false }, context);
		await store.addToGroup({ group: kids, person: kim.id, source: BY }, context);
		await store.putParty({ workspace: family, party: groupParty(kids), source: BY }, context);
		await holding(leo, kids, async (ref, ctx) => {
			assert.deepEqual([...ref.granted], []);
			assert.equal(ref.info.value.name, "Kids");
			await until(ref.members, (list) => list.rows.length === 1, within("the members", ctx));
			assert.deepEqual(
				ref.members.value.rows.map(({ person: id, name }) => [id, name]),
				[[kim.id, "Kim"]],
			);
			await store.removeParty({ workspace: family, party: groupParty(kids) }, context);
			await until(
				ref.state,
				(state) => state.kind === "failed" && state.cause.kind === "denied",
				within("Leo denied", ctx),
			);
		});
	});

	it("shows a group to its members and the owners; denies anyone else with `notGiven`", async () => {
		const kim = await person("Kim");
		const dana = await person("Dana");
		const owner = await store.machineOwner({}, context);
		const kids = await store.makeGroup(
			{ name: "Kids", managedBy: { kind: "thing", thing: "share" }, outside: true },
			context,
		);
		await store.addToGroup({ group: kids, person: kim.id, source: BY }, context);
		await holding(kim, kids, async (ref) => assert.deepEqual([...ref.granted], []));
		await holding({ kind: "person", id: owner.person, name: owner.name }, kids, async (ref) =>
			assert.deepEqual([...ref.granted], []),
		);
		await refused(
			holding(dana, kids, async () => null),
			"forbidden",
			"notGiven",
		);
	});
});

describe("who changes a group's members", () => {
	it("a workspace-managed group: a holder of Manage people in the managing workspace, live", async () => {
		const family = await plain(pi, "Family");
		const ann = await person("Ann", family);
		const leo = await person("Leo", family);
		const kids = await store.makeWorkspaceGroup({ workspace: family, name: "Kids", source: BY }, context);
		await holding(ann, kids, async (ref, ctx) => {
			assert.equal(ref.addMember, undefined);
			await store.setTicks(
				{
					source: BY,
					ticks: [
						{
							workspace: family,
							thing: family,
							party: { kind: "person", person: ann.id },
							tick: "managePeople",
							gives: true,
						},
					],
				},
				context,
			);
			await until(ref.state, () => ref.addMember !== undefined, within("Ann manages", ctx));
			await ref.addMember!({ person: leo.id }, ctx);
			await until(ref.members, (list) => list.rows.some(({ person: id }) => id === leo.id), within("Leo in", ctx));
			await ref.removeMember!({ person: leo.id }, ctx);
			await until(ref.members, (list) => list.rows.length === 0, within("Leo out", ctx));
		});
	});

	it("a people-managed group: owners only; a provider's: nobody here, the owner neither", async () => {
		const owner = await store.machineOwner({}, context);
		const principal = { kind: "person", id: owner.person, name: owner.name } as const;
		const kids = await store.makeGroup({ name: "Kids", managedBy: { kind: "people" }, outside: false }, context);
		const staff = await store.makeGroup(
			{ name: "Staff", managedBy: { kind: "provider", name: "radius" }, outside: false },
			context,
		);
		await holding(principal, kids, async (ref) =>
			assert.deepEqual([...ref.granted].sort(), ["addMember", "change", "removeMember"]),
		);
		await holding(principal, staff, async (ref) => assert.equal(ref.addMember, undefined));
	});

	it("adds only a person the picker offers the caller (R18): one sharing no workspace with them is refused", async () => {
		const family = await plain(pi, "Family");
		const club = await plain(pi, "Club");
		const ann = await person("Ann", family);
		const leo = await person("Leo", family);
		const stranger = await person("Stranger", club);
		const kids = await store.makeWorkspaceGroup({ workspace: family, name: "Kids", source: BY }, context);
		await store.setTicks(
			{
				source: BY,
				ticks: [
					{
						workspace: family,
						thing: family,
						party: { kind: "person", person: ann.id },
						tick: "managePeople",
						gives: true,
					},
				],
			},
			context,
		);
		await holding(ann, kids, async (ref, ctx) => {
			await refused(ref.addMember!({ person: stranger.id }, ctx), "invalid", "notOffered");
			await ref.addMember!({ person: leo.id }, ctx);
		});
	});
});

describe("a group view", () => {
	it("goes with its last holder: none left attached, its answers collected", async () => {
		const family = await plain(pi, "Family");
		const leo = await person("Leo", family);
		const kids = await store.makeWorkspaceGroup({ workspace: family, name: "Kids", source: BY }, context);
		const refs = await (async () => {
			const access = await w.host.get(GroupAccess, { group: kids, caller: `person:${leo.id}` }, context);
			assert.equal(access.access.value, "see");
			const kept = new WeakRef(access);
			access.release();
			return [kept];
		})();
		assert.ok(await collected(refs));
	});
});
