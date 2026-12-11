// The `Group` object and `GroupAccess` (`group-object.ts`, the World's group views in `world.ts`; target §10): a
// group's members show to its members, the owners, its managers and those it is present for (Leo holds Kids' members
// through Family, where Kids has a row; Kids' row removed there turns his hold denied, live); anyone else is denied; a
// workspace-managed group's members, name and existence are changed by an Admin (Share) in the managing workspace, a
// people-managed one's by owners only, a provider's or a plugin's by nobody here; an added member must be one the
// picker offers the caller; a rename reaches every holder's info live and re-admits nobody; a holder's info keeps its
// last row until a removal's denial; a removal (`Workspace.removeGroup`, Share there and the manager check) takes the
// group's memberships, role rows and invite links, keeps its members, and denies its holders; both, and a member's
// addition and removal, are refused at the write's turn for a caller no longer its manager (`Group` hands the store its
// holder as the caller); a removal keeps a provider's and a thing's rows; the members come whole; a group view goes with
// its last holder (no growth, GC).

import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import {
	type Ctx,
	callerKeyOf,
	BACKGROUND_CONTEXT as context,
	Group,
	type GroupId,
	isChordError,
	type P4Principal,
	type Party,
	type Reference,
	type Source,
	sessionOf,
	until,
	Workspace,
	type WorkspaceId,
} from "@earendil-works/p4/v1";
import { ids, refused, within } from "@earendil-works/p4/v1/testing";
import { messageKey } from "../../src/api/v1/testing/kind-server.ts";
import { AccessRules } from "../../src/things/access-rules.ts";
import { AccessHandles, GroupAccess, ThingsStore } from "../../src/things/contract.server.ts";
import { partyKey } from "../../src/things/contract.ts";
import { thingsPlugin } from "../../src/things/plugin.ts";
import { NO_PARENT } from "../../src/things/tables.ts";
import { collected } from "../until.ts";
import { TestArea, TestSession } from "./kinds.ts";
import { type World, world } from "./world.ts";

const BY: Source = { kind: "plugin", plugin: ids.plugin("test.maker") };

let w: World;
let store: Reference<typeof ThingsStore>;
let pi: WorkspaceId;

beforeEach(async () => {
	w = await world(context);
	store = await w.host.get(ThingsStore, {}, context);
	pi = (await store.workspaces.children.page({ parent: NO_PARENT }, 1, context)).items[0]!.workspace;
});

afterEach(() => w.close(context));

/** A workspace under `parent`. */
const plain = (parent: WorkspaceId, name: string) =>
	store.makeWorkspace({ kind: TestArea.name, workspace: parent, name, input: {}, by: BY }, context);

/** A person (put into `workspace`, if given); their principal. */
async function person(name: string, workspace?: WorkspaceId): Promise<Extract<P4Principal, { kind: "person" }>> {
	const id = await store.createPerson({ name, madeBy: BY }, context);
	if (workspace !== undefined)
		await store.setRole(
			{ workspace, party: { kind: "person", person: id }, role: "editor", source: BY, by: BY },
			context,
		);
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

/** Asserts `promise` is refused `forbidden` with `notGiven`; `rule` names what refused it when it is not. */
const denied = (promise: Promise<unknown>, rule: string) =>
	assert.rejects(
		promise,
		(error: unknown) => isChordError(error) && error.code === "forbidden" && messageKey(error) === "notGiven",
		rule,
	);

describe("who sees a group", () => {
	it("shows Kids' members to Leo, present in Family where Kids is put in; Kids taken out of Family denies him, live", async () => {
		const family = await plain(pi, "Family");
		const leo = await person("Leo", family);
		const kim = await person("Kim");
		const kids = await store.makeGroup({ name: "Kids", managedBy: { kind: "people" } }, context);
		await store.addToGroup({ group: kids, person: kim.person, source: BY }, context);
		await store.setRole({ workspace: family, party: groupParty(kids), role: "editor", source: BY, by: BY }, context);
		await holding(leo, kids, async (ref, ctx) => {
			assert.deepEqual([...ref.granted], []);
			assert.equal(ref.info.value.name, "Kids");
			await until(ref.members, (list) => list.rows.length === 1, within("the members", ctx));
			assert.deepEqual(
				ref.members.value.rows.map(({ person, name }) => [person, name]),
				[[kim.person, "Kim"]],
			);
			await store.unsetRole({ workspace: family, party: groupParty(kids) }, context);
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
			{ name: "Kids", managedBy: { kind: "plugin", plugin: ids.plugin("share") } },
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

describe("a group removed", () => {
	it("while held fails nothing: its holders are denied (Opus)", async () => {
		const kim = await person("Kim");
		const kids = await store.makeGroup(
			{ name: "Kids", managedBy: { kind: "plugin", plugin: ids.plugin("kids") } },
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
	it("a workspace-managed group: a holder of Share (Admin) in the managing workspace, live", async () => {
		const family = await plain(pi, "Family");
		const ann = await person("Ann", family);
		const leo = await person("Leo", family);
		const kids = await store.makeWorkspaceGroup({ workspace: family, name: "Kids" }, context);
		// Kids given a role in Family: Ann, an Editor there, sees it.
		await store.setRole({ workspace: family, party: groupParty(kids), role: "editor", source: BY, by: BY }, context);
		await holding(ann, kids, async (ref, ctx) => {
			assert.equal(ref.addMember, undefined);
			// An Admin in Family: Share there, the group's manager.
			await store.setRole(
				{ workspace: family, party: { kind: "person", person: ann.person }, role: "admin", source: BY, by: BY },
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

	it("a grant of Share (Admin) at the managing workspace reaches a held view whose group's only placement went (Astra)", async () => {
		// Home manages G, which is put only into Placed below it; P, in Home, sees G there. Placed removed: P gets
		// nothing; then Share (Admin) granted at Home makes P the manager, for the view P holds as for a fresh one.
		const home = await plain(pi, "Home");
		const placed = await plain(home, "Placed");
		const p = await person("P", home);
		const caller = { kind: "person", person: p.person } as const;
		const g = await store.makeGroup({ name: "G", managedBy: { kind: "workspace", workspace: home } }, context);
		await store.setRole({ workspace: placed, party: groupParty(g), role: "editor", source: BY, by: BY }, context);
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
		await store.setRole({ workspace: home, party: caller, role: "admin", source: BY, by: BY }, context);
		const fresh = await index.group(g, caller, { advance() {}, end() {} }, context);
		assert.equal(fresh?.value, "change");
		assert.deepEqual(told, ["none", "change"]);
		held?.detach();
		fresh?.detach();
	});

	it("a people-managed group: owners only; a provider's: nobody here, the owner neither", async () => {
		const owner = await store.machineOwner({}, context);
		const principal = { kind: "person", person: owner.person, name: owner.name } as const;
		const kids = await store.makeGroup({ name: "Kids", managedBy: { kind: "people" } }, context);
		const staff = await store.makeGroup({ name: "Staff", managedBy: { kind: "provider", name: "radius" } }, context);
		await holding(principal, kids, async (ref) =>
			assert.deepEqual([...ref.granted].sort(), ["addMember", "change", "removeMember", "renameGroup"]),
		);
		await holding(principal, staff, async (ref) => assert.equal(ref.addMember, undefined));
	});

	it("adds only a person the picker offers the caller: one sharing no workspace with them is refused", async () => {
		const family = await plain(pi, "Family");
		const club = await plain(pi, "Club");
		const ann = await person("Ann", family);
		const leo = await person("Leo", family);
		const stranger = await person("Stranger", club);
		const kids = await store.makeWorkspaceGroup({ workspace: family, name: "Kids" }, context);
		await store.setRole(
			{ workspace: family, party: { kind: "person", person: ann.person }, role: "admin", source: BY, by: BY },
			context,
		);
		await holding(ann, kids, async (ref, ctx) => {
			await refused(ref.addMember!({ person: stranger.person }, ctx), "invalid", "notOffered");
			await ref.addMember!({ person: leo.person }, ctx);
		});
	});

	/**
	 * Family managing Kids; Ann its manager (an Admin in Family), then an Editor there: a write she asked as manager
	 * reaches its turn after she lost Share (the store's write with her as `caller`, as `Group` sends it). Leo a member
	 * of Kids, Kim in Family and not in Kids.
	 */
	async function managerDemoted() {
		const family = await plain(pi, "Family");
		const ann = await person("Ann", family);
		const leo = await person("Leo", family);
		const kim = await person("Kim", family);
		const kids = await store.makeWorkspaceGroup({ workspace: family, name: "Kids" }, context);
		await store.addToGroup({ group: kids, person: leo.person, source: BY }, context);
		const caller = { kind: "person", person: ann.person } as const;
		await store.setRole({ workspace: family, party: caller, role: "admin", source: BY, by: BY }, context);
		await holding(ann, kids, async (ref) => assert.notEqual(ref.removeMember, undefined, "Ann manages Kids"));
		await store.setRole({ workspace: family, party: caller, role: "editor", source: BY, by: BY }, context);
		return { kids, leo, kim, caller };
	}

	/** The persons in `group`. */
	const membersOf = async (group: GroupId) =>
		(await store.groupMembersNamed.ofGroup.page({ group }, 10, context)).items.map(({ person }) => person);

	it("a member's removal is refused at the write's turn for a manager who lost Share since; the member stays", async () => {
		const { kids, leo, caller } = await managerDemoted();
		await denied(
			store.removeMember({ group: kids, person: leo.person, caller }, context),
			"a member's removal needs the group's manager at the write's turn",
		);
		assert.deepEqual(await membersOf(kids), [leo.person]);
		await refused(store.removeMember({ group: ids.group("missing"), person: leo.person }, context), "invalid");
	});

	it("a member's addition is refused at the write's turn for a manager who lost Share since; nobody is added", async () => {
		const { kids, leo, kim, caller } = await managerDemoted();
		await denied(
			store.addToGroup({ group: kids, person: kim.person, source: { kind: "manual" }, caller }, context),
			"a member's addition needs the group's manager at the write's turn",
		);
		assert.deepEqual(await membersOf(kids), [leo.person]);
	});

	it("`Group`'s addMember and removeMember ask the write's manager check as their holder; a removal keeps a provider's and a thing's rows", async (t) => {
		// A setup agent managing G (Share at its session, which manages G): the worker's principal is the agent, not the
		// server, so only the caller `Group` hands the store decides.
		const session = await store.makeWorkspace(
			{ kind: TestSession.name, workspace: pi, name: "S", input: {}, by: BY },
			context,
		);
		const caller = { kind: "agent", session: sessionOf(session) } as const;
		await store.setRole({ workspace: session, party: caller, role: "admin", source: BY, by: BY }, context);
		const g = await store.makeWorkspaceGroup({ workspace: session, name: "G" }, context);
		const p = await person("P", session);
		const kept = [
			{ kind: "provider", name: "radius" },
			{ kind: "thing", thing: ids.thing("share") },
		] as const;
		for (const source of kept) await store.addToGroup({ group: g, person: p.person, source }, context);
		await w.host.root(
			async (own) => {
				const ref = await own.get(Group, { group: g });
				const checked = t.mock.method(AccessRules.prototype, "mayChange");
				await ref.addMember!({ person: p.person }, own);
				await ref.removeMember!({ person: p.person }, own);
				assert.deepEqual(
					checked.mock.calls.map((call) => call.arguments),
					[
						[g, caller],
						[g, caller],
					],
					"Group hands its holder to the write's manager check",
				);
			},
			context,
			{ principal: { kind: "worker", session: sessionOf(session) } },
		);
		const rows = await store.groupMembers.one.page({ group: g, person: p.person }, 10, context);
		assert.deepEqual(rows.items.map(({ source }) => source.kind).sort(), ["provider", "thing"]);
	});
});

describe("a group renamed and removed by its manager", () => {
	/** Family managing Kids, given Editor there; Ann an Admin in Family (its manager), Leo a member in Family. */
	async function family() {
		const at = await plain(pi, "Family");
		const ann = await person("Ann", at);
		const leo = await person("Leo", at);
		const kids = await store.makeWorkspaceGroup({ workspace: at, name: "Kids" }, context);
		await store.setRole({ workspace: at, party: groupParty(kids), role: "editor", source: BY, by: BY }, context);
		await store.setRole(
			{ workspace: at, party: { kind: "person", person: ann.person }, role: "admin", source: BY, by: BY },
			context,
		);
		await store.addToGroup({ group: kids, person: leo.person, source: BY }, context);
		return { at, ann, leo, kids };
	}

	it("a rename reaches every holder's info and the member's groups live; a member has no rename", async () => {
		const { ann, leo, kids } = await family();
		await holding(leo, kids, async (seen, ctx) => {
			(await seen.info.watch(ctx)).start(async () => {});
			assert.equal(seen.renameGroup, undefined);
			await holding(ann, kids, (managed, own) => managed.renameGroup!({ name: "Children" }, own));
			await until(seen.info, (info) => info.name === "Children", within("Leo reads the new name", ctx));
		});
		const groups = await store.personGroups.ofPerson.page({ person: leo.person }, 10, context);
		assert.deepEqual(
			groups.items.map(({ name }) => name),
			["Children"],
		);
	});

	it("a removal takes its memberships, role rows and invite links; its members stay persons; holders are denied", async () => {
		const { at, ann, leo, kids } = await family();
		const { link } = await store.createInvite({ workspace: at, role: "viewer", group: kids, by: BY }, context);
		await holding(leo, kids, async (seen, ctx) => {
			// On the managing workspace: the removal ends every hold of the group, Ann's too.
			await w.host.root(
				async (own) => (await own.get(Workspace, { workspace: at })).removeGroup!({ group: kids }, own),
				context,
				{ principal: ann },
			);
			await until(
				seen.state,
				(state) => state.kind === "failed" && state.cause.kind === "denied",
				within("Leo denied", ctx),
			);
		});
		assert.equal((await store.groups.one.page({ group: kids }, 1, context)).items.length, 0, "the group is gone");
		assert.deepEqual((await store.groupMembers.ofPerson.page({ person: leo.person }, 10, context)).items, []);
		assert.deepEqual(
			(await store.roles.ofParty.page({ partyKey: partyKey(groupParty(kids)) }, 10, context)).items,
			[],
		);
		assert.deepEqual(await store.redeemInvite({ link, name: "Kim" }, context), {
			kind: "refused",
			reason: "invalid",
		});
		assert.equal((await store.persons.one.page({ person: leo.person }, 1, context)).items[0]?.name, "Leo");
	});

	it("are refused at the write's turn for a caller no longer its manager, and for a provider's group", async () => {
		const { at, ann, kids } = await family();
		const club = await plain(pi, "Club");
		const caller = { kind: "person", person: ann.person } as const;
		// Ann manages Kids, but has no Share at Club: no removal asked there.
		await denied(
			store.removeGroup({ workspace: club, group: kids, caller }, context),
			"a removal needs Share where it is asked",
		);
		await store.setRole({ workspace: club, party: caller, role: "admin", source: BY, by: BY }, context);
		await store.setRole({ workspace: at, party: caller, role: "editor", source: BY, by: BY }, context);
		await denied(
			store.renameGroup({ group: kids, name: "Children", caller }, context),
			"a rename needs the group's manager",
		);
		await denied(
			store.removeGroup({ workspace: at, group: kids, caller }, context),
			"a removal needs the group's manager",
		);
		// Share at Club is no Share where Kids is managed.
		await denied(
			store.removeGroup({ workspace: club, group: kids, caller }, context),
			"Share elsewhere manages nothing",
		);
		assert.equal((await store.groups.one.page({ group: kids }, 1, context)).items[0]?.name, "Kids");
		const owner = await store.machineOwner({}, context);
		const staff = await store.makeGroup({ name: "Staff", managedBy: { kind: "provider", name: "radius" } }, context);
		const asOwner = { kind: "person", person: owner.person } as const;
		await denied(
			store.removeGroup({ workspace: pi, group: staff, caller: asOwner }, context),
			"a provider's group is no owner's",
		);
		await refused(store.renameGroup({ group: ids.group("missing"), name: "X" }, context), "invalid");
	});

	it("a held group's info keeps its last row until the removal's denial: never a name or manager no row had (Astra)", async () => {
		const { at, ann, kids } = await family();
		await holding(ann, kids, async (ref, ctx) => {
			const seen: string[] = [];
			(await ref.info.watch(ctx)).start(async () => {
				seen.push(`${ref.info.value.name}:${ref.info.value.managedBy.kind}`);
			});
			assert.equal(ref.info.value.name, "Kids");
			await store.removeGroup({ workspace: at, group: kids }, context);
			await until(
				ref.state,
				(state) => state.kind === "failed" && state.cause.kind === "denied",
				within("Ann denied", ctx),
			);
			assert.ok(
				seen.every((each) => each === "Kids:workspace"),
				`the info a removal showed its holder: ${JSON.stringify(seen)}`,
			);
		});
	});

	// Held for Mario: the removal ends the Workspace hold that gave Share through the group itself, so the call that
	// committed answers with a denial (Chord letting a committed call answer through a denial, ERNDL-1721, or the
	// removal moving to another object). Astra, review round 1, item 1.
	it(
		"a removal answers its caller when Share came only from the group it removes (Astra)",
		{ skip: "held for Mario: ERNDL-1721 or another object for removeGroup" },
		async () => {
			const at = await plain(pi, "Place");
			const kids = await store.makeWorkspaceGroup({ workspace: at, name: "Kids" }, context);
			const ann = await person("Ann");
			await store.setRole({ workspace: at, party: groupParty(kids), role: "admin", source: BY, by: BY }, context);
			await store.addToGroup({ group: kids, person: ann.person, source: BY }, context);
			const [answer] = await Promise.allSettled([
				w.host.root(
					async (ctx) => (await ctx.get(Workspace, { workspace: at })).removeGroup!({ group: kids }, ctx),
					context,
					{ principal: ann },
				),
			]);
			assert.equal((await store.groups.one.page({ group: kids }, 1, context)).items.length, 0, "the group is gone");
			assert.equal(answer.status, "fulfilled", String(answer.status === "rejected" && answer.reason));
		},
	);

	it("a people-managed group is removed by an owner through any workspace", async () => {
		const owner = await store.machineOwner({}, context);
		const kids = await store.makeGroup({ name: "Kids", managedBy: { kind: "people" } }, context);
		const club = await plain(pi, "Club");
		const caller = { kind: "person", person: owner.person } as const;
		await store.removeGroup({ workspace: club, group: kids, caller }, context);
		assert.equal((await store.groups.one.page({ group: kids }, 1, context)).items.length, 0);
	});
});

describe("a group's members", () => {
	it("follow a member's rename (the join reads the person's row)", async () => {
		// Opus, ERNDL-1273 round 1: the plan's claim that a rename reaches Group.members.
		const owner = await store.machineOwner({}, context);
		const kids = await store.makeGroup({ name: "Kids", managedBy: { kind: "people" } }, context);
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
		const kids = await store.makeGroup({ name: "Kids", managedBy: { kind: "people" } }, context);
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
		const kids = await store.makeWorkspaceGroup({ workspace: family, name: "Kids" }, context);
		await store.setRole({ workspace: family, party: groupParty(kids), role: "editor", source: BY, by: BY }, context);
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
		// Pi > Org > 4 teams > 10 projects each. G has a row at Org; Pia, an Editor in Pi, has a None row at Org, so she is
		// out there by her own None row, present nowhere G is: her view looks at Org's 45 workspaces and answers `none`.
		const org = await plain(pi, "Org");
		const projects: WorkspaceId[] = [];
		for (let t = 0; t < 4; t++) {
			const team = await plain(org, `team ${t}`);
			for (let p = 0; p < 10; p++) projects.push(await plain(team, `project ${t}.${p}`));
		}
		const pia = await person("Pia", pi);
		const bob = await person("Bob");
		const g = await store.makeGroup({ name: "G", managedBy: { kind: "people" } }, context);
		await store.setRole({ workspace: org, party: groupParty(g), role: "editor", source: BY, by: BY }, context);
		const piaParty = { kind: "person", person: pia.person } as const;
		await store.setRole({ workspace: org, party: piaParty, role: "none", source: BY, by: BY }, context);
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
		await store.setRole(
			{
				workspace: projects[17]!,
				party: { kind: "person", person: bob.person },
				role: "editor",
				source: BY,
				by: BY,
			},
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
			const theirs = await store.makeGroup({ name: `of ${team}`, managedBy: { kind: "people" } }, context);
			await store.addToGroup({ group: theirs, person: pia.person, source: BY }, context);
			await store.setRole(
				{ workspace: ids.workspace(team), party: groupParty(theirs), role: "editor", source: BY, by: BY },
				context,
			);
		}
		const g = await store.makeGroup({ name: "G", managedBy: { kind: "people" } }, context);
		await store.setRole({ workspace: teams[2]!, party: groupParty(g), role: "editor", source: BY, by: BY }, context);
		const other = await store.makeGroup({ name: "Other", managedBy: { kind: "people" } }, context);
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
		const g = await store.makeGroup({ name: "G", managedBy: { kind: "people" } }, context);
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

	it("follows a group's role reaching one workspace or stopped there by Private, looking only there (Opus)", async () => {
		// Org > 6 projects; G has a row at Org; Pia only in project 3, which is Private at first (G's row stops there).
		const org = await plain(pi, "Org");
		const projects: WorkspaceId[] = [];
		for (let p = 0; p < 6; p++) projects.push(await plain(org, `project ${p}`));
		const at = projects[3]!;
		const pia = await person("Pia", ids.workspace(at));
		const g = await store.makeGroup({ name: "G", managedBy: { kind: "people" } }, context);
		await store.setRole({ workspace: org, party: groupParty(g), role: "editor", source: BY, by: BY }, context);
		await store.setPrivate({ workspace: ids.workspace(at), private: true }, context);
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
		await store.setPrivate({ workspace: ids.workspace(at), private: false }, context);
		await now("see", "G's role reaches it");
		await store.setPrivate({ workspace: ids.workspace(at), private: true }, context);
		await now("none", "Private again");
		kept.resolve();
		await holds;
	});
});
