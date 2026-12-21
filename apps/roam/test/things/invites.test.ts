// Invite links (`invites.ts`, target §10): `Workspace.invite` (Share: Admin) answers a path with the secret in its
// fragment, kept hashed, and the link's id; a redemption writes a role row for the newcomer or the signed-in person at
// the link's workspace, or on its target thing there (source: the link; set by its maker), a higher row of theirs kept,
// and joins `group` too; a one-use link redeemed by a new person is marked with them until spent, answering that person
// again meanwhile; a signed-in person's redemption uses it up at once; a count of uses ends the link at its last one;
// `unlimited` serves many. Making checks the group's manager and subtree, and Admin on a target thing; redeeming checks
// again (the maker's Share, the group manager, expiry, the workspace) and writes nothing when refused, naming its
// reason (an expired link stays until the sweep, saying so). `revokeInvite` ends a link at once, `removePeople` takes
// the rows it wrote and removes the persons the link made whom nothing else names, their sign-ins ended (a person who
// came through it but existed before, or one someone else gave a role, stays). Expired links are swept, a bounded batch per new link; a source's cleanup takes the links it made,
// a removed workspace's go with it. The inviter's note is optional; a newcomer names themself: without a name the link
// is only checked and answers that it asks (with the note), nothing written; with one, the person is made with that
// name (1 to 200 characters), never the note.

import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { afterEach, beforeEach, describe, it, type TestContext } from "node:test";
import {
	type Ctx,
	BACKGROUND_CONTEXT as context,
	INVITE_PATH,
	type Party,
	type PersonId,
	type PiRoamPrincipal,
	type Reference,
	type Role,
	type Source,
	until,
	uuidv7,
	Workspace,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { ids, refused, within } from "@earendil-works/pi-roam/v1/testing";
import { ThingsStore } from "../../src/things/contract.server.ts";
import type { InviteId } from "../../src/things/people.ts";
import { NO_PARENT } from "../../src/things/tables.ts";
import { eventually } from "../until.ts";
import { TestArea } from "./kinds.ts";
import { personsRemovedStub, THINGS, type World, world } from "./world.ts";

const BY: Source = { kind: "plugin", plugin: ids.plugin("test.maker") };

let w: World;
let store: Reference<typeof ThingsStore>;
let pi: WorkspaceId;
/** The persons whose sign-ins the store ended, in order (`PersonsRemoved`). */
let ended: string[];

beforeEach(async () => {
	const stub = personsRemovedStub();
	ended = stub.ended;
	w = await world(context, [stub.plugin]);
	store = await w.host.get(ThingsStore, {}, context);
	pi = (await store.workspaces.children.page({ parent: NO_PARENT }, 1, context)).items[0]!.workspace;
});

afterEach(() => w.close(context));

/** A workspace under `parent`. */
const plain = (name: string, parent = pi) =>
	store.makeWorkspace({ kind: TestArea.name, workspace: parent, name, input: {}, by: BY }, context);

/** A person with `role` in `workspace` (by the test plugin); their principal and party. */
async function person(
	name: string,
	workspace: WorkspaceId,
	role: Role = "editor",
): Promise<{ principal: PiRoamPrincipal; party: Party; id: string }> {
	const id = await store.createPerson({ name, madeBy: BY }, context);
	const party: Party = { kind: "person", person: id };
	await store.setRole({ workspace, party, role, source: BY, by: BY }, context);
	return { principal: { kind: "person", person: id, name }, party, id };
}

/** Sets `party`'s row at `workspace` to `role`. */
const roleOf = (workspace: WorkspaceId, party: Party, role: Role) =>
	store.setRole({ workspace, party, role, source: BY, by: BY }, context);

/** Runs `fn` as `principal` holding `workspace`'s `Workspace`, once its `invite` is granted. */
function asManager<T>(
	principal: PiRoamPrincipal,
	workspace: WorkspaceId,
	fn: (ref: Reference<typeof Workspace>, ctx: Ctx<PiRoamPrincipal>) => Promise<T>,
): Promise<T> {
	return w.host.root(
		async (ctx) => {
			const ref = await ctx.get(Workspace, { workspace }, { readyTimeout: 500 });
			await until(ref.state, () => ref.invite !== undefined, within("Share", ctx));
			return fn(ref, ctx);
		},
		context,
		{ principal },
	);
}

/** The link in an invite's path (after `#`). */
const linkOf = (url: string) => url.slice(url.indexOf("#") + 1);

/** The role rows at `at` (a workspace or a thing): `<party key>:<role><<source key>`. */
const rowsAt = (at: string) =>
	w
		.rows("roles")
		.filter((row) => row.at === at)
		.map((row) => `${row.partyKey}:${row.role}<${row.sourceKey}`)
		.sort();

/** The rows of `person`'s memberships: `group<source`. */
const memberships = (person: PersonId) =>
	w
		.rows("group-members")
		.filter((row) => row.person === person)
		.map((row) => `${row.group}<${row.sourceKey}`)
		.sort();

/** A workspace and its Admin Anna (Share there). */
async function family() {
	const ws = await plain("Family");
	const anna = await person("Anna", ws, "admin");
	return { ws, anna };
}

describe("making a link (`Workspace.invite`, Share)", () => {
	it("answers the invite provider's path with the secret in the fragment, the same again from `inviteLink`", async () => {
		const { ws, anna } = await family();
		const { url, invite } = await asManager(anna.principal, ws, (ref, ctx) =>
			ref.invite!({ note: "Kim", role: "viewer" }, ctx),
		);
		assert.ok(url.startsWith(`${INVITE_PATH}#`));
		const [row] = w.rows("invites");
		const secret = linkOf(url).slice(String(row!.invite).length + 1);
		assert.ok(secret.length > 20);
		assert.equal(row!.secret, secret, "kept, so Share can show the link again");
		assert.notEqual(row!.hash, secret, "redeemed by its hash");
		assert.equal(row!.byKey, `person/${anna.id}`);
		assert.deepEqual(await asManager(anna.principal, ws, (ref, ctx) => ref.inviteLink!({ invite }, ctx)), { url });
	});

	it("checks a group: the inviter passes its manager check, and one a workspace manages is usable here", async () => {
		const { ws, anna } = await family();
		const club = await plain("Club");
		const kids = await store.makeWorkspaceGroup({ workspace: ws, name: "Kids" }, context);
		const clubbers = await store.makeWorkspaceGroup({ workspace: club, name: "Clubbers" }, context);
		const owners = await store.makeGroup({ name: "Owners'", managedBy: { kind: "people" } }, context);
		await asManager(anna.principal, ws, async (ref, ctx) => {
			await ref.invite!({ note: "Leo", role: "editor", group: kids }, ctx);
			await assert.rejects(ref.invite!({ note: "Leo", role: "editor", group: owners }, ctx), /may not add people/);
			await assert.rejects(ref.invite!({ note: "Leo", role: "editor", group: clubbers }, ctx), /may not add people/);
		});
		// An owner passes a people-managed group's manager check (and is Admin from Pi down).
		const owner = await store.machineOwner({}, context);
		await asManager({ kind: "person", person: owner.person, name: owner.name }, ws, (ref, ctx) =>
			ref.invite!({ note: "Leo", role: "editor", group: owners }, ctx),
		);
		// Server code skips the manager check, never the subtree.
		await assert.rejects(
			store.createInvite({ workspace: ws, note: "x", role: "editor", group: clubbers, by: BY }, context),
			/managed by/,
		);
		assert.equal(w.rows("invites").length, 2);
	});
});

describe("showing a link again (`Workspace.inviteLink`)", () => {
	it("only to whoever could make it now: Admin on its thing, the group's manager check", async () => {
		const { ws, anna } = await family();
		const room = await plain("Room", ws);
		const bob = await person("Bob", room, "admin");
		const kids = await store.makeWorkspaceGroup({ workspace: ws, name: "Kids" }, context);
		const plan = await store.make(
			{ kind: ids.kind("test.board"), workspace: ws, name: "Plan", input: {}, by: BY },
			context,
		);
		// Made at Room by server code: a link into Family's group, and one to Family's Plan, Admin both.
		const grouped = await store.createInvite({ workspace: room, role: "admin", group: kids, by: BY }, context);
		const planned = await store.createInvite({ workspace: room, role: "admin", target: plan, by: BY }, context);
		// Bob holds Share at Room, but manages no group of Family's and is no Admin on a thing from above.
		await asManager(bob.principal, room, async (ref, ctx) => {
			await assert.rejects(ref.inviteLink!({ invite: grouped.invite as InviteId }, ctx), /may not add people/);
			await assert.rejects(ref.inviteLink!({ invite: planned.invite as InviteId }, ctx), /no Share/);
		});
		// Anna, Admin at Family, could make both.
		await asManager(anna.principal, room, async (ref, ctx) => {
			assert.ok((await ref.inviteLink!({ invite: grouped.invite as InviteId }, ctx)) !== null);
			assert.ok((await ref.inviteLink!({ invite: planned.invite as InviteId }, ctx)) !== null);
		});
	});

	it("never for a one-use link waiting on the newcomer it brought: it would answer them again", async () => {
		const { ws } = await family();
		const made = await store.createInvite({ workspace: ws, role: "viewer", by: BY }, context);
		assert.equal(await store.inviteLink({ workspace: ws, invite: made.invite }, context), made.link);
		const redeemed = await store.redeemInvite({ link: made.link, name: "Leo" }, context);
		assert.equal(redeemed.kind, "made");
		assert.equal(
			await store.inviteLink({ workspace: ws, invite: made.invite }, context),
			null,
			"no link while it waits on its newcomer",
		);
	});
});

describe("redeeming a link", () => {
	it("an expired link answers expired, also when its maker lost Share; it stays until the sweep", async (t) => {
		const { ws, anna } = await family();
		const { url } = await asManager(anna.principal, ws, (ref, ctx) =>
			ref.invite!({ note: "late", role: "editor", expires: 60_000 }, ctx),
		);
		await roleOf(ws, anna.party, "editor");
		const later = Date.now() + 60_001;
		t.mock.method(Date, "now", () => later);
		const persons = w.rows("persons").length;
		assert.deepEqual(await store.redeemInvite({ link: linkOf(url), name: "Newcomer" }, context), {
			kind: "refused",
			reason: "expired",
		});
		assert.deepEqual(
			await store.redeemInvite({ link: linkOf(url) }, context),
			{ kind: "refused", reason: "expired" },
			"still expired",
		);
		assert.deepEqual([w.rows("invites").length, w.rows("persons").length - persons], [1, 0]);
	});

	it("a new person gets the link's role by a row the link wrote; a one-use link answers them again until spent", async () => {
		const { ws, anna } = await family();
		const { url, invite } = await asManager(anna.principal, ws, (ref, ctx) =>
			ref.invite!({ note: "for Leo", role: "editor" }, ctx),
		);
		const link = linkOf(url);
		const made = await store.redeemInvite({ link, name: "Leo" }, context);
		assert.equal(made.kind, "made");
		if (made.kind !== "made") return;
		assert.deepEqual([made.name, made.workspace], ["Leo", ws]);
		assert.ok(rowsAt(ws).includes(`person/${made.person}:editor<invite/${invite}`));
		// Who set it: the link's maker (Share's "Why?").
		const row = w.rows("roles").find((r) => r.partyKey === `person/${made.person}`)!;
		assert.deepEqual(JSON.parse(String(row.by)), { kind: "person", person: anna.id });
		const leo = w.rows("persons").find((r) => r.person === made.person)!;
		assert.equal(leo.madeByKey, `invite/${invite}`, "made by the link (a revoke taking its people out removes them)");
		assert.deepEqual(
			await store.redeemInvite({ link, name: "Leonardo" }, context),
			made,
			"the same person until spent",
		);
		assert.deepEqual(await store.redeemInvite({ link }, context), made, "asked again: no name needed");
		await store.spendInvite({ link, person: made.person }, context);
		assert.deepEqual(
			await store.redeemInvite({ link, name: "Leo" }, context),
			{ kind: "refused", reason: "invalid" },
			"spent: no row",
		);
		assert.equal(w.rows("persons").length, 3, "the owner, Anna and Leo: no second person");
	});

	it("to one thing: the row on that thing, whatever the newcomer has at the place", async () => {
		const { ws, anna } = await family();
		const plan = await store.make(
			{ kind: ids.kind("test.board"), workspace: ws, name: "Plan", input: {}, by: BY },
			context,
		);
		const { url } = await asManager(anna.principal, ws, (ref, ctx) =>
			ref.invite!({ role: "viewer", target: { thing: plan } }, ctx),
		);
		const made = await store.redeemInvite({ link: linkOf(url), name: "Kim" }, context);
		assert.ok(made.kind === "made");
		assert.ok(rowsAt(plan).some((row) => row.startsWith(`person/${made.person}:viewer<invite/`)));
		assert.ok(!rowsAt(ws).some((row) => row.startsWith(`person/${made.person}`)), "no row at the place");
	});

	it("for a person signed in: a row as themself (a higher row of theirs kept), the one-use link used up", async () => {
		const { ws, anna } = await family();
		const other = await plain("Other");
		const leo = await person("Leo", other);
		const kids = await store.makeWorkspaceGroup({ workspace: ws, name: "Kids" }, context);
		const { url, invite } = await asManager(anna.principal, ws, (ref, ctx) =>
			ref.invite!({ note: "Leo", role: "editor", group: kids }, ctx),
		);
		const link = linkOf(url);
		// Where the page opens it: the workspace's ids from Pi down.
		assert.deepEqual(await store.redeemInvite({ link, person: ids.person(leo.id) }, context), {
			kind: "joined",
			workspace: ws,
			thing: "",
			path: [pi, ws],
		});
		assert.ok(rowsAt(ws).includes(`person/${leo.id}:editor<invite/${invite}`));
		// The membership's source is the link (what revoking with `removePeople` takes back).
		assert.deepEqual(memberships(ids.person(leo.id)), [`${kids}<invite/${invite}`]);
		// Used up, kept: a revoke still takes back what it gave; redeemed again, it is no link.
		assert.partialDeepStrictEqual(w.rows("invites"), [{ invite, used: 1 }]);
		assert.deepEqual(await store.redeemInvite({ link, person: ids.person(leo.id) }, context), {
			kind: "refused",
			reason: "invalid",
		});
		// Anna's own Admin row is kept: a link never lowers a row.
		const again = await asManager(anna.principal, ws, (ref, ctx) =>
			ref.invite!({ note: "Anna", role: "editor" }, ctx),
		);
		await store.redeemInvite({ link: linkOf(again.url), person: ids.person(anna.id) }, context);
		assert.ok(rowsAt(ws).includes(`person/${anna.id}:admin<plugin/test.maker`));
		assert.deepEqual(
			await store.redeemInvite({ link: linkOf(again.url), person: ids.person("nobody") }, context),
			{ kind: "refused", reason: "invalid" },
			"used up",
		);
	});

	it("for several uses: each redemption a new person; the link stays", async () => {
		const { ws, anna } = await family();
		const { url } = await asManager(anna.principal, ws, (ref, ctx) =>
			ref.invite!({ note: "Fan", role: "editor", uses: "unlimited" }, ctx),
		);
		const a = await store.redeemInvite({ link: linkOf(url), name: "Newcomer" }, context);
		const b = await store.redeemInvite({ link: linkOf(url), name: "Newcomer" }, context);
		assert.ok(a.kind === "made" && b.kind === "made" && a.person !== b.person);
		await store.spendInvite({ link: linkOf(url), person: a.person }, context);
		assert.equal(w.rows("invites").length, 1);
	});

	it("rechecks Share, the group's manager, expiry, the secret: refused, no writes", async (t: TestContext) => {
		const { ws, anna } = await family();
		const kids = await store.makeWorkspaceGroup({ workspace: ws, name: "Kids" }, context);
		const plain1 = await asManager(anna.principal, ws, (ref, ctx) => ref.invite!({ note: "a", role: "editor" }, ctx));
		const grouped = await asManager(anna.principal, ws, (ref, ctx) =>
			ref.invite!({ note: "b", role: "editor", group: kids }, ctx),
		);
		const short = await asManager(anna.principal, ws, (ref, ctx) =>
			ref.invite!({ note: "c", role: "editor", expires: 60_000 }, ctx),
		);
		const persons = w.rows("persons").length;
		const wrong = `${linkOf(plain1.url).split(".")[0]}.not-the-secret`;
		for (const link of [wrong, "no link", `${uuidv7()}.x`]) {
			assert.deepEqual(await store.redeemInvite({ link, name: "Newcomer" }, context), {
				kind: "refused",
				reason: "invalid",
			});
		}
		const later = Date.now() + 60_001;
		t.mock.method(Date, "now", () => later);
		assert.deepEqual(
			await store.redeemInvite({ link: linkOf(short.url), name: "Newcomer" }, context),
			{ kind: "refused", reason: "expired" },
			"an expired link says so",
		);
		assert.equal(w.rows("invites").length, 3, "an expired link stays until the sweep");
		t.mock.restoreAll();
		// Anna lowered to Editor (no Share): neither link works; the group link also needs her the group's manager.
		await roleOf(ws, anna.party, "editor");
		for (const link of [plain1, grouped]) {
			assert.deepEqual(
				await store.redeemInvite({ link: linkOf(link.url), name: "Newcomer" }, context),
				{ kind: "refused", reason: "inviter" },
				"the maker may no longer invite",
			);
		}
		assert.equal(w.rows("persons").length, persons, "nothing made");
		assert.equal(w.rows("invites").length, 3, "nothing used up");
		await roleOf(ws, anna.party, "admin");
		assert.equal((await store.redeemInvite({ link: linkOf(plain1.url), name: "Newcomer" }, context)).kind, "made");
	});

	it("says `gone` while its workspace is out of the tree (archived), clearing the link; then `invalid`", async () => {
		const { ws, anna } = await family();
		const { url } = await asManager(anna.principal, ws, (ref, ctx) => ref.invite!({ role: "editor" }, ctx));
		// Its maker's Share gone too: a cleanup no check holds back.
		await roleOf(ws, anna.party, "editor");
		await store.setArchived({ parent: pi, workspace: ws, archived: true }, context);
		assert.deepEqual(
			await store.redeemInvite({ link: linkOf(url), name: "Newcomer" }, context),
			{ kind: "refused", reason: "gone" },
			"its workspace is gone",
		);
		assert.equal(w.rows("invites").length, 0, "the link is cleared");
		// The row went with the first visit: a second one finds no link (accepted: the page says used up or not valid).
		assert.deepEqual(await store.redeemInvite({ link: linkOf(url), name: "Newcomer" }, context), {
			kind: "refused",
			reason: "invalid",
		});
	});

	it("is refused once its workspace is removed: the workspace's links go with it", async () => {
		const { ws, anna } = await family();
		const { url } = await asManager(anna.principal, ws, (ref, ctx) =>
			ref.invite!({ note: "a", role: "editor" }, ctx),
		);
		await store.removeWorkspace({ workspace: ws }, context);
		await eventually(
			() => w.rows("invites").length,
			(n) => n === 0,
		);
		assert.deepEqual(await store.redeemInvite({ link: linkOf(url), name: "Newcomer" }, context), {
			kind: "refused",
			reason: "invalid",
		});
	});
});

describe("revoking a link", () => {
	// Mario, step 2's review round: removePeople takes the people it brought out of all it gave them, their group too.
	it("with removePeople takes back the rows it wrote and the memberships it added; without, they stay", async () => {
		const { ws, anna } = await family();
		const kids = await store.makeWorkspaceGroup({ workspace: ws, name: "Kids" }, context);
		const other = await plain("Other");
		const [leo, ned] = [await person("Leo", other), await person("Ned", other)];
		const link = async () =>
			asManager(anna.principal, ws, (ref, ctx) => ref.invite!({ role: "viewer", group: kids, uses: 2 }, ctx));
		const [taken, kept] = [await link(), await link()];
		await store.redeemInvite({ link: linkOf(taken.url), person: ids.person(leo.id) }, context);
		await store.redeemInvite({ link: linkOf(kept.url), person: ids.person(ned.id) }, context);
		const given = (who: { readonly id: string }) => [
			rowsAt(ws).filter((row) => row.startsWith(`person/${who.id}:`)).length,
			memberships(ids.person(who.id)).length,
		];
		assert.deepEqual(
			[given(leo), given(ned)],
			[
				[1, 1],
				[1, 1],
			],
		);
		await asManager(anna.principal, ws, (ref, ctx) =>
			ref.revokeInvite!({ invite: taken.invite, removePeople: true }, ctx),
		);
		await asManager(anna.principal, ws, (ref, ctx) =>
			ref.revokeInvite!({ invite: kept.invite, removePeople: false }, ctx),
		);
		assert.deepEqual(
			[given(leo), given(ned)],
			[
				[0, 0],
				[1, 1],
			],
		);
	});
});

describe("revoking a link: the people it made", () => {
	// ERNDL-1607 (Mario: "when i revoke an invite ... the users aren't offered to be removed"): the Decided rule.
	it("with removePeople removes the newcomers nothing else names, their sign-ins ended; others stay", async () => {
		const { ws, anna } = await family();
		const other = await plain("Other");
		const ann = await person("Ann", other);
		const made = await asManager(anna.principal, ws, (ref, ctx) =>
			ref.invite!({ role: "viewer", uses: "unlimited" }, ctx),
		);
		const link = linkOf(made.url);
		const newcomer = async (name: string) => {
			const redeemed = await store.redeemInvite({ link, name }, context);
			assert.ok(redeemed.kind === "made");
			return redeemed.person;
		};
		const mia = await newcomer("Mia");
		const bo = await newcomer("Bo");
		// Bo has a role someone else gave him: it keeps him.
		await roleOf(other, { kind: "person", person: bo }, "viewer");
		assert.equal((await store.redeemInvite({ link, person: ids.person(ann.id) }, context)).kind, "joined");
		const persons = () => new Set(w.rows("persons").map((row) => String(row.person)));
		await asManager(anna.principal, ws, (ref, ctx) =>
			ref.revokeInvite!({ invite: made.invite, removePeople: true }, ctx),
		);
		const left = persons();
		assert.deepEqual(
			[left.has(mia), left.has(bo), left.has(ann.id)],
			[false, true, true],
			"Mia goes; Bo (a role elsewhere) and Ann (a person before) stay",
		);
		assert.deepEqual(
			rowsAt(ws).filter((row) => row.includes(`invite/${made.invite}`)),
			[],
			"the link's rows go",
		);
		await eventually(
			() => ended,
			(gone) => gone.includes(mia),
		);
		assert.deepEqual(ended, [mia], "only Mia signed out");
	});

	it("removes a one-use link's newcomer mid-sign-in; their spend is then lost", async () => {
		const { ws, anna } = await family();
		const made = await asManager(anna.principal, ws, (ref, ctx) => ref.invite!({ role: "viewer" }, ctx));
		const link = linkOf(made.url);
		const redeemed = await store.redeemInvite({ link, name: "Kim" }, context);
		assert.ok(redeemed.kind === "made");
		await asManager(anna.principal, ws, (ref, ctx) =>
			ref.revokeInvite!({ invite: made.invite, removePeople: true }, ctx),
		);
		assert.ok(!w.rows("persons").some((row) => row.person === redeemed.person));
		assert.equal((await store.spendInvite({ link, person: redeemed.person }, context)).kind, "lost");
	});

	it("revokes a used-up link with its people, for a person and for a session's agents", async () => {
		// A link's people are what its revoke takes back, also once it is used up (the row is kept for it).
		const { ws, anna } = await family();
		const once = await asManager(anna.principal, ws, (ref, ctx) => ref.invite!({ role: "viewer" }, ctx));
		const kim = await store.redeemInvite({ link: linkOf(once.url), name: "Kim" }, context);
		assert.ok(kim.kind === "made");
		assert.equal((await store.spendInvite({ link: linkOf(once.url), person: kim.person }, context)).kind, "spent");
		await asManager(anna.principal, ws, (ref, ctx) =>
			ref.revokeInvite!({ invite: once.invite, removePeople: true }, ctx),
		);
		assert.ok(!w.rows("persons").some((row) => row.person === kim.person), "a person's revoke takes Kim");
		const twice = await asManager(anna.principal, ws, (ref, ctx) => ref.invite!({ role: "viewer", uses: 2 }, ctx));
		const people: string[] = [];
		for (const name of ["Mia", "Bo"]) {
			const redeemed = await store.redeemInvite({ link: linkOf(twice.url), name }, context);
			assert.ok(redeemed.kind === "made");
			people.push(redeemed.person);
		}
		const session = ids.session("s-revoking-used");
		await store.setRole(
			{ workspace: ws, party: { kind: "agent", session }, role: "admin", source: BY, by: BY },
			context,
		);
		await store.revokeInvite(
			{ workspace: ws, invite: twice.invite, removePeople: true, caller: { kind: "agent", session } },
			context,
		);
		assert.ok(
			!w.rows("persons").some((row) => people.includes(row.person as string)),
			"the agents' revoke takes Mia and Bo",
		);
		assert.ok(!w.rows("invites").some((row) => row.invite === twice.invite), "revoked: gone");
	});

	it("keeps a used-up link through a visit while its place is archived, so its revoke still takes its people", async () => {
		const { ws, anna } = await family();
		const once = await asManager(anna.principal, ws, (ref, ctx) => ref.invite!({ role: "viewer" }, ctx));
		const link = linkOf(once.url);
		const kim = await store.redeemInvite({ link, name: "Kim" }, context);
		assert.ok(kim.kind === "made");
		assert.equal((await store.spendInvite({ link, person: kim.person }, context)).kind, "spent");
		await store.setArchived({ parent: pi, workspace: ws, archived: true }, context);
		assert.deepEqual(await store.redeemInvite({ link, name: "Again" }, context), {
			kind: "refused",
			reason: "invalid",
		});
		await store.setArchived({ parent: pi, workspace: ws, archived: false }, context);
		await asManager(anna.principal, ws, (ref, ctx) =>
			ref.revokeInvite!({ invite: once.invite, removePeople: true }, ctx),
		);
		assert.ok(!w.rows("persons").some((row) => row.person === kim.person), "the revoke takes Kim");
	});

	it("refuses a session's agents its people for a link a newcomer still signs in with, in the commit; without them it ends it", async () => {
		// The agents revoke without a sheet: only whom `InviteLink` showed them goes, never a newcomer mid-sign-in.
		const { ws, anna } = await family();
		const made = await asManager(anna.principal, ws, (ref, ctx) => ref.invite!({ role: "viewer" }, ctx));
		const redeemed = await store.redeemInvite({ link: linkOf(made.url), name: "Kim" }, context);
		assert.ok(redeemed.kind === "made");
		const session = ids.session("s-revoking");
		await store.setRole(
			{ workspace: ws, party: { kind: "agent", session }, role: "admin", source: BY, by: BY },
			context,
		);
		const revoke = (removePeople: boolean) =>
			store.revokeInvite(
				{ workspace: ws, invite: made.invite, removePeople, caller: { kind: "agent", session } },
				context,
			);
		await refused(revoke(true), "invalid", "linkNotShown");
		assert.ok(
			w.rows("persons").some((row) => row.person === redeemed.person),
			"Kim stays",
		);
		await revoke(false);
		assert.ok(
			w.rows("persons").some((row) => row.person === redeemed.person),
			"Kim stays, the link ended",
		);
	});

	it("without removePeople removes nobody", async () => {
		const { ws, anna } = await family();
		const made = await asManager(anna.principal, ws, (ref, ctx) => ref.invite!({ role: "viewer", uses: 3 }, ctx));
		const redeemed = await store.redeemInvite({ link: linkOf(made.url), name: "Kim" }, context);
		assert.ok(redeemed.kind === "made");
		await asManager(anna.principal, ws, (ref, ctx) =>
			ref.revokeInvite!({ invite: made.invite, removePeople: false }, ctx),
		);
		assert.ok(w.rows("persons").some((row) => row.person === redeemed.person));
		assert.deepEqual(ended, []);
	});
});

describe("the newcomer names themself", () => {
	it("a link needs no note; one made with a note keeps it", async () => {
		const { ws, anna } = await family();
		await asManager(anna.principal, ws, async (ref, ctx) => {
			await ref.invite!({ role: "editor" }, ctx);
			await ref.invite!({ note: "for Leo", role: "viewer" }, ctx);
		});
		assert.deepEqual(
			w
				.rows("invites")
				.map((row) => row.note)
				.sort(),
			["", "for Leo"],
		);
	});

	it("without a name the link only asks, with the inviter's note: nothing written, nothing marked", async () => {
		const { ws, anna } = await family();
		const noted = await asManager(anna.principal, ws, (ref, ctx) =>
			ref.invite!({ note: "for Leo", role: "editor" }, ctx),
		);
		const bare = await asManager(anna.principal, ws, (ref, ctx) => ref.invite!({ role: "viewer" }, ctx));
		const before = { persons: w.rows("persons").length, rows: w.rows("roles").length };
		assert.deepEqual(
			await store.redeemInvite({ link: linkOf(noted.url) }, context),
			{ kind: "asks", note: "for Leo" },
			"without a name it asks, offering the note",
		);
		assert.deepEqual(await store.redeemInvite({ link: linkOf(bare.url) }, context), { kind: "asks", note: "" });
		// A link many use names none of them: its note stays its Admins' name for it.
		const crew = await asManager(anna.principal, ws, (ref, ctx) =>
			ref.invite!({ note: "the crew", role: "viewer", uses: "unlimited" }, ctx),
		);
		assert.deepEqual(
			await store.redeemInvite({ link: linkOf(crew.url) }, context),
			{ kind: "asks", note: "" },
			"a link many use names none of them",
		);
		assert.deepEqual(
			{ persons: w.rows("persons").length, rows: w.rows("roles").length },
			before,
			"asking makes no one and writes no row",
		);
		assert.deepEqual(
			w.rows("invites").map((row) => row.redeemedBy),
			["", "", ""],
			"asking marks no link",
		);
	});

	it("asking refuses what redeeming refuses: a wrong secret, the maker's Share gone", async () => {
		const { ws, anna } = await family();
		const member = await asManager(anna.principal, ws, (ref, ctx) => ref.invite!({ role: "editor" }, ctx));
		const wrong = `${linkOf(member.url).split(".")[0]}.not-the-secret`;
		assert.deepEqual(await store.redeemInvite({ link: wrong }, context), { kind: "refused", reason: "invalid" });
		await roleOf(ws, anna.party, "editor");
		assert.deepEqual(await store.redeemInvite({ link: linkOf(member.url) }, context), {
			kind: "refused",
			reason: "inviter",
		});
	});

	it("makes the person with the name they gave, never the note", async () => {
		const { ws, anna } = await family();
		const { url } = await asManager(anna.principal, ws, (ref, ctx) =>
			ref.invite!({ note: "for Leo", role: "editor" }, ctx),
		);
		const made = await store.redeemInvite({ link: linkOf(url), name: "Leonardo" }, context);
		assert.equal(made.kind === "made" && made.name, "Leonardo");
		const person = made.kind === "made" ? made.person : "";
		assert.equal(
			w.rows("persons").find((row) => row.person === person)?.name,
			"Leonardo",
			"the person bears the name they gave",
		);
	});

	it("takes a name of 1 to 200 characters, a note too", async () => {
		const { ws, anna } = await family();
		const { url } = await asManager(anna.principal, ws, (ref, ctx) => ref.invite!({ role: "editor" }, ctx));
		for (const name of ["", "x".repeat(201)]) {
			await assert.rejects(store.redeemInvite({ link: linkOf(url), name }, context), { code: "invalid" });
		}
		await asManager(anna.principal, ws, async (ref, ctx) => {
			for (const note of ["", "x".repeat(201)]) {
				await assert.rejects(ref.invite!({ note, role: "editor" }, ctx), { code: "invalid" });
			}
		});
		assert.equal(
			(await store.redeemInvite({ link: linkOf(url), name: "x".repeat(200) }, context)).kind,
			"made",
			"200 characters",
		);
	});
});

describe("a redemption does all the link says, or nothing (round 1)", () => {
	it("rechecks the group's manager on its own: Share kept here, lost where the group is managed", async () => {
		const { ws: fam, anna } = await family();
		const shop = await plain("Weekly shop", fam);
		await store.setRole({ workspace: shop, party: anna.party, role: "admin", source: BY, by: BY }, context);
		const kids = await store.makeWorkspaceGroup({ workspace: fam, name: "Kids" }, context);
		const grouped = await asManager(anna.principal, shop, (ref, ctx) =>
			ref.invite!({ note: "Leo", role: "editor", group: kids }, ctx),
		);
		const ungrouped = await asManager(anna.principal, shop, (ref, ctx) =>
			ref.invite!({ note: "Ada", role: "editor" }, ctx),
		);
		await roleOf(fam, anna.party, "editor");
		assert.deepEqual(await store.redeemInvite({ link: linkOf(grouped.url), name: "Newcomer" }, context), {
			kind: "refused",
			reason: "inviter",
		});
		assert.equal((await store.redeemInvite({ link: linkOf(ungrouped.url), name: "Newcomer" }, context)).kind, "made");
	});

	it("retires a link with its group: a group's removal takes the links naming it", async () => {
		const { ws } = await family();
		const provider: Source = { kind: "plugin", plugin: ids.plugin("pi.sign-in"), name: "directory" };
		const team = await store.makeGroup({ name: "Team", managedBy: provider }, context);
		await store.createInvite({ workspace: ws, role: "editor", note: "x", group: team, by: BY }, context);
		const kept = await store.createInvite({ workspace: ws, role: "editor", note: "y", by: BY }, context);
		await store.deleteEverythingFrom({ source: provider }, context);
		assert.deepEqual(
			w.rows("invites").map((row) => row.invite),
			[kept.invite],
		);
	});

	it("refuses a link whose group is gone (whoever made it), writing nothing", async () => {
		const { ws } = await family();
		const team = await store.makeWorkspaceGroup({ workspace: ws, name: "Team" }, context);
		const { link } = await store.createInvite(
			{ workspace: ws, role: "editor", note: "x", group: team, by: BY },
			context,
		);
		// The group's row gone without its cleanup (a hand-edited store): the link must still not lose its group.
		const database = new DatabaseSync(w.path);
		database.prepare(`DELETE FROM "pi.things.store:pi.things.groups" WHERE "group" = ?`).run(team);
		database.close();
		// The store reloaded: its caches read the edited table.
		await w.reload(THINGS.name, context);
		store = await w.host.get(ThingsStore, {}, context);
		const persons = w.rows("persons").length;
		assert.deepEqual(await store.redeemInvite({ link, name: "Newcomer" }, context), {
			kind: "refused",
			reason: "groupGone",
		});
		assert.equal(w.rows("persons").length, persons);
	});

	it("rechecks the subtree: a group no longer managed at or above the link's workspace is refused", async () => {
		const { ws } = await family();
		const club = await plain("Club");
		const team = await store.makeWorkspaceGroup({ workspace: ws, name: "Team" }, context);
		const { link } = await store.createInvite(
			{ workspace: ws, role: "editor", note: "x", group: team, by: BY },
			context,
		);
		// Its manager changed under the link (a hand-edited store; once workspaces move, a move): the rule still holds.
		const managedBy = { kind: "workspace", workspace: club };
		const database = new DatabaseSync(w.path);
		database
			.prepare(`UPDATE "pi.things.store:pi.things.groups" SET managedBy = ?, managedByKey = ? WHERE "group" = ?`)
			.run(JSON.stringify(managedBy), `workspace/${club}`, team);
		database.close();
		await w.reload(THINGS.name, context);
		store = await w.host.get(ThingsStore, {}, context);
		const persons = w.rows("persons").length;
		assert.deepEqual(await store.redeemInvite({ link, name: "Newcomer" }, context), {
			kind: "refused",
			reason: "groupGone",
		});
		assert.equal(w.rows("persons").length, persons);
	});

	it("removed persons take the links they made; whom they brought in stays", async () => {
		const { ws } = await family();
		const provider: Source = { kind: "plugin", plugin: ids.plugin("pi.sign-in"), name: "fixture" };
		const sam = await store.createPerson({ name: "Sam", madeBy: provider }, context);
		const party: Party = { kind: "person", person: sam };
		await store.setRole({ workspace: ws, party, role: "admin", source: provider, by: provider }, context);
		const { link: brought } = await store.createInvite(
			{ workspace: ws, by: party, note: "Pat", role: "editor" },
			context,
		);
		const pat = await store.redeemInvite({ link: brought, name: "Newcomer" }, context);
		assert.ok(pat.kind === "made");
		await store.spendInvite({ link: brought, person: pat.person }, context);
		await store.createInvite({ workspace: ws, by: party, note: "Open", role: "editor" }, context);
		await store.deleteEverythingFrom({ source: provider }, context);
		assert.ok(!w.rows("persons").some((row) => row.person === sam), "Sam went with the provider");
		assert.equal(w.rows("invites").filter((row) => row.byKey === `person/${sam}`).length, 0);
		assert.ok(
			rowsAt(ws).some((row) => row.startsWith(`person/${pat.person}:editor<invite/`)),
			"Pat stays",
		);
	});

	it("spending answers who won: `spent` once, `lost` for a second spend, another person or no such link", async () => {
		const { ws } = await family();
		const { link } = await store.createInvite({ workspace: ws, role: "editor", note: "A", by: BY }, context);
		const made = await store.redeemInvite({ link, name: "Newcomer" }, context);
		assert.ok(made.kind === "made");
		const { person } = made;
		assert.deepEqual(await store.spendInvite({ link, person: ids.person("someone else") }, context), {
			kind: "lost",
		});
		assert.deepEqual(await store.spendInvite({ link, person }, context), { kind: "spent" });
		assert.deepEqual(await store.spendInvite({ link, person }, context), { kind: "lost" });
		assert.deepEqual(await store.spendInvite({ link: "no-such.link", person }, context), { kind: "lost" });
	});
});

describe("a reload while held (testing.md rule 5)", () => {
	it("the things plugin reloaded under a held `Workspace`: `setRole`, `invite`, an older link work", async () => {
		const { ws, anna } = await family();
		const kim = await store.createPerson({ name: "Kim", madeBy: BY }, context);
		// Kim is present there: Share's pickers offer her.
		await roleOf(ws, { kind: "person", person: kim }, "editor");
		await w.host.root(
			async (ctx) => {
				const ref = await ctx.get(Workspace, { workspace: ws }, { readyTimeout: 500 });
				await until(ref.state, () => ref.invite !== undefined && ref.setRole !== undefined, within("Share", ctx));
				const before = await ref.invite!({ note: "Before", role: "editor" }, ctx);
				await w.reload(THINGS.name, context);
				// The held reference is admitted again by the new code: a call while that happens is refused `unavailable`.
				const after = await eventually(() => ref.invite!({ note: "After", role: "editor" }, ctx));
				await eventually(() => ref.setRole!({ party: { kind: "person", person: kim }, role: "viewer" }, ctx));
				for (const { url } of [before, after]) {
					assert.equal((await store.redeemInvite({ link: linkOf(url), name: "Newcomer" }, context)).kind, "made");
				}
			},
			context,
			{ principal: anna.principal },
		);
		assert.ok(rowsAt(ws).includes(`person/${kim}:viewer<manual`));
	});
});

describe("expired links and cleanup", () => {
	it("sweeps expired links, a bounded batch (100) at each new link", async (t: TestContext) => {
		const { ws } = await family();
		for (let i = 0; i < 101; i++) {
			await store.createInvite({ workspace: ws, note: `n${i}`, role: "editor", expires: 1000, by: BY }, context);
		}
		const later = Date.now() + 2000;
		t.mock.method(Date, "now", () => later);
		await store.createInvite({ workspace: ws, note: "fresh", role: "editor", by: BY }, context);
		assert.equal(w.rows("invites").length, 2, "100 swept, one left, the fresh one");
	});

	it("keeps an expired link that brought someone, for its revoke; sweeps one nobody used", async (t: TestContext) => {
		const { ws } = await family();
		const used = await store.createInvite(
			{ workspace: ws, note: "used", role: "viewer", uses: "unlimited", expires: 1000, by: BY },
			context,
		);
		assert.equal((await store.redeemInvite({ link: used.link, name: "Kim" }, context)).kind, "made");
		const unused = await store.createInvite(
			{ workspace: ws, note: "unused", role: "viewer", expires: 1000, by: BY },
			context,
		);
		const later = Date.now() + 2000;
		t.mock.method(Date, "now", () => later);
		await store.createInvite({ workspace: ws, note: "fresh", role: "viewer", by: BY }, context);
		const left = w.rows("invites").map((row) => row.invite);
		assert.ok(left.includes(used.invite), "the used one stays");
		assert.ok(!left.includes(unused.invite), "the unused one is swept");
	});

	it("an automated source's cleanup takes its links, the rows they wrote, the persons nothing keeps", async () => {
		const { ws } = await family();
		const share: Source = { kind: "thing", thing: ids.thing("share-1") };
		const { link } = await store.createInvite({ workspace: ws, note: "Kim", role: "viewer", by: share }, context);
		const kept = await store.createInvite({ workspace: ws, note: "Gus", role: "viewer", by: BY }, context);
		const kim = await store.redeemInvite({ link, name: "Newcomer" }, context);
		assert.equal(kim.kind, "made");
		if (kim.kind !== "made") return;
		assert.ok(rowsAt(ws).some((row) => row.startsWith(`person/${kim.person}:viewer<invite/`)));
		await store.deleteEverythingFrom({ source: share }, context);
		assert.deepEqual(
			w.rows("invites").map((row) => row.invite),
			[kept.invite],
		);
		assert.ok(!rowsAt(ws).some((row) => row.startsWith(`person/${kim.person}`)));
		assert.equal(
			w.rows("persons").some((row) => row.person === kim.person),
			false,
		);
	});
});
