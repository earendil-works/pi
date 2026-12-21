// `Locate` (`locate.ts`, served by the World: `located.ts`'s `locatedOf`; target §14): its answer is tagged by
// `placement`, a thing's carrying its management row, `people` a party row, `workspace` the workspace's own path row
// (a row of another form refused); the path is every workspace from Pi down, each named and marked present or not
// (inert ancestors above a presence gap and between gaps), `under` only checked (a present row of the path); a hidden
// thing shows to a Hide holder, a bare row to a Move holder; a person or group as Share shows them, a person
// present only through a group present here through it (for a reader who sees people there; denied to a guest,
// through a hidden group, for a person switched off; live as they leave the group or the group leaves); one identical
// `denied` for not present, not let in, hidden, gone, `under` off the path or inert; it follows live (a rename of the
// target or of an inert ancestor, a presence change above, a revoke) and reads by key, O(depth); a fixed thing's row is
// marked `fixed`; a group with no people row is located at its home as itself (`group`), for its manager, its members
// and the owners only, live as roles there, its name, its manager and its members change.

import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it, type TestContext } from "node:test";
import {
	type Caller,
	type Ctx,
	checkValue,
	BACKGROUND_CONTEXT as context,
	Group,
	type GroupId,
	Locate,
	LocateAnswer,
	NOT_ASKED,
	type Party,
	type PersonId,
	PI_WORKSPACE,
	type PiRoamPrincipal,
	type Reference,
	type Role,
	type SessionId,
	type Source,
	sessionOf,
	type ThingId,
	type Tx,
	until,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { ids, within } from "@earendil-works/pi-roam/v1/testing";
import { ThingsStore, WorkspaceKinds } from "../../src/things/contract.server.ts";
import { partyKey, sourceKey } from "../../src/things/contract.ts";
import { type KeyedSource, shareList } from "../../src/things/list-rows.ts";
import { locatedOf } from "../../src/things/located.ts";
import { thingsPlugin } from "../../src/things/plugin.ts";
import { NO_PARENT } from "../../src/things/tables.ts";
import type { World as Engine } from "../../src/things/world.ts";
import { Board, FIXED_FACET, Fixture, TestArea, TestRoom } from "./kinds.ts";
import { type World, world, worldWithEngine } from "./world.ts";
import { probe } from "./world-probe.ts";

const BY: Source = { kind: "plugin", plugin: ids.plugin("test.maker") };

const managed = {
	thing: ids.thing("t"),
	kind: ids.kind("pi.markdown-documents.document"),
	implements: "",
	name: "T",
	view: null,
	from: null,
	level: 0,
	hidden: false,
	available: true,
	letIn: true,
	fixed: false,
	kept: null,
	blocked: null,
	shares: false,
	ticks: ["read"],
	places: true,
};
const step = {
	workspace: ids.workspace("w"),
	kind: TestArea.name,
	name: "W",
	present: true,
	opensWith: { kind: "app", app: ids.view("test.app") },
};
const party = {
	partyKey: partyKey({ kind: "person", person: ids.person("leo") }),
	party: { kind: "person", person: ids.person("leo") },
	name: "Leo",
	unnamed: false,
	role: "editor",
	extras: [],
	from: null,
	by: { kind: "removed" },
	set: "editor",
	rowHere: true,
	opens: true,
	extrasHere: [],
	owner: false,
	elevation: null,
};

const group = { group: ids.group("kids"), name: "Kids", managedBy: { kind: "people" } };

describe("Locate's answer", () => {
	it("is tagged by placement, each with its row", () => {
		for (const answer of [
			{ kind: "denied" },
			{ kind: "ready", placement: "here", path: [step], row: managed },
			{ kind: "ready", placement: "people", path: [step], row: party, through: null },
			{ kind: "ready", placement: "people", path: [step], row: party, through: "kids" },
			{ kind: "ready", placement: "group", path: [step], row: group },
			{ kind: "ready", placement: "workspace", path: [step], row: step },
		])
			assert.equal(checkValue(LocateAnswer, answer), undefined, JSON.stringify(answer));
		assert.notEqual(
			checkValue(LocateAnswer, { kind: "ready", placement: "people", path: [], row: managed, through: null }),
			undefined,
		);
		assert.notEqual(checkValue(LocateAnswer, { kind: "ready", placement: "here", path: [], row: party }), undefined);
		assert.notEqual(checkValue(LocateAnswer, { kind: "ready", placement: "group", path: [], row: party }), undefined);
	});
});

describe("Locate, served by the World", () => {
	let w: World;
	let store: Reference<typeof ThingsStore>;
	let pi: WorkspaceId;

	beforeEach(async () => {
		w = await world(context);
		store = await w.host.get(ThingsStore, {}, context);
		pi = (await store.workspaces.children.page({ parent: NO_PARENT }, 1, context)).items[0]!.workspace;
	});

	afterEach(() => w.close(context));

	const plain = (parent: WorkspaceId, name: string) =>
		store.makeWorkspace({ kind: TestArea.name, workspace: parent, name, input: {}, by: BY }, context);
	const board = (workspace: WorkspaceId, name: string) =>
		store.make({ kind: Board.name, workspace, name, input: {}, by: BY }, context);

	/** A person put into each of `workspaces`: their principal and party. */
	async function person(name: string, ...workspaces: WorkspaceId[]) {
		const id = await store.createPerson({ name, madeBy: BY }, context);
		const party: Party = { kind: "person", person: id };
		for (const workspace of workspaces)
			await store.setRole({ workspace, party, role: "editor", source: BY, by: BY }, context);
		return { id, party, principal: { kind: "person", person: id, name } as PiRoamPrincipal };
	}

	/** Sets `party`'s row at `workspace` to `role`. */
	const give = (workspace: WorkspaceId, party: Party, role: Role) =>
		store.setRole({ workspace, party, role, source: BY, by: BY }, context);

	/** Where `target` sits as `principal` sees it now (`denied` when the hold is). */
	function located(principal: PiRoamPrincipal, target: Target): Promise<LocateAnswer | typeof REFUSED> {
		return locating(principal, target, async (ref) => ref.located.value);
	}

	/** What a target names besides its workspace (each `""` when not given). */
	type Target = { workspace: WorkspaceId; thing?: ThingId; person?: PersonId; group?: GroupId; under?: WorkspaceId };

	/** Runs `fn` as `principal` holding `Locate` of `target`; a denied hold answers `denied`. */
	function locating<T>(
		principal: PiRoamPrincipal,
		{
			workspace,
			thing = NOT_ASKED.thing,
			person = NOT_ASKED.person,
			group = NOT_ASKED.group,
			under = NOT_ASKED.under,
		}: Target,
		fn: (ref: Reference<typeof Locate>, ctx: Ctx<PiRoamPrincipal>) => Promise<T>,
	): Promise<T | typeof REFUSED> {
		return w.host
			.root(
				async (ctx) => {
					const ref = await ctx.get(
						Locate,
						{ workspace, thing, person, group, under: ids.workspace(under) },
						{ readyTimeout: 500 },
					);
					return fn(ref, ctx);
				},
				context,
				{ principal },
			)
			.catch((error: { code?: string }) => {
				// Its admission is its answer: a denied target's hold is refused.
				if (error.code !== "forbidden") throw error;
				return REFUSED;
			});
	}

	/** What a refused hold answers here (no answer travels: the hold is denied). */
	const REFUSED = { kind: "denied", refused: true } as const;

	/** `answer`'s row as plain fields (each placement's row is of its own form). */
	const rowOf = (answer: LocateAnswer | typeof REFUSED): Readonly<Record<string, unknown>> | undefined =>
		answer.kind === "ready" ? answer.row : undefined;

	/** `answer`'s path as `workspace:name` for a present row, `(workspace:name)` for an inert one. */
	const pathOf = (answer: LocateAnswer | typeof REFUSED) =>
		answer.kind === "ready"
			? answer.path.map(({ workspace, name, present }) =>
					present ? `${workspace}:${name}` : `(${workspace}:${name})`,
				)
			: [];

	it("places a thing here or above, its row the management row, on the path from Pi with inert ancestors named", async () => {
		const org = await plain(pi, "Org");
		const team = await plain(org, "Team");
		const deploy = await plain(team, "Deploy");
		const ann = await person("Ann", team);
		const above = await board(org, "From Org");
		const here = await board(deploy, "Here");
		const fromOrg = await located(ann.principal, { workspace: deploy, thing: above });
		assert.equal(fromOrg.kind === "ready" && fromOrg.placement, "above");
		// Ann is present from Team down: Pi and Org are inert rows of her path, named.
		assert.deepEqual(pathOf(fromOrg), [`(${pi}:Root)`, `(${org}:Org)`, `${team}:Team`, `${deploy}:Deploy`]);
		const linked = await located(ann.principal, { workspace: deploy, thing: here });
		assert.deepEqual(linked.kind === "ready" && [linked.placement, linked.row], [
			"here",
			{ ...(linked.kind === "ready" ? linked.row : {}), thing: here, letIn: true, hidden: false },
		]);
		// `under` only checks: a present row of the path; the rows still start at Pi.
		assert.deepEqual(pathOf(await located(ann.principal, { workspace: deploy, thing: here, under: team })), [
			`(${pi}:Root)`,
			`(${org}:Org)`,
			`${team}:Team`,
			`${deploy}:Deploy`,
		]);
		assert.deepEqual(await located(ann.principal, { workspace: deploy, under: org }), REFUSED);
		const self = await located(ann.principal, { workspace: deploy });
		assert.deepEqual(self.kind === "ready" && [self.placement, rowOf(self)?.workspace], ["workspace", deploy]);
	});

	it("marks a workspace inside a presence gap inert, present ones above and below it present", async () => {
		const team = await plain(pi, "Team");
		const deploy = await plain(team, "Deploy");
		const fix = await plain(deploy, "Fix");
		const ann = await person("Ann", team, fix);
		// Her own None row at Deploy: out there; her own row at Fix, nearer, puts her back in below.
		await give(deploy, ann.party, "none");
		assert.deepEqual(pathOf(await located(ann.principal, { workspace: fix })), [
			`(${pi}:Root)`,
			`${team}:Team`,
			`(${deploy}:Deploy)`,
			`${fix}:Fix`,
		]);
	});

	it("shows a hidden thing to a Hide holder, a bare row to a Move holder, and one denied for every other case", async () => {
		const team = await plain(pi, "Team");
		// Ann and Kim Editors (Hide, Move), Bob a Viewer (neither).
		const ann = await person("Ann", team);
		const bob = await person("Bob", team);
		const kim = await person("Kim", team);
		await give(team, bob.party, "viewer");
		const hidden = await board(pi, "hidden");
		const closed = await board(team, "closed");
		await store.setSwitch({ workspace: team, item: { kind: "thing", thing: hidden }, shown: false }, context);
		// Kim and Bob are not let in on `closed`: a None row on it each.
		for (const who of [kim, bob])
			await store.setRole(
				{ workspace: team, thing: closed, party: who.party, role: "none", source: BY, by: BY },
				context,
			);
		const atHidden = await located(ann.principal, { workspace: team, thing: hidden });
		assert.equal(atHidden.kind === "ready" && atHidden.placement, "hidden");
		const bare = await located(kim.principal, { workspace: team, thing: closed });
		assert.deepEqual(bare.kind === "ready" && [bare.placement, rowOf(bare)?.letIn], ["here", false]);
		const stranger = await person("Stranger");
		const gone = await board(team, "gone");
		await store.remove({ workspace: team, thing: gone }, context);
		const denied = [
			await located(bob.principal, { workspace: team, thing: hidden }),
			await located(bob.principal, { workspace: team, thing: closed }),
			await located(stranger.principal, { workspace: team }),
			await located(ann.principal, { workspace: team, thing: gone }),
			await located(ann.principal, { workspace: team, thing: ids.thing("no-such-thing") }),
			await located(ann.principal, { workspace: team, under: ids.workspace("elsewhere") }),
		];
		assert.deepEqual(denied, Array(denied.length).fill(REFUSED));
	});

	it("places a person or a group as Share's list shows them, for anyone with a role there", async () => {
		const team = await plain(pi, "Team");
		const deploy = await plain(team, "Deploy");
		const ann = await person("Ann", team);
		const leo = await person("Leo", deploy);
		const elsewhere = await person("Elsewhere", await plain(pi, "Other"));
		const kids = await store.makeGroup({ name: "Kids", managedBy: { kind: "people" } }, context);
		await store.setRole(
			{ workspace: team, party: { kind: "group", group: kids }, role: "editor", source: BY, by: BY },
			context,
		);
		const leoThere = await located(ann.principal, { workspace: deploy, person: leo.id });
		assert.deepEqual(leoThere.kind === "ready" && [leoThere.placement, rowOf(leoThere)?.name], ["people", "Leo"]);
		const group = await located(ann.principal, { workspace: deploy, group: kids });
		assert.deepEqual(rowOf(group)?.from, team);
		assert.deepEqual(await located(ann.principal, { workspace: deploy, person: elsewhere.id }), REFUSED);
		// Kim, with no role there, is refused; a Viewer through a group, she sees the people list.
		const kim = await person("Kim");
		assert.deepEqual(await located(kim.principal, { workspace: deploy, person: leo.id }), REFUSED);
		const crew = await store.makeGroup(
			{ name: "Crew", managedBy: { kind: "workspace", workspace: deploy } },
			context,
		);
		await store.addToGroup({ group: crew, person: kim.id, source: BY }, context);
		await store.setRole(
			{ workspace: deploy, party: { kind: "group", group: crew }, role: "viewer", source: BY, by: BY },
			context,
		);
		const seen = await located(kim.principal, { workspace: deploy, person: leo.id });
		assert.deepEqual(seen.kind === "ready" && [seen.placement, rowOf(seen)?.name], ["people", "Leo"]);
	});

	it("places an owner by their Pi row though they made the place: from Pi, set by the system; taken off, their maker's", async () => {
		// Astra, ERNDL-1787 round 1: the owner's nearer maker Admin row was shown as where their role came from.
		const ann = await person("Ann");
		const team = await store.makeWorkspace(
			{ kind: TestArea.name, workspace: pi, name: "Team", input: {}, by: { kind: "person", person: ann.id } },
			context,
		);
		const leo = await person("Leo", team);
		await store.setOwner({ person: ann.id, owner: true }, context);
		const owned = rowOf(await located(leo.principal, { workspace: team, person: ann.id }));
		assert.deepEqual([owned?.owner, owned?.from, owned?.by], [true, pi, { kind: "system", as: "owner" }]);
		await store.setOwner({ person: ann.id, owner: false }, context);
		const made = rowOf(await located(leo.principal, { workspace: team, person: ann.id }));
		assert.deepEqual([made?.owner, made?.from, made?.by], [false, null, { kind: "system", as: "maker" }]);
	});

	it("places an owner from Pi, marked, for every reader of the people list there, an invited Viewer included", async () => {
		const team = await plain(pi, "Team");
		const deploy = await plain(team, "Deploy");
		const ann = await person("Ann", deploy);
		const owner = (await store.machineOwner({}, context)).person;
		await store.renamePerson({ person: owner, name: "Olga" }, context);
		const there = await located(ann.principal, { workspace: deploy, person: owner });
		assert.deepEqual(there.kind === "ready" && there.placement === "people" && [rowOf(there), there.through], [
			{
				partyKey: partyKey({ kind: "person", person: owner }),
				party: { kind: "person", person: owner },
				name: "Olga",
				unnamed: false,
				role: "admin",
				extras: [],
				from: pi,
				by: { kind: "system", as: "owner" },
				set: "admin",
				rowHere: false,
				opens: true,
				extrasHere: [],
				owner: true,
				elevation: null,
			},
			null,
		]);
		const { link } = await store.createInvite(
			{ workspace: deploy, role: "viewer", by: { kind: "person", person: owner } },
			context,
		);
		const redeemed = await store.redeemInvite({ link, name: "Kim" }, context);
		assert.ok(redeemed.kind === "made");
		const kim: PiRoamPrincipal = { kind: "person", person: redeemed.person, name: "Kim" };
		assert.equal(rowOf(await located(kim, { workspace: deploy, person: owner }))?.owner, true);
		// Anyone with a role there sees the people list: Ann's row too.
		assert.equal(rowOf(await located(kim, { workspace: deploy, person: ann.id }))?.name, "Ann");
	});

	// Opus and Astra, ERNDL-1524 round 1: a held Locate follows the owner flag (a person's change patches the Locates
	// showing them by key, as a rename does).
	it("follows an owner's Pi row live: there, gone, back, the person gone; others denied", async (t: TestContext) => {
		const { world: probed, tables, put, write } = await probe(t);
		const by = { kind: "plugin", plugin: ids.plugin("test.maker") } as const;
		const row = (id: string, owner: number) => ({
			person: ids.person(id),
			name: id,
			owner,
			madeBy: by,
			madeByKey: sourceKey({ kind: "plugin", plugin: ids.plugin("test.maker") }),
		});
		const asker = (person: PersonId): Caller => ({ kind: "person", person });
		await write((tx) => {
			put.line(tx, ids.workspace("pi"));
			put.line(tx, ids.workspace("w"), ids.workspace("pi"));
			tx.put(tables.persons, row("reader", 0));
			put.role(tx, ids.workspace("w"), { kind: "person", person: ids.person("reader") }, "editor");
			tx.put(tables.persons, row("olga", 1));
			// The owner's Admin row at Pi, as the store writes it with the flag.
			put.role(tx, ids.workspace("pi"), { kind: "person", person: ids.person("olga") }, "admin");
			tx.put(tables.persons, row("stranger", 0));
		});
		const readers = [
			["reader", NOT_ASKED.under],
			["reader", ids.workspace("pi")],
			["stranger", NOT_ASKED.under],
		] as const;
		const answers = await Promise.all(
			readers.map(async ([who, under]) => {
				const source: KeyedSource = {
					kind: "locate",
					workspace: ids.workspace("w"),
					thing: NOT_ASKED.thing,
					person: ids.person("olga"),
					group: NOT_ASKED.group,
					under,
					asker: asker(ids.person(who)),
				};
				let now: LocateAnswer | undefined;
				const held = await probed.attachValue(source, {
					advance: (update) => {
						if (update.kind === "value") now = update.value as LocateAnswer;
					},
					end: () => {},
				});
				now = held!.value as LocateAnswer;
				t.after(() => held!.detach());
				return () => now!.kind;
			}),
		);
		const kinds = () => answers.map((kind) => kind());
		const seen = [kinds()];
		for (const change of [
			(tx: Tx) =>
				tx.delete(tables.roles, {
					at: ids.workspace("pi"),
					partyKey: partyKey({ kind: "person", person: ids.person("olga") }),
				}),
			(tx: Tx) => put.role(tx, ids.workspace("pi"), { kind: "person", person: ids.person("olga") }, "admin"),
			(tx: Tx) => tx.delete(tables.persons, { person: ids.person("olga") }),
		]) {
			await write(change);
			seen.push(kinds());
		}
		assert.deepEqual(
			seen,
			[
				["ready", "denied", "denied"],
				["denied", "denied", "denied"],
				["ready", "denied", "denied"],
				["denied", "denied", "denied"],
			],
			"the owner's Locate follows their Pi row",
		);
	});

	it("follows live: a rename changes the row, a revoke turns it denied", async () => {
		const team = await plain(pi, "Team");
		const ann = await person("Ann", team);
		const note = await board(team, "before");
		await locating(ann.principal, { workspace: team, thing: note }, async (ref, ctx) => {
			await store.rename({ thing: note, name: "after" }, context);
			const answer = ref.located.value;
			assert.equal(rowOf(answer)?.name, "after");
			await store.unsetRole({ workspace: team, party: ann.party }, context);
			await until(ref.state, (state) => state.kind === "failed", within("denied", ctx));
		});
	});

	it("follows an inert ancestor live: its rename and a presence change there reach the path", async () => {
		const org = await plain(pi, "Org");
		const team = await plain(org, "Team");
		const ann = await person("Ann", team);
		await locating(ann.principal, { workspace: team }, async (ref, ctx) => {
			assert.deepEqual(pathOf(ref.located.value), [`(${pi}:Root)`, `(${org}:Org)`, `${team}:Team`]);
			await store.renameWorkspace({ workspace: org, name: "Acme" }, context);
			await until(ref.located, (answer) => pathOf(answer)[1] === `(${org}:Acme)`, within("the rename", ctx));
			await store.setRole({ workspace: org, party: ann.party, role: "editor", source: BY, by: BY }, context);
			await until(ref.located, (answer) => pathOf(answer)[1] === `${org}:Acme`, within("present at Org", ctx));
		});
	});

	/** Org > Team; Kids put into Org; Ann a member of Team (she sees people there); Leo in Kids only. */
	async function throughKids() {
		const org = await plain(pi, "Org");
		const team = await plain(org, "Team");
		const ann = await person("Ann", team);
		const kids = await store.makeGroup({ name: "Kids", managedBy: { kind: "people" } }, context);
		await store.setRole(
			{ workspace: org, party: { kind: "group", group: kids }, role: "editor", source: BY, by: BY },
			context,
		);
		const leo = await person("Leo");
		await store.addToGroup({ group: kids, person: leo.id, source: { kind: "manual" } }, context);
		return { org, team, ann, kids, leo };
	}

	// ERNDL-1273 (M1): a group's page opens its members' pages.
	it("locates a person present only through a group, through it, from where the group was put in", async () => {
		const { org, team, ann, kids, leo } = await throughKids();
		const answer = await located(ann.principal, { workspace: team, person: leo.id });
		assert.deepEqual(answer.kind === "ready" && answer.placement === "people" && [answer.through, answer.row], [
			kids,
			{
				partyKey: partyKey(leo.party),
				party: leo.party,
				name: "Leo",
				unnamed: false,
				role: "editor",
				extras: [],
				from: org,
				by: { kind: "plugin", plugin: "test.maker" },
				set: "editor",
				rowHere: false,
				opens: true,
				extrasHere: [],
				owner: false,
				elevation: null,
			},
		]);
		// Opus's round-1 probe: the machine's owner too.
		const owner = await store.machineOwner({}, context);
		const asOwner = await located(
			{ kind: "person", person: owner.person, name: owner.name },
			{ workspace: team, person: leo.id },
		);
		assert.equal(asOwner.kind === "ready" && asOwner.placement === "people" && asOwner.through, kids);
		// A party present by its own row: `through` null.
		const own = await located(ann.principal, { workspace: team, person: ann.id });
		assert.equal(own.kind === "ready" && own.placement === "people" && own.through, null);
	});

	it("denies a person through a group whose row there is None, or who has their own None row there", async () => {
		const { team, ann, kids, leo } = await throughKids();
		// Leo's own None row in Team: he is out there by every route.
		await give(team, leo.party, "none");
		assert.equal((await located(ann.principal, { workspace: team, person: leo.id })).kind, "denied");
		await store.unsetRole({ workspace: team, party: leo.party }, context);
		assert.equal((await located(ann.principal, { workspace: team, person: leo.id })).kind, "ready");
		// Kids' None row in Team ends that group there: its members aren't present through it.
		await give(team, { kind: "group", group: kids }, "none");
		assert.equal((await located(ann.principal, { workspace: team, person: leo.id })).kind, "denied");
		// The owner too: through a group ended here nobody is present here.
		const owner = (await store.machineOwner({}, context)).person;
		const asOwner: PiRoamPrincipal = { kind: "person", person: owner, name: "Owner" };
		assert.equal((await located(asOwner, { workspace: team, person: leo.id })).kind, "denied");
	});

	it("follows live: leaving the group or the group taken out turns it denied, asking no list again", async () => {
		const { org, team, ann, kids, leo } = await throughKids();
		await locating(ann.principal, { workspace: team, person: leo.id }, async (ref, ctx) => {
			assert.equal(ref.located.value.kind, "ready");
			const lists = w.count(thingsPlugin.id("world-lists"));
			await store.removeFromGroup({ group: kids, person: leo.id, source: { kind: "manual" } }, context);
			await until(ref.state, (state) => state.kind === "failed", within("denied once he left Kids", ctx));
			// Patched by Leo's key; no list (none of Leo's own, no picker) asked again.
			assert.equal(w.count(thingsPlugin.id("world-lists")) - lists, 0);
		});
		await store.addToGroup({ group: kids, person: leo.id, source: { kind: "manual" } }, context);
		await locating(ann.principal, { workspace: team, person: leo.id }, async (ref, ctx) => {
			assert.equal(ref.located.value.kind, "ready");
			await store.unsetRole({ workspace: org, party: { kind: "group", group: kids } }, context);
			await until(ref.state, (state) => state.kind === "failed", within("denied once Kids left Org", ctx));
		});
	});

	it("locates a member through the group put in nearest, then by key", async () => {
		// Opus and Astra, ERNDL-1273 round 3: the test's set-up must not depend on which random key is lower.
		const { org, team, ann, kids, leo } = await throughKids();
		const crew = await store.makeGroup({ name: "Crew", managedBy: { kind: "people" } }, context);
		await store.addToGroup({ group: crew, person: leo.id, source: { kind: "manual" } }, context);
		const group = (id: string): Party => ({ kind: "group", group: ids.group(id) });
		// Both in Org (Kids is there already); the higher key also in Team, nearer.
		await store.setRole({ workspace: org, party: group(crew), role: "editor", source: BY, by: BY }, context);
		const [lower, higher] = [crew, kids].sort() as [GroupId, GroupId];
		await store.setRole({ workspace: team, party: group(higher), role: "editor", source: BY, by: BY }, context);
		const nearer = await located(ann.principal, { workspace: team, person: leo.id });
		assert.deepEqual(nearer.kind === "ready" && nearer.placement === "people" && [nearer.through, nearer.row.from], [
			higher,
			null,
		]);
		// Its Team put-in taken out, both are in Org only: the lower key.
		await store.unsetRole({ workspace: team, party: group(higher) }, context);
		const tied = await located(ann.principal, { workspace: team, person: leo.id });
		assert.deepEqual(tied.kind === "ready" && tied.placement === "people" && [tied.through, tied.row.from], [
			lower,
			org,
		]);
	});

	// Astra, ERNDL-1273 round 3 (must): the server sees a group's members in Group, so Locate finds them for it too.
	it("locates a group-only member for the server as Group shows it the members", async () => {
		const { team, kids, leo } = await throughKids();
		const server: PiRoamPrincipal = { kind: "server" };
		const members = await w.host.root(
			async (ctx) => {
				const ref = await ctx.get(Group, { group: kids }, { readyTimeout: 500 });
				(await ref.members.watch(ctx)).start(async () => {});
				return (await until(ref.members, (list) => list.rows.length === 1, within("Kids' members", ctx))).rows;
			},
			context,
			{ principal: server },
		);
		assert.deepEqual(
			members.map(({ person }) => person),
			[leo.id],
		);
		const answer = await located(server, { workspace: team, person: leo.id });
		assert.equal(answer.kind === "ready" && answer.placement === "people" && answer.through, kids);
	});

	/**
	 * Org > Family > Room; Kids managed by Family with no role anywhere; Ann Family's Admin (its manager), Bob an
	 * Editor there, Leo a member of Kids with no role anywhere.
	 */
	async function roleless() {
		const org = await plain(pi, "Org");
		const family = await plain(org, "Family");
		const room = await plain(family, "Room");
		const ann = await person("Ann");
		await give(family, ann.party, "admin");
		const bob = await person("Bob", family);
		const kids = await store.makeWorkspaceGroup({ workspace: family, name: "Kids" }, context);
		const leo = await person("Leo");
		await store.addToGroup({ group: kids, person: leo.id, source: { kind: "manual" } }, context);
		const owner = (await store.machineOwner({}, context)).person;
		const asOwner: PiRoamPrincipal = { kind: "person", person: owner, name: "Owner" };
		return { org, family, room, ann, bob, kids, leo, asOwner };
	}

	// ERNDL-1723: every group has a home where its page opens, with a role anywhere or not.
	it("locates a group with no people row at its home as itself, for its manager, its members and the owners", async () => {
		const { org, family, ann, kids, leo, asOwner } = await roleless();
		const answer = await located(ann.principal, { workspace: family, group: kids });
		assert.deepEqual(
			answer.kind === "ready" && answer.placement === "group" && answer.row,
			{ group: kids, name: "Kids", managedBy: { kind: "workspace", workspace: family } },
			"a roleless group is located at its home for its manager",
		);
		assert.deepEqual(pathOf(answer), [`(${pi}:Root)`, `(${org}:Org)`, `${family}:Family`]);
		const forOwner = await located(asOwner, { workspace: family, group: kids });
		assert.equal(forOwner.kind === "ready" && forOwner.placement, "group");
		// Leo, present nowhere: its home's path, inert all the way.
		const forLeo = await located(leo.principal, { workspace: family, group: kids });
		assert.equal(forLeo.kind === "ready" && forLeo.placement, "group");
		assert.deepEqual(pathOf(forLeo), [`(${pi}:Root)`, `(${org}:Org)`, `(${family}:Family)`]);
		assert.equal((await located({ kind: "server" }, { workspace: family, group: kids })).kind, "ready");
		// `under` checks as everywhere: a present row of the path.
		assert.equal((await located(ann.principal, { workspace: family, group: kids, under: family })).kind, "ready");
		assert.deepEqual(await located(leo.principal, { workspace: family, group: kids, under: family }), REFUSED);
	});

	it("denies a roleless group away from its home, and at its home to anyone it doesn't admit as manager, member or owner", async () => {
		const { org, family, room, ann, bob, kids } = await roleless();
		const stranger = await person("Stranger");
		const denied = [
			// Away from its home: above it, below it.
			await located(ann.principal, { workspace: org, group: kids }),
			await located(ann.principal, { workspace: room, group: kids }),
			// An Editor at its home: present, but neither its manager nor a member.
			await located(bob.principal, { workspace: family, group: kids }),
			await located(stranger.principal, { workspace: family, group: kids }),
			await located(ann.principal, { workspace: family, group: ids.group("no-such-group") }),
		];
		assert.deepEqual(
			denied,
			Array(denied.length).fill(REFUSED),
			"a roleless group is denied away from its home and to whom it doesn't admit",
		);
		// A session's agents: only where they manage it, as `Group` admits them.
		const lab = await plain(family, "Lab");
		const agent: Party = { kind: "agent", session: sessionOf(lab) };
		const worker: PiRoamPrincipal = { kind: "worker", session: sessionOf(lab) };
		await give(family, agent, "editor");
		assert.equal((await located(worker, { workspace: family, group: kids })).kind, "denied");
		await give(family, agent, "admin");
		const managing = await located(worker, { workspace: family, group: kids });
		assert.equal(managing.kind === "ready" && managing.placement, "group");
		// Its home archived: no path, denied.
		await store.setArchived({ parent: org, workspace: family, archived: true }, context);
		assert.deepEqual(await located(ann.principal, { workspace: family, group: kids }), REFUSED);
	});

	it("locates a group the people, a provider or a plugin manage at Pi only, for the owners and its members", async () => {
		const { org, leo, asOwner } = await roleless();
		const bob = await person("Bob", pi);
		for (const managedBy of [
			{ kind: "people" },
			{ kind: "plugin", plugin: ids.plugin("pi.sign-in"), name: "radius" },
			{ kind: "plugin", plugin: ids.plugin("test.maker") },
		] as const) {
			const group = await store.makeGroup({ name: "Crew", managedBy }, context);
			await store.addToGroup({ group, person: leo.id, source: { kind: "manual" } }, context);
			for (const reader of [asOwner, leo.principal]) {
				const answer = await located(reader, { workspace: pi, group });
				assert.deepEqual(
					answer.kind === "ready" && answer.placement === "group" && answer.row.managedBy,
					managedBy,
					"a group no workspace manages is located at Pi",
				);
				assert.deepEqual(await located(reader, { workspace: org, group }), REFUSED, managedBy.kind);
			}
			assert.deepEqual(await located(bob.principal, { workspace: pi, group }), REFUSED, managedBy.kind);
		}
	});

	it("follows live at its home: `people` with a row there, `group` with a None row or none, its rename, denied once gone", async () => {
		const { family, ann, bob, kids, leo } = await roleless();
		const party: Party = { kind: "group", group: kids };
		await locating(ann.principal, { workspace: family, group: kids }, async (ref, ctx) => {
			const placed = (want: string) =>
				until(
					ref.located,
					(answer) => answer.kind === "ready" && answer.placement === want,
					within(`placed ${want}`, ctx),
				);
			await give(family, party, "participant");
			const asShared = await placed("people");
			assert.equal(asShared.kind === "ready" && asShared.placement === "people" && asShared.row.role, "participant");
			await give(family, party, "none");
			await placed("group");
			await give(family, party, "editor");
			await placed("people");
			await store.unsetRole({ workspace: family, party }, context);
			await placed("group");
			await store.renameGroup({ group: kids, name: "Children" }, context);
			await until(
				ref.located,
				(answer) => answer.kind === "ready" && answer.placement === "group" && answer.row.name === "Children",
				within("renamed", ctx),
			);
			await store.removeGroup({ workspace: family, group: kids }, context);
			await until(ref.state, (state) => state.kind === "failed", within("denied once removed", ctx));
		});
		// Its manager losing Share there, a member leaving: denied.
		const crew = await store.makeWorkspaceGroup({ workspace: family, name: "Crew" }, context);
		await store.addToGroup({ group: crew, person: leo.id, source: { kind: "manual" } }, context);
		await store.addToGroup({ group: crew, person: bob.id, source: { kind: "manual" } }, context);
		await locating(ann.principal, { workspace: family, group: crew }, async (ref, ctx) => {
			assert.equal(ref.located.value.kind, "ready");
			await give(family, ann.party, "editor");
			await until(ref.state, (state) => state.kind === "failed", within("denied once no manager", ctx));
		});
		await locating(leo.principal, { workspace: family, group: crew }, async (ref, ctx) => {
			assert.equal(ref.located.value.kind, "ready");
			await store.removeFromGroup({ group: crew, person: leo.id, source: { kind: "manual" } }, context);
			await until(ref.state, (state) => state.kind === "failed", within("denied once he left", ctx));
		});
	});

	/**
	 * Pat in five groups put into Pi (made by `make`, in descending key order: each judged beats the one before, the
	 * worst order), Jo in Pi with five groups of her own; `counted` mocked once the world is built. Answers the World
	 * and the five groups' ids.
	 */
	async function fiveGroups(
		t: TestContext,
		make: (s: Reference<typeof ThingsStore>, root: WorkspaceId, name: string) => Promise<GroupId>,
	) {
		const { w: counted, engine } = await worldWithEngine(context);
		t.after(() => counted.close(context));
		const s = await counted.host.get(ThingsStore, {}, context);
		const root = (await s.workspaces.children.page({ parent: NO_PARENT }, 1, context)).items[0]!.workspace;
		const pat = await s.createPerson({ name: "Pat", madeBy: BY }, context);
		const jo = await s.createPerson({ name: "Jo", madeBy: BY }, context);
		await s.setRole(
			{ workspace: root, party: { kind: "person", person: jo }, role: "editor", source: BY, by: BY },
			context,
		);
		const groups: GroupId[] = [];
		for (let i = 0; i < 5; i++) {
			groups.push(await make(s, root, `Target ${i}`));
			const own = await s.makeGroup({ name: `Reader ${i}`, managedBy: { kind: "people" } }, context);
			await s.addToGroup({ group: own, person: jo, source: BY }, context);
		}
		for (const group of [...groups].sort().reverse()) await s.addToGroup({ group, person: pat, source: BY }, context);
		return { s, engine, root, pat, jo, groups, walks: () => counted.count(thingsPlugin.id("world-role-walks")) };
	}

	/** Opens a hold of `asker`'s at `workspace` for the test's length (the World memoizes a holder's roles). */
	const holdFor = async (t: TestContext, engine: Engine, workspace: WorkspaceId, asker: Caller) => {
		const held = (await engine.attach(workspace, asker, { advance() {}, end() {} }))!;
		t.after(() => held.detach());
	};

	/** Where `person` sits from `workspace` for `asker`, computed now over the World's caches (not held). */
	const locatedNow = (
		engine: Engine,
		workspace: WorkspaceId,
		asker: Extract<Caller, { kind: "person" | "agent" }>,
		person: PersonId,
	) =>
		locatedOf(engine.listReads(), {
			workspace,
			asker,
			person,
			group: NOT_ASKED.group,
			thing: NOT_ASKED.thing,
			under: NOT_ASKED.under,
		}).value;

	// Astra, ERNDL-1273 rounds 3 and 4 (should): Locate's route counts the reader once at a workspace, whatever kind of
	// group it judges and however many.
	it("counts the reader once at the workspace however many people-managed groups are judged", async (t) => {
		const { engine, root, pat, jo, groups, walks } = await fiveGroups(t, async (s, root, name) => {
			const group = await s.makeGroup({ name, managedBy: { kind: "people" } }, context);
			await s.setRole(
				{ workspace: ids.workspace(root), party: { kind: "group", group }, role: "editor", source: BY, by: BY },
				context,
			);
			return group;
		});
		// The reader holding something (as a held Locate holds them): their roles are memoized.
		await holdFor(t, engine, root, { kind: "person", person: jo });
		const before = walks();
		const answer = locatedNow(engine, root, { kind: "person", person: jo }, pat);
		assert.equal(answer.kind === "ready" && answer.placement === "people" && answer.through, [...groups].sort()[0]);
		// The reader's role and the member's walked once each at the workspace; each group's placement judged once, as Share
		// reads a row (its role, what it would have without its row) and a workspace-managed one's manager check:
		// linear in the groups.
		assert.ok(walks() - before <= 2 + 3 * groups.length, `${walks() - before} role walks`);
	});

	it("counts the reader once at the workspace however many workspace-managed groups are judged", async (t) => {
		const { engine, root, pat, jo, groups, walks } = await fiveGroups(t, async (s, at, name) => {
			// A group the workspace manages, given a role there (Share gives it one).
			const group = await s.makeWorkspaceGroup({ workspace: ids.workspace(at), name }, context);
			await s.setRole(
				{ workspace: ids.workspace(at), party: { kind: "group", group }, role: "editor", source: BY, by: BY },
				context,
			);
			return group;
		});
		// The reader holding something (as a held Locate holds them): their roles are memoized.
		await holdFor(t, engine, root, { kind: "person", person: jo });
		const before = walks();
		const answer = locatedNow(engine, root, { kind: "person", person: jo }, pat);
		assert.equal(answer.kind === "ready" && answer.placement === "people" && answer.through, [...groups].sort()[0]);
		// The reader's role and the member's walked once each at the workspace; each group's placement judged once, as Share
		// reads a row (its role, what it would have without its row) and a workspace-managed one's manager check:
		// linear in the groups.
		assert.ok(walks() - before <= 2 + 3 * groups.length, `${walks() - before} role walks`);
	});

	it("counts a managing agent once at the workspace however many groups it manages there are judged", async (t) => {
		const { s, engine, root, pat, groups, walks } = await fiveGroups(t, async (store, at, name) => {
			const group = await store.makeWorkspaceGroup({ workspace: ids.workspace(at), name }, context);
			await store.setRole(
				{ workspace: ids.workspace(at), party: { kind: "group", group }, role: "editor", source: BY, by: BY },
				context,
			);
			return group;
		});
		const lab = await s.makeWorkspace(
			{ kind: TestArea.name, workspace: root, name: "Lab", input: {}, by: BY },
			context,
		);
		const agent: Party = { kind: "agent", session: sessionOf(lab) };
		// An Admin there: Share, the groups' manager check.
		await s.setRole({ workspace: root, party: agent, role: "admin", source: BY, by: BY }, context);
		await holdFor(t, engine, root, { kind: "agent", session: sessionOf(lab) });
		const before = walks();
		const answer = locatedNow(engine, root, { kind: "agent", session: sessionOf(lab) }, pat);
		assert.equal(answer.kind === "ready" && answer.placement === "people" && answer.through, [...groups].sort()[0]);
		// The reader's role and the member's walked once each at the workspace; each group's placement judged once, as Share
		// reads a row (its role, what it would have without its row) and a workspace-managed one's manager check:
		// linear in the groups.
		assert.ok(walks() - before <= 2 + 3 * groups.length, `${walks() - before} role walks`);
	});

	// Astra, ERNDL-1273 round 2 (must): the route through a group is `Group`'s member judgement, for every principal.
	it("locates a member through a group for a present agent only where it manages it, as Group admits it", async () => {
		const team = await plain(pi, "Team");
		const lab = await plain(team, "Lab");
		const agent: Party = { kind: "agent", session: sessionOf(lab) };
		await store.setRole({ workspace: team, party: agent, role: "editor", source: BY, by: BY }, context);
		const worker: PiRoamPrincipal = { kind: "worker", session: sessionOf(lab) };
		const crew = await store.makeWorkspaceGroup({ workspace: team, name: "Crew" }, context);
		await give(team, { kind: "group", group: crew }, "editor");
		const leo = await person("Leo");
		await store.addToGroup({ group: crew, person: leo.id, source: { kind: "manual" } }, context);
		// Present in Team (it sees people there) but managing nothing: no member, as `Group` gives it no members.
		assert.equal((await located(worker, { workspace: team, person: leo.id })).kind, "denied");
		const asGroup = await w.host
			.root(async (ctx) => (await ctx.get(Group, { group: crew }, { readyTimeout: 500 })).info.value.name, context, {
				principal: worker,
			})
			.catch((error: { code?: string }) => error.code);
		assert.equal(asGroup, "forbidden");
		// An Admin in Team, Crew's manager: Leo is located through Crew.
		await give(team, agent, "admin");
		const managed = await located(worker, { workspace: team, person: leo.id });
		assert.equal(managed.kind === "ready" && managed.placement === "people" && managed.through, crew);
	});

	// Astra, ERNDL-1273 round 2 (should): one membership change reads each group's placement once.
	it("reads each group's placement once on a membership change: one pass over the person's groups", async (t) => {
		const { w: counted, engine } = await worldWithEngine(context);
		t.after(() => counted.close(context));
		const s = await counted.host.get(ThingsStore, {}, context);
		const root = (await s.workspaces.children.page({ parent: NO_PARENT }, 1, context)).items[0]!.workspace;
		let leaf = root;
		for (const name of ["Org", "Team", "Subteam", "Project"])
			leaf = await s.makeWorkspace({ workspace: leaf, kind: TestArea.name, name, input: {}, by: BY }, context);
		const reader = (await s.machineOwner({}, context)).person;
		const pat = await s.createPerson({ name: "Pat", madeBy: BY }, context);
		const groups: GroupId[] = [];
		for (const name of ["Ops", "Editors", "Leads", "Core", "Staff", "Support"]) {
			const group = await s.makeGroup({ name, managedBy: { kind: "people" } }, context);
			groups.push(group);
			await s.addToGroup({ group, person: pat, source: BY }, context);
			await s.setRole(
				{ workspace: root, party: { kind: "group", group }, role: "editor", source: BY, by: BY },
				context,
			);
		}
		const asker = { kind: "person", person: reader } as const;
		const held = await engine.attachValue(
			{
				kind: "locate",
				workspace: leaf,
				asker,
				person: pat,
				group: NOT_ASKED.group,
				thing: NOT_ASKED.thing,
				under: NOT_ASKED.under,
			},
			{ advance() {}, end() {} },
		);
		t.after(() => held?.detach());
		const kept = new Set(groups.slice(0, 5).map((group) => `group/${group}`));
		const reads = t.mock.method(engine.c.roles, "get");
		const patches = counted.count(thingsPlugin.id("world-patches"));
		await s.removeFromGroup({ group: groups[5]!, person: pat, source: BY }, context);
		assert.equal(counted.count(thingsPlugin.id("world-patches")) - patches, 1);
		const placements = reads.mock.calls
			.map((call) => call.arguments[0])
			.filter((at) => kept.has(at.partyKey))
			.map((at) => `${at.partyKey} @ ${at.at}`);
		// Five groups with a row at Pi, five levels up from the leaf: each pair read a fixed few times (a share row's role,
		// the role it would have without its row and the one were the place Private, each a walk; the member's own Private
		// answer one more), never once per other group.
		assert.equal(new Set(placements).size, 25);
		assert.ok(placements.length <= 7 * 25, `${placements.length} reads`);
	});

	it("reads by key, O(depth): a target among 30 siblings computes no sibling's entries", async () => {
		const team = await plain(pi, "Team");
		const ann = await person("Ann", team);
		const sessions: SessionId[] = [];
		for (let i = 0; i < 30; i++) sessions.push(sessionOf(await plain(team, `s${i}`)));
		const thing = await board(sessions[7]!, "deep");
		const before = w.count(thingsPlugin.id("world-computes"));
		const answer = await located(ann.principal, { workspace: sessions[7]!, thing });
		assert.deepEqual(pathOf(answer), [`(${pi}:Root)`, `${team}:Team`, `${sessions[7]}:s7`]);
		// Pi's, Team's and the session's own results, each once (then kept while followed): none of its siblings'.
		assert.equal(w.count(thingsPlugin.id("world-computes")) - before, 3);
	});
});

describe("Locate of a fixed thing", () => {
	it("answers its row marked `fixed`; a plain thing's is not", async (t) => {
		const w = await world(context, [FIXED_FACET]);
		t.after(() => w.close(context));
		const store = await w.host.get(ThingsStore, {}, context);
		await until(await w.host.registry(WorkspaceKinds, context), (kinds) => kinds.has(TestRoom.name), context);
		const pi = (await store.workspaces.children.page({ parent: NO_PARENT }, 1, context)).items[0]!.workspace;
		const id = await store.createPerson({ name: "Ada", madeBy: BY }, context);
		const principal: PiRoamPrincipal = { kind: "person", person: id, name: "Ada" };
		const room = await store.makeWorkspace(
			{ kind: TestRoom.name, name: "Room", workspace: pi, input: {}, by: { kind: "person", person: id } },
			context,
		);
		const fixture = String(w.rows("things").find((row) => row.kind === Fixture.name)?.thing);
		const plain = await store.make({ kind: Board.name, workspace: room, name: "Plain", input: {}, by: BY }, context);
		const fixedOf = (thing: ThingId) =>
			w.host.root(
				async (ctx) => {
					const ref = await ctx.get(Locate, {
						workspace: room,
						thing,
						person: ids.person(""),
						group: NOT_ASKED.group,
						under: ids.workspace(""),
					});
					const answer = await until(ref.located, (located) => located.kind === "ready", within("ready", ctx));
					return answer.kind === "ready" && answer.placement === "here" ? answer.row.fixed : undefined;
				},
				context,
				{ principal },
			);
		assert.deepEqual([await fixedOf(ids.thing(fixture)), await fixedOf(plain)], [true, false]);
	});
});

describe("a group at its home, computed over the World's caches", () => {
	/** A counted World with Pi, Family below it managing Kids (no role anywhere), and the machine's owner. */
	async function family(t: TestContext) {
		const { w, engine } = await worldWithEngine(context);
		t.after(() => w.close(context));
		const s = await w.host.get(ThingsStore, {}, context);
		const pi = (await s.workspaces.children.page({ parent: NO_PARENT }, 1, context)).items[0]!.workspace;
		const home = await s.makeWorkspace(
			{ workspace: pi, kind: TestArea.name, name: "Family", input: {}, by: BY },
			context,
		);
		const kids = await s.makeWorkspaceGroup({ workspace: home, name: "Kids" }, context);
		const owner = { kind: "person", person: (await s.machineOwner({}, context)).person } as const;
		return { s, engine, pi, home, kids, owner };
	}

	/** `group` located from `workspace` for `asker`, computed now. */
	const at = (engine: Engine, workspace: WorkspaceId, group: GroupId, asker: Caller) =>
		locatedOf(engine.listReads(), { ...NOT_ASKED, workspace, group, asker }).value;

	// Astra, ERNDL-1723 round 1 (must 1): the empty workspace marker has no line.
	it("denies a group asked at the empty workspace marker, and places it at Pi's own id", async (t) => {
		const { s, engine, pi } = await family(t);
		const crew = await s.makeGroup({ name: "Crew", managedBy: { kind: "people" } }, context);
		const server: Caller = { kind: "server" };
		assert.deepEqual(at(engine, PI_WORKSPACE, crew, server), { kind: "denied" }, "no home at the empty marker");
		const placed = at(engine, pi, crew, server);
		assert.equal(placed.kind === "ready" && placed.placement, "group");
	});

	// Astra, ERNDL-1723 round 1 (should 5): the asker and the path are read once.
	it("reads its asker once and makes one path row per workspace on the path", async (t) => {
		const { s, engine, pi, owner } = await family(t);
		const crew = await s.makeGroup({ name: "Crew", managedBy: { kind: "people" } }, context);
		const who = t.mock.method(engine.rules, "who");
		const present = t.mock.method(engine.rules, "presentAt");
		assert.equal(at(engine, pi, crew, owner).kind, "ready");
		assert.deepEqual({ who: who.mock.callCount(), rows: present.mock.callCount() }, { who: 1, rows: 1 });
	});

	// Astra, ERNDL-1723 round 1 (must 2): Share says a group's page opens where Locate places it.
	it("Share's row of a group opens where Locate places it at its home: a role on a thing, a None row here", async (t) => {
		const { s, engine, home, kids, owner } = await family(t);
		const journal = await s.make({ workspace: home, kind: Board.name, name: "Journal", input: {}, by: BY }, context);
		const party: Party = { kind: "group", group: kids };
		await s.setRole({ workspace: home, thing: journal, party, role: "viewer", source: BY, by: BY }, context);
		const opens = () =>
			shareList(engine.listReads(), home, owner, journal).rows.find((row) => row.partyKey === partyKey(party))
				?.opens;
		const located = at(engine, home, kids, owner);
		assert.equal(located.kind === "ready" && located.placement, "group");
		assert.equal(opens(), true, "a group's Share row opens where Locate places it");
		// Its own None row at its home: Locate places it at its home all the same.
		await s.setRole({ workspace: home, party, role: "none", source: BY, by: BY }, context);
		assert.equal(at(engine, home, kids, owner).kind, "ready");
		assert.equal(opens(), true, "a group with a None row at its home opens there");
	});
});
