// Invite links (`invites.ts`, target §10; ERNDL-1272 part 2): `Workspace.invite` (Manage people) answers a path with the
// secret in its fragment, kept hashed; a member is put in by name, a guest joins the workspace's own Guests group (made
// and put in at its first guest), `group` is joined too; what a person's or an agent's link writes is by hand
// (`manual`), an automated source's its own; a one-use link redeemed by a new person is marked with them until spent,
// answering that person again meanwhile; a signed-in person's redemption uses it up at once; several uses serve many.
// Making checks the group's manager and subtree; redeeming checks again (the maker's Manage people, the group manager,
// expiry, the workspace) and writes nothing when refused. Expired links are swept, a bounded batch per new link; a
// source's cleanup takes the links it made, a removed workspace's go with it.

import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it, type TestContext } from "node:test";
import {
	type Ctx,
	BACKGROUND_CONTEXT as context,
	type P4Principal,
	type Reference,
	until,
} from "@earendil-works/p4/v1";
import { eventually, within } from "../../../test/until.ts";
import { INVITE_PATH, ThingsStore } from "../contract.server.ts";
import type { Party, Source } from "../contract.ts";
import { Workspace } from "../workspace.ts";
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
const plain = (name: string, parent = pi) =>
	store.makeWorkspace({ kind: "things.plain", workspace: parent, name, input: {}, by: BY }, context);

/** A person put into `workspace` (by the test plugin); their principal and party. */
async function person(name: string, workspace: string): Promise<{ principal: P4Principal; party: Party; id: string }> {
	const id = await store.createPerson({ name, madeBy: BY }, context);
	const party: Party = { kind: "person", person: id };
	await store.putParty({ workspace, party, source: BY }, context);
	return { principal: { kind: "person", id, name }, party, id };
}

/** Gives (or withholds) `party` the workspace ticks `ticks` at `workspace` itself. */
const give = (workspace: string, party: Party, ticks: string[], gives = true) =>
	store.setTicks(
		{ source: BY, ticks: ticks.map((tick) => ({ workspace, thing: workspace, party, tick, gives })) },
		context,
	);

/** Runs `fn` as `principal` holding `workspace`'s `Workspace`, once its `invite` is granted. */
function asManager<T>(
	principal: P4Principal,
	workspace: string,
	fn: (ref: Reference<typeof Workspace>, ctx: Ctx<P4Principal>) => Promise<T>,
): Promise<T> {
	return w.host.root(
		async (ctx) => {
			const ref = await ctx.get(Workspace, { workspace }, { readyTimeout: 500 });
			await until(ref.state, () => ref.invite !== undefined, within("Manage people", ctx));
			return fn(ref, ctx);
		},
		context,
		{ principal },
	);
}

/** The link in an invite's path (after `#`). */
const linkOf = (url: string) => url.slice(url.indexOf("#") + 1);

/** Party keys put into `workspace`, each with the key of who put them. */
const putIn = (workspace: string) =>
	w
		.rows("workspace-members")
		.filter((row) => row.workspace === workspace)
		.map((row) => `${row.partyKey}<${row.sourceKey}`)
		.sort();

/** The rows of `person`'s memberships: `group<source`. */
const memberships = (person: string) =>
	w
		.rows("group-members")
		.filter((row) => row.person === person)
		.map((row) => `${row.group}<${row.sourceKey}`)
		.sort();

/** A workspace and its manager Anna (Manage people there). */
async function family() {
	const ws = await plain("Family");
	const anna = await person("Anna", ws);
	await give(ws, anna.party, ["managePeople"]);
	return { ws, anna };
}

describe("making a link (`Workspace.invite`, Manage people)", () => {
	it("answers the invite provider's path with the secret in the fragment, kept only hashed", async () => {
		const { ws, anna } = await family();
		const { url } = await asManager(anna.principal, ws, (ref, ctx) =>
			ref.invite!({ name: "Kim", role: "guest" }, ctx),
		);
		assert.ok(url.startsWith(`${INVITE_PATH}#`));
		const [row] = w.rows("invites");
		const secret = linkOf(url).slice(String(row!.invite).length + 1);
		assert.ok(secret.length > 20);
		assert.equal(JSON.stringify(row).includes(secret), false);
		assert.equal(row!.byKey, `person/${anna.id}`);
	});

	it("checks a group: the inviter passes its manager check, and one a workspace manages is usable here", async () => {
		const { ws, anna } = await family();
		const club = await plain("Club");
		const kids = await store.makeWorkspaceGroup({ workspace: ws, name: "Kids", source: BY }, context);
		const clubbers = await store.makeWorkspaceGroup({ workspace: club, name: "Clubbers", source: BY }, context);
		const owners = await store.makeGroup({ name: "Owners'", managedBy: { kind: "people" }, outside: false }, context);
		await asManager(anna.principal, ws, async (ref, ctx) => {
			await ref.invite!({ name: "Leo", role: "member", group: kids }, ctx);
			await assert.rejects(ref.invite!({ name: "Leo", role: "member", group: owners }, ctx), /may not add people/);
			await assert.rejects(ref.invite!({ name: "Leo", role: "member", group: clubbers }, ctx), /may not add people/);
		});
		// An owner passes a people-managed group's manager check (and holds Manage people everywhere).
		const owner = await store.machineOwner({}, context);
		await asManager({ kind: "person", id: owner.person, name: owner.name }, ws, (ref, ctx) =>
			ref.invite!({ name: "Leo", role: "member", group: owners }, ctx),
		);
		// Server code skips the manager check, never the subtree.
		await assert.rejects(
			store.createInvite({ workspace: ws, name: "x", role: "member", group: clubbers, by: BY }, context),
			/managed by/,
		);
		assert.equal(w.rows("invites").length, 2);
	});
});

describe("redeeming a link", () => {
	it("as a member: a new person put in by name, by hand; the one-use link answers them again until spent", async () => {
		const { ws, anna } = await family();
		const { url } = await asManager(anna.principal, ws, (ref, ctx) =>
			ref.invite!({ name: "Leo", role: "member" }, ctx),
		);
		const link = linkOf(url);
		const made = await store.redeemInvite({ link }, context);
		assert.equal(made.kind, "made");
		if (made.kind !== "made") return;
		assert.deepEqual([made.name, made.workspace], ["Leo", ws]);
		assert.ok(putIn(ws).includes(`person/${made.person}<manual`));
		const leo = w.rows("persons").find((row) => row.person === made.person)!;
		assert.equal(leo.madeByKey, `person/${anna.id}`, "its maker kept as history");
		assert.deepEqual(await store.redeemInvite({ link }, context), made, "the same person until spent");
		await store.spendInvite({ link, person: made.person }, context);
		assert.deepEqual(await store.redeemInvite({ link }, context), { kind: "refused" });
		assert.equal(w.rows("persons").length, 3, "the owner, Anna and Leo: no second person");
	});

	it("as a guest: into the workspace's own Guests group (outside, made and put in at its first guest)", async () => {
		const { ws, anna } = await family();
		const kim = await asManager(anna.principal, ws, (ref, ctx) => ref.invite!({ name: "Kim", role: "guest" }, ctx));
		const sam = await asManager(anna.principal, ws, (ref, ctx) => ref.invite!({ name: "Sam", role: "guest" }, ctx));
		const first = await store.redeemInvite({ link: linkOf(kim.url) }, context);
		const second = await store.redeemInvite({ link: linkOf(sam.url) }, context);
		assert.ok(first.kind === "made" && second.kind === "made");
		const guests = w.rows("groups").filter((row) => row.outside === 1);
		assert.equal(guests.length, 1);
		const group = String(guests[0]!.group);
		assert.deepEqual(JSON.parse(String(guests[0]!.managedBy)), { kind: "workspace", workspace: ws });
		assert.ok(putIn(ws).includes(`group/${group}<plugin/@earendil-works/p4-things`));
		assert.ok(
			!putIn(ws).some((entry) => entry.startsWith(`person/${first.person}`)),
			"a guest is not put in by name",
		);
		assert.deepEqual(memberships(first.person), [`${group}<manual`]);
		assert.deepEqual(memberships(second.person), [`${group}<manual`]);
	});

	it("for a person signed in: put in as themself (an entry of theirs kept), the one-use link used up", async () => {
		const { ws, anna } = await family();
		const other = await plain("Other");
		const leo = await person("Leo", other);
		const kids = await store.makeWorkspaceGroup({ workspace: ws, name: "Kids", source: BY }, context);
		const { url } = await asManager(anna.principal, ws, (ref, ctx) =>
			ref.invite!({ name: "Leo", role: "member", group: kids }, ctx),
		);
		const link = linkOf(url);
		assert.deepEqual(await store.redeemInvite({ link, person: leo.id }, context), { kind: "joined", workspace: ws });
		assert.ok(putIn(ws).includes(`person/${leo.id}<manual`));
		assert.deepEqual(memberships(leo.id), [`${kids}<manual`]);
		assert.equal(w.rows("invites").length, 0);
		assert.deepEqual(await store.redeemInvite({ link, person: leo.id }, context), { kind: "refused" });
		// Anna's own entry is kept as it was.
		const again = await asManager(anna.principal, ws, (ref, ctx) =>
			ref.invite!({ name: "Anna", role: "member" }, ctx),
		);
		await store.redeemInvite({ link: linkOf(again.url), person: anna.id }, context);
		assert.ok(putIn(ws).includes(`person/${anna.id}<plugin/test`));
		assert.deepEqual(
			await store.redeemInvite({ link: linkOf(again.url), person: "nobody" }, context),
			{ kind: "refused" },
			"used up",
		);
	});

	it("for several uses: each redemption a new person; the link stays", async () => {
		const { ws, anna } = await family();
		const { url } = await asManager(anna.principal, ws, (ref, ctx) =>
			ref.invite!({ name: "Fan", role: "member", uses: "several" }, ctx),
		);
		const a = await store.redeemInvite({ link: linkOf(url) }, context);
		const b = await store.redeemInvite({ link: linkOf(url) }, context);
		assert.ok(a.kind === "made" && b.kind === "made" && a.person !== b.person);
		await store.spendInvite({ link: linkOf(url), person: a.person }, context);
		assert.equal(w.rows("invites").length, 1);
	});

	it("is checked again and writes nothing when refused: Manage people or the group's manager lost, expiry, secret", async (t: TestContext) => {
		const { ws, anna } = await family();
		const kids = await store.makeWorkspaceGroup({ workspace: ws, name: "Kids", source: BY }, context);
		const plain1 = await asManager(anna.principal, ws, (ref, ctx) => ref.invite!({ name: "a", role: "member" }, ctx));
		const grouped = await asManager(anna.principal, ws, (ref, ctx) =>
			ref.invite!({ name: "b", role: "member", group: kids }, ctx),
		);
		const short = await asManager(anna.principal, ws, (ref, ctx) =>
			ref.invite!({ name: "c", role: "member", expires: 60_000 }, ctx),
		);
		const persons = w.rows("persons").length;
		const wrong = `${linkOf(plain1.url).split(".")[0]}.not-the-secret`;
		for (const link of [wrong, "no link", `${crypto.randomUUID()}.x`]) {
			assert.deepEqual(await store.redeemInvite({ link }, context), { kind: "refused" });
		}
		const later = Date.now() + 60_001;
		t.mock.method(Date, "now", () => later);
		assert.deepEqual(await store.redeemInvite({ link: linkOf(short.url) }, context), { kind: "refused" });
		assert.equal(w.rows("invites").length, 2, "an expired link goes when used");
		t.mock.restoreAll();
		// Anna's Manage people withheld: neither link works; the group link also needs her the group's manager.
		await store.setTick({ workspace: ws, thing: ws, party: anna.party, tick: "managePeople", gives: false }, context);
		assert.deepEqual(await store.redeemInvite({ link: linkOf(plain1.url) }, context), { kind: "refused" });
		assert.deepEqual(await store.redeemInvite({ link: linkOf(grouped.url) }, context), { kind: "refused" });
		assert.equal(w.rows("persons").length, persons, "nothing made");
		assert.equal(w.rows("invites").length, 2, "nothing used up");
		await store.setTick({ workspace: ws, thing: ws, party: anna.party, tick: "managePeople" }, context);
		assert.equal((await store.redeemInvite({ link: linkOf(plain1.url) }, context)).kind, "made");
	});

	it("is refused once its workspace is removed: the workspace's links go with it", async () => {
		const { ws, anna } = await family();
		const { url } = await asManager(anna.principal, ws, (ref, ctx) =>
			ref.invite!({ name: "a", role: "member" }, ctx),
		);
		await store.removeWorkspace({ workspace: ws }, context);
		await eventually(
			() => w.rows("invites").length,
			(n) => n === 0,
		);
		assert.deepEqual(await store.redeemInvite({ link: linkOf(url) }, context), { kind: "refused" });
	});
});

describe("expired links and cleanup", () => {
	it("sweeps expired links, a bounded batch (100) at each new link", async (t: TestContext) => {
		const { ws } = await family();
		for (let i = 0; i < 101; i++) {
			await store.createInvite({ workspace: ws, name: `n${i}`, role: "member", expires: 1000, by: BY }, context);
		}
		const later = Date.now() + 2000;
		t.mock.method(Date, "now", () => later);
		await store.createInvite({ workspace: ws, name: "fresh", role: "member", by: BY }, context);
		assert.equal(w.rows("invites").length, 2, "100 swept, one left, the fresh one");
	});

	it("an automated source's cleanup takes its links, the memberships they wrote and the persons nothing else keeps", async () => {
		const { ws } = await family();
		const share: Source = { kind: "thing", thing: "share-1" };
		const link = await store.createInvite({ workspace: ws, name: "Kim", role: "guest", by: share }, context);
		const kept = await store.createInvite({ workspace: ws, name: "Gus", role: "guest", by: BY }, context);
		const kim = await store.redeemInvite({ link }, context);
		assert.equal(kim.kind, "made");
		if (kim.kind !== "made") return;
		assert.ok(memberships(kim.person)[0]!.endsWith("<thing/share-1"));
		await store.deleteEverythingFrom({ source: share }, context);
		assert.deepEqual(
			w.rows("invites").map((row) => row.invite),
			[kept.split(".")[0]],
		);
		assert.deepEqual(memberships(kim.person), []);
		assert.equal(
			w.rows("persons").some((row) => row.person === kim.person),
			false,
		);
	});
});
