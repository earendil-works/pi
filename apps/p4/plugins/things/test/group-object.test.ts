// The `Group` object and `GroupAccess` (`group-object.ts`, the World's group views in `world.ts`; target §10): a
// group's members show to its members, the owners, its managers and those it is present for (Leo holds Kids' members
// through Family, where Kids is put in; Kids taken out of Family turns his hold denied, live); anyone else is denied; a
// workspace-managed group's members are changed by a holder of Manage people in the managing workspace, a
// people-managed one's by owners only, a provider's or a share's by nobody here; a guest sees no group's members where
// they count only as a guest; an added member must be one the picker offers the caller; the members come whole; a group
// view goes with its last holder (no growth, GC).

import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import {
	type Ctx,
	BACKGROUND_CONTEXT as context,
	type GroupId,
	type P4Principal,
	type Reference,
	until,
	type WorkspaceId,
} from "@earendil-works/p4/v1";
import { ids } from "@earendil-works/p4/v1/testing";
import { collected, within } from "../../../test/until.ts";
import { AccessHandles, GroupAccess, ThingsStore } from "../contract.server.ts";
import { callerKeyOf, type Party, type Source } from "../contract.ts";
import { Group } from "../group.ts";
import { thingsPlugin } from "../plugin.ts";
import { NO_PARENT } from "../tables.ts";
import { refused } from "./kind-server.ts";
import { type World, world } from "./world.ts";

const BY: Source = { kind: "plugin", plugin: ids.plugin("test") };

let w: World;
let store: Reference<typeof ThingsStore>;
let pi: WorkspaceId;

beforeEach(async () => {
	w = await world(context);
	store = await w.host.get(ThingsStore, {}, context);
	pi = (await store.workspaces.children.page({ parent: NO_PARENT }, 1, context)).items[0]!.workspace;
});

afterEach(() => w.close(context));

/** A plain workspace under `parent`. */
const plain = (parent: WorkspaceId, name: string) =>
	store.makeWorkspace(
		{ kind: ids.kind("@earendil-works/p4-things.plain"), workspace: parent, name, input: {}, by: BY },
		context,
	);

/** A person (put into `workspace`, if given); their principal. */
async function person(name: string, workspace?: WorkspaceId): Promise<Extract<P4Principal, { kind: "person" }>> {
	const id = await store.createPerson({ name, madeBy: BY }, context);
	if (workspace !== undefined)
		await store.putParty({ workspace, party: { kind: "person", person: id }, source: BY }, context);
	return { kind: "person", person: id, name };
}

/** Runs `fn` as `principal` holding group `group`. */
function holding<T>(
	principal: P4Principal,
	group: GroupId,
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

const groupParty = (group: GroupId): Party => ({ kind: "group", group });

describe("who sees a group", () => {
	it("shows Kids' members to Leo, present in Family where Kids is put in; Kids taken out of Family denies him, live", async () => {
		const family = await plain(pi, "Family");
		const leo = await person("Leo", family);
		const kim = await person("Kim");
		const kids = await store.makeGroup({ name: "Kids", managedBy: { kind: "people" }, outside: false }, context);
		await store.addToGroup({ group: kids, person: kim.person, source: BY }, context);
		await store.putParty({ workspace: family, party: groupParty(kids), source: BY }, context);
		await holding(leo, kids, async (ref, ctx) => {
			assert.deepEqual([...ref.granted], []);
			assert.equal(ref.info.value.name, "Kids");
			await until(ref.members, (list) => list.rows.length === 1, within("the members", ctx));
			assert.deepEqual(
				ref.members.value.rows.map(({ person, name }) => [person, name]),
				[[kim.person, "Kim"]],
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
			{ name: "Kids", managedBy: { kind: "thing", thing: ids.thing("share") }, outside: true },
			context,
		);
		await store.addToGroup({ group: kids, person: kim.person, source: BY }, context);
		await holding(kim, kids, async (ref) => assert.deepEqual([...ref.granted], []));
		await holding({ kind: "person", person: owner.person, name: owner.name }, kids, async (ref) =>
			assert.deepEqual([...ref.granted], []),
		);
		await refused(
			holding(dana, kids, async () => null),
			"forbidden",
			"notGiven",
		);
	});
});

describe("what a guest sees of a group", () => {
	it("denies a guest a group put in where they count only as a guest: they see no group's members there", async () => {
		// ERNDL-1247 test 5: a guest sees no other members, a group's included.
		const deploy = await plain(pi, "Deploy");
		const guests = await store.makeGroup(
			{ name: "Guests", managedBy: { kind: "workspace", workspace: deploy }, outside: true },
			context,
		);
		const kim = await person("Kim");
		await store.addToGroup({ group: guests, person: kim.person, source: BY }, context);
		await store.putParty({ workspace: deploy, party: groupParty(guests), source: BY }, context);
		const kids = await store.makeGroup({ name: "Kids", managedBy: { kind: "people" }, outside: false }, context);
		await store.putParty({ workspace: deploy, party: groupParty(kids), source: BY }, context);
		await refused(
			holding(kim, kids, async () => null),
			"forbidden",
			"notGiven",
		);
		// Put in by name, Kim counts as everyone there and sees it.
		await store.putParty({ workspace: deploy, party: { kind: "person", person: kim.person }, source: BY }, context);
		await holding(kim, kids, async (ref) => assert.equal(ref.info.value.name, "Kids"));
	});
});

describe("a group removed", () => {
	it("while held fails nothing: its holders' info is what they were admitted with (Opus)", async () => {
		const kim = await person("Kim");
		const kids = await store.makeGroup(
			{ name: "Kids", managedBy: { kind: "plugin", plugin: ids.plugin("kids") }, outside: false },
			context,
		);
		await store.addToGroup({ group: kids, person: kim.person, source: BY }, context);
		await holding(kim, kids, async (ref, ctx) => {
			(await ref.info.watch(ctx)).start(async () => {});
			assert.deepEqual(ref.info.value, {
				group: kids,
				name: "Kids",
				managedBy: { kind: "plugin", plugin: ids.plugin("kids") },
			});
			await store.deleteEverythingFrom({ source: { kind: "plugin", plugin: ids.plugin("kids") } }, context);
			assert.equal((await store.groups.one.page({ group: kids }, 1, context)).items.length, 0, "the group is gone");
			await until(
				ref.state,
				(state) => state.kind === "failed" && state.cause.kind === "denied",
				within("Kim denied", ctx),
			);
		});
		assert.deepEqual(
			w.errors.filter(({ kind }) => kind === "derive_failed" || kind === "object_failed"),
			[],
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
							party: { kind: "person", person: ann.person },
							tick: "managePeople",
							gives: true,
						},
					],
				},
				context,
			);
			await until(ref.state, () => ref.addMember !== undefined, within("Ann manages", ctx));
			await ref.addMember!({ person: leo.person }, ctx);
			await until(ref.members, (list) => list.rows.some((row) => row.person === leo.person), within("Leo in", ctx));
			// Added by hand: `manual`, no one's to take back (Mario).
			assert.deepEqual(ref.members.value.rows.find((row) => row.person === leo.person)?.source, { kind: "manual" });
			await ref.removeMember!({ person: leo.person }, ctx);
			await until(ref.members, (list) => list.rows.length === 0, within("Leo out", ctx));
		});
	});

	it("a grant of Manage people at the managing workspace reaches a held view whose group's only placement went (Astra)", async () => {
		// Home manages G, which is put only into Placed below it; P, in Home, sees G there. Placed removed: P gets
		// nothing; then Manage people granted at Home makes P the manager, for the view P holds as for a fresh one.
		const home = await plain(pi, "Home");
		const placed = await plain(home, "Placed");
		const p = await person("P", home);
		const caller = { kind: "person", person: p.person } as const;
		const g = await store.makeGroup(
			{ name: "G", managedBy: { kind: "workspace", workspace: home }, outside: false },
			context,
		);
		await store.putParty({ workspace: placed, party: groupParty(g), source: BY }, context);
		const index = (await w.host.registry(AccessHandles, context)).value!;
		const told: string[] = [];
		const observer = {
			advance: (call: { kind: string; value?: unknown }) =>
				void (call.kind === "value" && told.push(String(call.value))),
			end() {},
		};
		const held = await index.group(g, caller, observer as never, context);
		assert.equal(held?.value, "see");
		await store.removeWorkspace({ workspace: placed }, context);
		assert.deepEqual(told, ["none"]);
		await store.setTicks(
			{ source: BY, ticks: [{ workspace: home, thing: home, party: caller, tick: "managePeople", gives: true }] },
			context,
		);
		const fresh = await index.group(g, caller, { advance() {}, end() {} }, context);
		assert.equal(fresh?.value, "change");
		assert.deepEqual(told, ["none", "change"]);
		held?.detach();
		fresh?.detach();
	});

	it("a people-managed group: owners only; a provider's: nobody here, the owner neither", async () => {
		const owner = await store.machineOwner({}, context);
		const principal = { kind: "person", person: owner.person, name: owner.name } as const;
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

	it("adds only a person the picker offers the caller: one sharing no workspace with them is refused", async () => {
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
						party: { kind: "person", person: ann.person },
						tick: "managePeople",
						gives: true,
					},
				],
			},
			context,
		);
		await holding(ann, kids, async (ref, ctx) => {
			await refused(ref.addMember!({ person: stranger.person }, ctx), "invalid", "notOffered");
			await ref.addMember!({ person: leo.person }, ctx);
		});
	});
});

describe("a group's members", () => {
	it("follow a member's rename (the join reads the person's row)", async () => {
		// Opus, ERNDL-1273 round 1: the plan's claim that a rename reaches Group.members.
		const owner = await store.machineOwner({}, context);
		const kids = await store.makeGroup({ name: "Kids", managedBy: { kind: "people" }, outside: false }, context);
		const leo = await store.createPerson({ name: "Leo", madeBy: BY }, context);
		await store.addToGroup({ group: kids, person: leo, source: BY }, context);
		await holding({ kind: "person", person: owner.person, name: owner.name }, kids, async (ref, ctx) => {
			await until(ref.members, (list) => list.rows.length === 1, within("Leo", ctx));
			await store.renamePerson({ person: leo, name: "Leonardo" }, context);
			await until(ref.members, (list) => list.rows[0]?.name === "Leonardo", within("the new name", ctx));
		});
	});

	it("members come whole; a member added builds only their row, others keep their objects (cost audit)", async () => {
		const owner = await store.machineOwner({}, context);
		const kids = await store.makeGroup({ name: "Kids", managedBy: { kind: "people" }, outside: false }, context);
		for (let i = 0; i < 120; i++) {
			const id = await store.createPerson({ name: `p${i}`, madeBy: BY }, context);
			await store.addToGroup({ group: kids, person: id, source: BY }, context);
		}
		const late = await store.createPerson({ name: "late", madeBy: BY }, context);
		await holding({ kind: "person", person: owner.person, name: owner.name }, kids, async (ref, ctx) => {
			// More members than a list page (50): whole from the first value.
			await until(ref.members, (list) => list.rows.length > 0, within("the members", ctx));
			assert.equal(ref.members.value.moreAfter, false);
			const before = new Map(ref.members.value.rows.map((row) => [row.person, row]));
			assert.equal(before.size, 120);
			await store.addToGroup({ group: kids, person: late, source: BY }, context);
			await until(ref.members, (list) => list.rows.length === 121, within("the member added", ctx));
			const rebuilt = ref.members.value.rows.filter((row) => before.get(row.person) !== row);
			assert.deepEqual(
				rebuilt.map(({ name }) => name),
				["late"],
			);
		});
	});
});

describe("a group view", () => {
	it("goes with its last holder: none left attached, its answers collected", async () => {
		const family = await plain(pi, "Family");
		const leo = await person("Leo", family);
		const kids = await store.makeWorkspaceGroup({ workspace: family, name: "Kids", source: BY }, context);
		const refs = await (async () => {
			const access = await w.host.get(
				GroupAccess,
				{ group: kids, callerKey: callerKeyOf({ kind: "person", person: leo.person }) },
				context,
			);
			assert.equal(access.access.value, "see");
			const kept = new WeakRef(access);
			access.release();
			return [kept];
		})();
		assert.ok(await collected(refs));
	});
});

describe("what a group view costs", () => {
	it("computes, for a commit at a leaf, in proportion to that change, not to the tree a person in Pi is present in (Opus)", async () => {
		// Pi > Org > 4 teams > 10 projects each. G is put into Org; Pia, put into Pi, is hidden at Org, so she is
		// counted present nowhere G is: her view looks at Org's 45 workspaces and answers `none`.
		const org = await plain(pi, "Org");
		const projects: WorkspaceId[] = [];
		for (let t = 0; t < 4; t++) {
			const team = await plain(org, `team ${t}`);
			for (let p = 0; p < 10; p++) projects.push(await plain(team, `project ${t}.${p}`));
		}
		const pia = await person("Pia", pi);
		const bob = await person("Bob");
		const g = await store.makeGroup({ name: "G", managedBy: { kind: "people" }, outside: false }, context);
		await store.putParty({ workspace: org, party: groupParty(g), source: BY }, context);
		const piaParty = { kind: "person", person: pia.person } as const;
		await store.setSwitch({ workspace: org, item: { kind: "party", party: piaParty }, shown: false }, context);
		const attached = Promise.withResolvers<void>();
		const kept = Promise.withResolvers<void>();
		const holds = w.host.root(
			async (ctx) => {
				const view = (
					await ctx.get(GroupAccess, { group: g, callerKey: callerKeyOf({ kind: "person", person: pia.person }) })
				).access;
				(await view.watch(ctx)).start(async () => {});
				await until(view, (value) => value === "none", within("the group view", ctx));
				attached.resolve();
				await kept.promise;
			},
			context,
			{ principal: { kind: "server" } },
		);
		await attached.promise;
		const rows = w.count(thingsPlugin.id("world-computes"));
		// A commit at one project: Bob put in there.
		await store.putParty(
			{ workspace: projects[17]!, party: { kind: "person", person: bob.person }, source: BY },
			context,
		);
		const perCommit = w.count(thingsPlugin.id("world-computes")) - rows;
		kept.resolve();
		await holds;
		// The project computed again (and what below it is watched): none of Org's other 44.
		assert.ok(perCommit <= 2, `a commit at one project computed ${perCommit} workspaces`);
	});

	it("computes, to attach and when its caller joins a group, where the caller and the group meet, not the tree a person in Pi is present in (cost audit)", async () => {
		// Pi > Org > 4 teams > 10 projects each; Pia is put into Pi and is in 4 groups, one put into each team; G,
		// which she is not in, is put into team 2: they meet at team 2 only, where she sees it.
		const org = await plain(pi, "Org");
		const teams: WorkspaceId[] = [];
		for (let t = 0; t < 4; t++) {
			const team = await plain(org, `team ${t}`);
			teams.push(team);
			for (let p = 0; p < 10; p++) await plain(team, `project ${t}.${p}`);
		}
		const pia = await person("Pia", pi);
		for (const team of teams) {
			const theirs = await store.makeGroup(
				{ name: `of ${team}`, managedBy: { kind: "people" }, outside: false },
				context,
			);
			await store.addToGroup({ group: theirs, person: pia.person, source: BY }, context);
			await store.putParty({ workspace: ids.workspace(team), party: groupParty(theirs), source: BY }, context);
		}
		const g = await store.makeGroup({ name: "G", managedBy: { kind: "people" }, outside: false }, context);
		await store.putParty({ workspace: teams[2]!, party: groupParty(g), source: BY }, context);
		const other = await store.makeGroup({ name: "Other", managedBy: { kind: "people" }, outside: false }, context);
		const attached = Promise.withResolvers<void>();
		const kept = Promise.withResolvers<void>();
		const before = w.count(thingsPlugin.id("world-computes"));
		let attachRows = 0;
		const holds = w.host.root(
			async (ctx) => {
				const view = (
					await ctx.get(GroupAccess, { group: g, callerKey: callerKeyOf({ kind: "person", person: pia.person }) })
				).access;
				(await view.watch(ctx)).start(async () => {});
				await until(view, (value) => value === "see", within("the group view", ctx));
				attachRows = w.count(thingsPlugin.id("world-computes")) - before;
				attached.resolve();
				await kept.promise;
			},
			context,
			{ principal: { kind: "server" } },
		);
		await attached.promise;
		const joined = w.count(thingsPlugin.id("world-computes"));
		await store.addToGroup({ group: other, person: pia.person, source: BY }, context);
		const joinRows = w.count(thingsPlugin.id("world-computes")) - joined;
		kept.resolve();
		await holds;
		// The workspaces from Pi down to team 2, where she and G meet: none of the 45 below Org.
		assert.ok(attachRows <= 4, `the attach computed ${attachRows} workspaces`);
		assert.ok(joinRows <= 4, `a group joined computed ${joinRows} workspaces`);
	});

	it("computes nothing for a group put nowhere its caller is: its presence is looked for only where both may be", async () => {
		for (let p = 0; p < 10; p++) await plain(pi, `project ${p}`);
		const pia = await person("Pia", pi);
		const g = await store.makeGroup({ name: "G", managedBy: { kind: "people" }, outside: false }, context);
		const reads = w.count(thingsPlugin.id("world-computes"));
		const answer = await w.host.root(
			async (ctx) => {
				const view = (
					await ctx.get(GroupAccess, { group: g, callerKey: callerKeyOf({ kind: "person", person: pia.person }) })
				).access;
				(await view.watch(ctx)).start(async () => {});
				return until(view, (value) => value !== undefined, within("the group view", ctx));
			},
			context,
			{ principal: { kind: "server" } },
		);
		assert.equal(answer, "none");
		// The group's row, Pia's person and groups, her lines and the group's (none): no workspace of Pi's 11 computed.
		assert.equal(w.count(thingsPlugin.id("world-computes")) - reads, 0);
	});

	it("follows a group shown or hidden from above at one workspace, looking only there (Opus)", async () => {
		// Org > 6 projects; G is put into Org; Pia only into project 3, which shows no people from above at first.
		const org = await plain(pi, "Org");
		const projects: WorkspaceId[] = [];
		for (let p = 0; p < 6; p++) projects.push(await plain(org, `project ${p}`));
		const at = projects[3]!;
		const pia = await person("Pia", ids.workspace(at));
		const g = await store.makeGroup({ name: "G", managedBy: { kind: "people" }, outside: false }, context);
		await store.putParty({ workspace: org, party: groupParty(g), source: BY }, context);
		await store.setDefaults({ workspace: ids.workspace(at), showsPeople: false }, context);
		const caller = callerKeyOf({ kind: "person", person: pia.person });
		const attached = Promise.withResolvers<void>();
		const kept = Promise.withResolvers<void>();
		const holds = w.host.root(
			async (ctx) => {
				const view = (await ctx.get(GroupAccess, { group: g, callerKey: caller })).access;
				(await view.watch(ctx)).start(async () => {});
				await until(view, (value) => value === "none", within("not shown", ctx));
				attached.resolve();
				await kept.promise;
			},
			context,
			{ principal: { kind: "server" } },
		);
		await attached.promise;
		const now = async (value: string, what: string) =>
			until(
				(await w.host.get(GroupAccess, { group: g, callerKey: caller }, context)).access,
				(seen) => seen === value,
				within(what, context),
			);
		await store.setDefaults({ workspace: ids.workspace(at), showsPeople: true }, context);
		await now("see", "shown from above");
		await store.setDefaults({ workspace: ids.workspace(at), showsPeople: false }, context);
		await now("none", "not shown again");
		kept.resolve();
		await holds;
	});
});
