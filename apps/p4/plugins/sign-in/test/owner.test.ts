// The owner provider (`owner.ts`): the command `owner-link` makes a one-time link at the server's
// origin under the provider's prefix; its page reads the fragment and posts it; the post signs the machine's owner in
// (a token the page keeps, no cookie) once; the link is valid 10 minutes, a fresh one drops the previous, a wrong token
// or body is refused; the command is refused before the server listens. A browser signed in as the owner already (its
// bearer token) that posts a link not valid (used up, expired) opens Pi and keeps its sign-in (no token answered, no
// new sign-in); one that posts a valid link uses it up and is signed in again, as at a first use; a person signed in
// who is not the owner, and a sign-in that ended, are refused as before.

import assert from "node:assert/strict";
import { afterEach, describe, it, type TestContext } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/p4/v1";
import { ServerCommands } from "@earendil-works/p4/v1/server";
import { ids, owner as machineOwner } from "@earendil-works/p4/v1/testing";
import { ThingsStore } from "../../things/contract.server.ts";
import { SignIns } from "../contract.server.ts";
import { signInOf } from "../contract.ts";
import { OWNER_PATH } from "../owner.ts";
import { request, type SignInWorld, signInWorld } from "./support.ts";

let w: SignInWorld | undefined;

afterEach(async () => {
	await w?.close(context);
	w = undefined;
});

/** A fresh owner link's token (the command's answer, after `#`). */
async function ownerLink(at: SignInWorld): Promise<{ url: string; token: string }> {
	const command = (await at.host.registry(ServerCommands, context)).value.get("owner-link")!;
	const url = (await command.run(context)) as string;
	return { url, token: url.slice(url.indexOf("#") + 1) };
}

/** Posts `body` to the owner route, signed in with `signIn` (a sign-in's token) when given. */
const post = (at: SignInWorld, body: unknown, signIn?: string) =>
	at.fetch(request(OWNER_PATH, { method: "POST", body, ...(signIn === undefined ? {} : { token: signIn }) }));

/** The owner signed in through a fresh owner link: the sign-in's token, as the page keeps it. */
async function signedInOwner(at: SignInWorld): Promise<string> {
	const answer = await post(at, { token: (await ownerLink(at)).token });
	assert.equal(answer.status, 200);
	return ((await answer.json()) as { token: string }).token;
}

/** How many sign-ins the server has. */
const signInCount = async (at: SignInWorld) =>
	(await (await at.host.get(SignIns, {}, context)).rows.all.page({}, 100, context)).items.length;

describe("the owner link", () => {
	it("is made at the server's origin; its page posts the fragment; it signs the owner in once, without a cookie", async () => {
		w = await signInWorld(context);
		const { url, token } = await ownerLink(w);
		assert.ok(url.startsWith(`http://127.0.0.1:4242${OWNER_PATH}#`));
		const page = await w.fetch(request(OWNER_PATH));
		assert.equal(page.status, 200);
		const html = await page.text();
		assert.ok(html.includes("location.hash") && html.includes(JSON.stringify(OWNER_PATH)));
		const signed = await post(w, { token });
		assert.equal(signed.status, 200);
		assert.equal(signed.headers.get("set-cookie"), null);
		const { token: signIn } = (await signed.json()) as { token: string };
		const owner = await machineOwner(w, context);
		const principal = await (await w.host.get(SignIns, {}, context)).verify(signIn, context);
		assert.equal(principal?.kind === "person" ? principal.person : undefined, owner.person);
		assert.equal((await post(w, { token })).status, 403, "used up");
	});

	it("is valid 10 minutes, and a fresh one drops the previous", async (t: TestContext) => {
		w = await signInWorld(context);
		const first = await ownerLink(w);
		const second = await ownerLink(w);
		assert.equal((await post(w, { token: first.token })).status, 403);
		const later = Date.now() + 10 * 60_000 + 1;
		t.mock.method(Date, "now", () => later);
		assert.equal((await post(w, { token: second.token })).status, 403);
	});

	it("refuses a wrong token, and a body that carries none", async () => {
		w = await signInWorld(context);
		await ownerLink(w);
		assert.equal((await post(w, { token: "wrong" })).status, 403);
		assert.equal((await post(w, { nothing: true })).status, 403);
		assert.equal((await post(w, null)).status, 403);
	});

	it("is refused by the command before the server listens", async () => {
		w = await signInWorld(context, [], { listening: false });
		await assert.rejects(ownerLink(w), /does not listen yet/);
	});
});

describe("an owner link posted by a browser signed in already", () => {
	it("opens Pi for the owner when the link is used up, keeping the sign-in", async () => {
		w = await signInWorld(context);
		const first = await ownerLink(w);
		const answer = await post(w, { token: first.token });
		const kept = ((await answer.json()) as { token: string }).token;
		const again = await post(w, { token: first.token }, kept);
		assert.equal(again.status, 200, "a used link opens Pi for the owner");
		assert.deepEqual(await again.json(), { open: "/" }, "no token: the page keeps its sign-in");
		assert.equal(await signInCount(w), 1, "no new sign-in");
		assert.equal((await post(w, { token: first.token })).status, 403, "signed out, still used up");
	});

	it("opens Pi for the owner when the link expired", async (t: TestContext) => {
		w = await signInWorld(context);
		const kept = await signedInOwner(w);
		const stale = await ownerLink(w);
		const later = Date.now() + 10 * 60_000 + 1;
		t.mock.method(Date, "now", () => later);
		assert.equal((await post(w, { token: stale.token })).status, 403, "expired");
		const again = await post(w, { token: stale.token }, kept);
		assert.equal(again.status, 200, "an expired link opens Pi for the owner");
		assert.deepEqual(await again.json(), { open: "/" });
	});

	it("uses up a valid link and signs the owner in again, as at a first use", async () => {
		w = await signInWorld(context);
		const kept = await signedInOwner(w);
		const fresh = await ownerLink(w);
		const answer = await post(w, { token: fresh.token }, kept);
		assert.equal(answer.status, 200);
		assert.equal(await signInCount(w), 2, "a valid link signs the owner in again");
		const { token, open } = (await answer.json()) as { token: string; open: string };
		assert.equal(open, "/");
		assert.notEqual(signInOf(token), signInOf(kept), "a new sign-in");
		assert.equal((await post(w, { token: fresh.token })).status, 403, "used up");
	});

	it("refuses a person signed in who is not the owner", async () => {
		w = await signInWorld(context);
		const used = await ownerLink(w);
		await post(w, { token: used.token });
		const store = await w.host.get(ThingsStore, {}, context);
		const by = { kind: "plugin", plugin: ids.plugin("test.maker") } as const;
		const anna = await store.createPerson({ name: "Anna", madeBy: by }, context);
		const { token } = await (await w.host.get(SignIns, {}, context)).issue(
			{ person: anna, name: "Anna", provider: "test", subject: "anna", label: "", kind: "browser" },
			context,
		);
		assert.equal((await post(w, { token: used.token }, token)).status, 403, "a person not the owner is refused");
	});

	it("refuses a sign-in that ended", async () => {
		w = await signInWorld(context);
		const used = await ownerLink(w);
		const kept = ((await (await post(w, { token: used.token })).json()) as { token: string }).token;
		const owner = await machineOwner(w, context);
		await (await w.host.get(SignIns, {}, context)).revoke({ person: owner.person, signIn: signInOf(kept)! }, context);
		assert.equal((await post(w, { token: used.token }, kept)).status, 403, "an ended sign-in is refused");
	});
});
