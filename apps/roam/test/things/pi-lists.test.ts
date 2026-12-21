// The owners' All groups and All invite links (`all-groups.ts` with `AllGroups`, `invite-links.ts`' `allInviteLinks`
// with `AllInviteLinks`; target §10, §14, §20 "This Pi"): every group in the Pi with who manages it (a workspace by
// name) and its members counted once each, and every open link in the Pi with where it was made; each whole and live (a
// group made, a member added or taken, a place renamed; a link made, revoked or expired), each link's people saying who
// a revoke removes as the revoke does (only a live place keeps a person, a role at an archived place going with them);
// owners only.

import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import {
	type Ctx,
	BACKGROUND_CONTEXT as context,
	type PersonId,
	type PiRoamPrincipal,
	type Reference,
	type Source,
	until,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { ids, refused, within } from "@earendil-works/pi-roam/v1/testing";
import { ThingsStore } from "../../src/things/contract.server.ts";
import { partyKey } from "../../src/things/contract.ts";
import { AllGroups, AllInviteLinks, InviteLink } from "../../src/things/lists.ts";
import type { InviteId } from "../../src/things/people.ts";
import { NO_PARENT } from "../../src/things/tables.ts";
import { TestArea } from "./kinds.ts";
import { type World, world } from "./world.ts";

const BY: Source = { kind: "plugin", plugin: ids.plugin("test.maker") };

let w: World;
let store: Reference<typeof ThingsStore>;
let pi: WorkspaceId;
let owner: Extract<PiRoamPrincipal, { kind: "person" }>;

beforeEach(async () => {
	w = await world(context);
	store = await w.host.get(ThingsStore, {}, context);
	pi = (await store.workspaces.children.page({ parent: NO_PARENT }, 1, context)).items[0]!.workspace;
	const found = await store.machineOwner({}, context);
	owner = { kind: "person", person: found.person, name: found.name };
});

afterEach(async () => {
	await w.close(context);
});

const plain = (name: string) =>
	store.makeWorkspace({ kind: TestArea.name, workspace: pi, name, input: {}, by: BY }, context);

const person = (name: string) => store.createPerson({ name, madeBy: BY }, context);

/** Runs `fn` as `principal` holding `AllGroups`, its list followed (as its sheet follows it). */
function holdingGroups<T>(
	principal: PiRoamPrincipal,
	fn: (ref: Reference<typeof AllGroups>, ctx: Ctx<PiRoamPrincipal>) => Promise<T>,
): Promise<T> {
	return w.host.root(
		async (ctx) => {
			const ref = await ctx.get(AllGroups, {}, { readyTimeout: 500 });
			(await ref.list.watch(ctx)).start(async () => {});
			await until(ref.list, (list) => list.rows.length > 0, within("the groups", ctx));
			return fn(ref, ctx);
		},
		context,
		{ principal },
	);
}

/** Runs `fn` as `principal` holding `AllInviteLinks`, its list followed (as its sheet follows it). */
function holdingLinks<T>(
	principal: PiRoamPrincipal,
	fn: (ref: Reference<typeof AllInviteLinks>, ctx: Ctx<PiRoamPrincipal>) => Promise<T>,
): Promise<T> {
	return w.host.root(
		async (ctx) => {
			const ref = await ctx.get(AllInviteLinks, {}, { readyTimeout: 500 });
			(await ref.list.watch(ctx)).start(async () => {});
			await until(ref.list, (list) => list.rows.length > 0, within("the links", ctx));
			return fn(ref, ctx);
		},
		context,
		{ principal },
	);
}

describe("All groups", () => {
	it("lists every group with its manager and its members once each, live", async () => {
		const family = await plain("Family");
		const kids = await store.makeWorkspaceGroup({ workspace: family, name: "Kids" }, context);
		const crew = await store.makeGroup({ name: "Crew", managedBy: { kind: "people" } }, context);
		const leo = await person("Leo");
		// Leo in Kids by two sources: one member.
		await store.addToGroup({ group: kids, person: leo, source: BY }, context);
		await store.addToGroup({ group: kids, person: leo, source: { kind: "manual" } }, context);
		await holdingGroups(owner, async (ref, ctx) => {
			const rowOf = (group: string) => ref.list.value.rows.find((row) => row.group === group);
			assert.deepEqual(rowOf(kids), {
				group: kids,
				name: "Kids",
				managedBy: { kind: "workspace", workspace: family },
				place: "Family",
				members: 1,
			});
			assert.deepEqual(rowOf(crew), {
				group: crew,
				name: "Crew",
				managedBy: { kind: "people" },
				place: "",
				members: 0,
			});
			const ann = await person("Ann");
			await store.addToGroup({ group: crew, person: ann, source: BY }, context);
			await until(ref.list, () => rowOf(crew)?.members === 1, within("a member added", ctx));
			await store.renameWorkspace({ workspace: family, name: "Home" }, context);
			await until(ref.list, () => rowOf(kids)?.place === "Home", within("its place renamed", ctx));
			await store.removeFromGroup({ group: crew, person: ann, source: BY }, context);
			await until(ref.list, () => rowOf(crew)?.members === 0, within("a member taken out", ctx));
			const late = await store.makeGroup({ name: "Late", managedBy: { kind: "people" } }, context);
			await until(ref.list, () => rowOf(late) !== undefined, within("a group made", ctx));
		});
	});

	it("admits owners only", async () => {
		const leo = { kind: "person", person: await person("Leo"), name: "Leo" } as const;
		await refused(
			holdingGroups(leo, async () => null),
			"forbidden",
		);
	});
});

describe("All invite links", () => {
	it("lists every open link with where it was made, live: made, revoked, expired, its place renamed", async () => {
		const family = await plain("Family");
		const club = await plain("Club");
		const asOwner: Source = { kind: "person", person: owner.person };
		const first = await store.createInvite({ workspace: family, role: "viewer", by: asOwner }, context);
		await holdingLinks(owner, async (ref, ctx) => {
			const rowOf = (invite: string) => ref.list.value.rows.find((row) => row.invite === invite);
			const row = rowOf(first.invite);
			assert.deepEqual([row?.workspace, row?.place, row?.link.role], [family, "Family", "viewer"]);
			const second = await store.createInvite({ workspace: club, role: "editor", by: asOwner }, context);
			await until(ref.list, () => rowOf(second.invite)?.place === "Club", within("a link made", ctx));
			await store.renameWorkspace({ workspace: club, name: "Club house" }, context);
			await until(ref.list, () => rowOf(second.invite)?.place === "Club house", within("its place renamed", ctx));
			await store.revokeInvite({ workspace: family, invite: first.invite, removePeople: false }, context);
			await until(ref.list, () => rowOf(first.invite) === undefined, within("a link revoked", ctx));
			// A link valid for a moment leaves the list once it expires, with no write.
			const brief = await store.createInvite({ workspace: club, role: "viewer", expires: 50, by: asOwner }, context);
			await until(ref.list, () => rowOf(brief.invite) !== undefined, within("a brief link made", ctx));
			await until(ref.list, () => rowOf(brief.invite) === undefined, within("the brief link expired", ctx));
			assert.ok(rowOf(second.invite) !== undefined, "the open link stays");
		});
	});

	it("says who a revoke removes as the revoke does: only a live place keeps a person, live", async () => {
		const family = await plain("Family");
		const club = await plain("Club");
		const project = await plain("Project");
		const asOwner: Source = { kind: "person", person: owner.person };
		const { link, invite } = await store.createInvite(
			{ workspace: family, role: "viewer", uses: "unlimited", by: asOwner },
			context,
		);
		const redeem = async (name: string) => {
			const added = await store.redeemInvite({ link, name }, context);
			return added.kind === "made" ? added.person : assert.fail(`${name} made`);
		};
		const [leo, kim, mia] = [await redeem("Leo"), await redeem("Kim"), await redeem("Mia")];
		const role = (person: PersonId, workspace: WorkspaceId) =>
			store.setRole(
				{ workspace, party: { kind: "person", person }, role: "participant", source: BY, by: BY },
				context,
			);
		// The owners' All invite links opens a link's sheet with its people: `InviteLink`, Share through Pi's Admin row.
		await w.host.root(
			async (ctx) => {
				const ref = await ctx.get(InviteLink, { workspace: family, invite: invite as InviteId });
				(await ref.people.watch(ctx)).start(async () => {});
				const goes = (person: PersonId) => ref.people.value?.rows.find((each) => each.person === person)?.goes;
				await until(
					ref.people,
					() => [leo, kim, mia].every((each) => goes(each) === true),
					within("all three go", ctx),
				);
				// Someone else gives Kim a role at a live place, Leo one at a place that is then archived: Kim stays, Leo
				// goes again once his place is archived (a role there keeps no one).
				await role(kim, club);
				await role(leo, project);
				await until(ref.people, () => goes(kim) === false && goes(leo) === false, within("both stay", ctx));
				await store.setArchived({ parent: pi, workspace: project, archived: true }, context);
				await until(ref.people, () => goes(leo) === true, within("Leo goes again", ctx));
				const promised = { leo: goes(leo), kim: goes(kim), mia: goes(mia) };
				await store.revokeInvite({ workspace: family, invite, removePeople: true }, ctx);
				const gone = (person: PersonId) => !w.rows("persons").some((row) => row.person === person);
				assert.deepEqual(
					{ leo: gone(leo), kim: gone(kim), mia: gone(mia) },
					promised,
					"the revoke does what it said",
				);
			},
			context,
			{ principal: owner },
		);
		// Leo's role went with him: the place restored has none for him.
		await store.setArchived({ parent: pi, workspace: project, archived: false }, context);
		const leoKey = partyKey({ kind: "person", person: leo });
		assert.ok(!w.rows("roles").some((row) => row.partyKey === leoKey), "no role of Leo's left");
	});

	it("admits owners only", async () => {
		const leo = { kind: "person", person: await person("Leo"), name: "Leo" } as const;
		await refused(
			holdingLinks(leo, async () => null),
			"forbidden",
		);
	});
});
