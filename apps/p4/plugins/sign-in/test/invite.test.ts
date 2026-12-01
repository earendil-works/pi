// The invite provider (`invite.ts`, target §10; ERNDL-1272 part 2): its page posts the fragment's token with the
// browser's own sign-in as a bearer token when it keeps one; an anonymous browser gets a new person, put in as the link
// says and signed in (a token the page keeps, no cookie), the link spent; a browser signed in as a person who exists is
// put in as that person and keeps its sign-in (no token answered, no new sign-in); a one-use link whose new person's
// sign-in was not issued yet signs that same person in on the next post; a refused link answers 403 and writes nothing.

import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context, type Reference } from "@earendil-works/p4/v1";
import { INVITE_PATH, ThingsStore } from "../../things/contract.server.ts";
import type { Party, Source } from "../../things/contract.ts";
import { SignIns } from "../contract.server.ts";
import { request, type SignInWorld, signInWorld } from "./support.ts";

const BY: Source = { kind: "plugin", plugin: "test" };

let w: SignInWorld;
let store: Reference<typeof ThingsStore>;
let family: string;
let anna: string;

beforeEach(async () => {
	w = await signInWorld(context);
	store = await w.host.get(ThingsStore, {}, context);
	const pi = (await store.workspaces.children.page({ parent: "" }, 1, context)).items[0]!.workspace;
	family = await store.makeWorkspace(
		{ kind: "things.plain", workspace: pi, name: "Family", input: {}, by: BY },
		context,
	);
	anna = await store.createPerson({ name: "Anna", madeBy: BY }, context);
	const party: Party = { kind: "person", person: anna };
	await store.putParty({ workspace: family, party, source: BY }, context);
	await store.setTicks(
		{ source: BY, ticks: [{ workspace: family, thing: family, party, tick: "managePeople", gives: true }] },
		context,
	);
});

afterEach(() => w.close(context));

/** A one-use member link into Family, made by Anna. */
const link = () =>
	store.createInvite(
		{ workspace: family, name: "Leo", role: "member", by: { kind: "person", person: anna } },
		context,
	);

/** Posts `token` to the invite route, signed in with `signIn` when given. */
const post = (token: string, signIn?: string) =>
	w.fetch(
		request(INVITE_PATH, { method: "POST", body: { token }, ...(signIn === undefined ? {} : { token: signIn }) }),
	);

/** The person keys put into Family. */
const putIn = () =>
	w
		.rows("workspace-members")
		.filter((row) => row.workspace === family)
		.map((row) => String(row.partyKey));

describe("the invite link's page", () => {
	it("posts the fragment's token to the provider, with the browser's kept sign-in as a bearer token", async () => {
		const page = await w.fetch(request(INVITE_PATH));
		assert.equal(page.status, 200);
		const html = await page.text();
		assert.ok(html.includes("location.hash") && html.includes(JSON.stringify(INVITE_PATH)));
		assert.ok(html.includes("Bearer "));
	});
});

describe("redeeming through the provider", () => {
	it("signs an anonymous browser in as a new person put in, without a cookie; the link is spent", async () => {
		const token = await link();
		const answer = await post(token);
		assert.equal(answer.status, 200);
		assert.equal(answer.headers.get("set-cookie"), null);
		const body = (await answer.json()) as { token: string; open: string };
		assert.equal(body.open, `/w/${family}`);
		const principal = await (await w.host.get(SignIns, {}, context)).verify(body.token, context);
		assert.equal(principal?.kind, "person");
		const person = principal?.kind === "person" ? principal.id : "";
		assert.ok(putIn().includes(`person/${person}`));
		assert.equal(w.rows("invites").length, 0, "spent");
		assert.equal((await post(token)).status, 403, "used up");
	});

	it("puts a browser signed in as a person in as themself; it keeps its sign-in, no new one is issued", async () => {
		const leo = await store.createPerson({ name: "Leo", madeBy: BY }, context);
		const signIns = await w.host.get(SignIns, {}, context);
		const kept = await signIns.issue(
			{ person: { id: leo, name: "Leo" }, provider: "test", subject: leo, label: "t", kind: "browser" },
			context,
		);
		const answer = await post(await link(), kept.token);
		assert.equal(answer.status, 200);
		assert.deepEqual(await answer.json(), { open: `/w/${family}` });
		assert.ok(putIn().includes(`person/${leo}`));
		assert.equal((await signIns.rows.ofPerson.page({ person: leo }, 10, context)).items.length, 1);
		assert.equal(w.rows("persons").filter((row) => row.name === "Leo").length, 1, "no second Leo");
	});

	it("signs in the person a one-use link made before its sign-in was issued, and makes no other", async () => {
		const token = await link();
		const made = await store.redeemInvite({ link: token }, context);
		assert.equal(made.kind, "made");
		const answer = await post(token);
		assert.equal(answer.status, 200);
		const body = (await answer.json()) as { token: string };
		const principal = await (await w.host.get(SignIns, {}, context)).verify(body.token, context);
		assert.equal(principal?.kind === "person" ? principal.id : undefined, made.kind === "made" ? made.person : "");
		assert.equal(w.rows("persons").filter((row) => row.name === "Leo").length, 1);
	});

	it("answers 403 to a wrong token or body, and to a link whose maker lost Manage people: nothing written", async () => {
		const token = await link();
		const persons = w.rows("persons").length;
		assert.equal((await post(`${token}x`)).status, 403);
		assert.equal((await w.fetch(request(INVITE_PATH, { method: "POST", body: { nope: 1 } }))).status, 403);
		await store.setTick(
			{
				workspace: family,
				thing: family,
				party: { kind: "person", person: anna },
				tick: "managePeople",
				gives: false,
			},
			context,
		);
		assert.equal((await post(token)).status, 403);
		assert.equal(w.rows("persons").length, persons);
		assert.equal(w.rows("invites").length, 1);
	});
});
