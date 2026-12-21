// The owner provider (`owner.ts`): the command `owner-link` makes a one-time link at the server's origin under the
// provider's prefix, under the base routes' old prefix until step 2 of the rename; its page reads the fragment and
// posts it; the post signs the machine's owner in (a token the page keeps, no cookie) once, also posted under
// `/_pi-roam/`; the link is valid 10 minutes, a fresh one drops the previous, a wrong token or body is refused; the
// command is refused before the server listens. A refused link names the person the browser is still signed in as (its
// bearer token; their name now), and nobody for an anonymous browser or an ended sign-in; a valid link signs the owner
// in whoever the browser is.

import assert from "node:assert/strict";
import { afterEach, describe, it, type TestContext } from "node:test";
import { BACKGROUND_CONTEXT as context, type PersonId } from "@earendil-works/pi-roam/v1";
import { ServerCommands } from "@earendil-works/pi-roam/v1/server";
import { ids, owner as machineOwner, thingsStore } from "@earendil-works/pi-roam/v1/testing";
import { SignIns } from "../contract.server.ts";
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

/** Posts `body` to the owner route, with `signIn` as the bearer token when given. */
const post = (at: SignInWorld, body: unknown, signIn?: string) =>
	at.fetch(request(OWNER_PATH, { method: "POST", body, ...(signIn === undefined ? {} : { token: signIn }) }));

/** The owner route under the base routes' old prefix, where the owner link points until step 2 of the rename. */
const OLD_OWNER_PATH = "/_p4/sign-in/owner/";

/** A sign-in issued for `person` named `name`: its id and token. */
async function signedIn(at: SignInWorld, person: PersonId, name: string) {
	const signIns = await at.host.get(SignIns, {}, context);
	return signIns.issue({ person, name, provider: "test", subject: person, label: "t", kind: "browser" }, context);
}

/** The answer to posting `token`, signed in with `signIn` when given: its status and body. */
async function answer(at: SignInWorld, token: string, signIn?: string) {
	const response = await post(at, { token }, signIn);
	return { status: response.status, body: await response.json() };
}

describe("the owner link", () => {
	// Under the old prefix: the desktop apps released before the rename take an owner link there only.
	it("is made at the server's origin under the old prefix; its page posts the fragment; it signs the owner in once, without a cookie", async () => {
		w = await signInWorld(context);
		const { url, token } = await ownerLink(w);
		assert.ok(url.startsWith(`http://127.0.0.1:4242${OLD_OWNER_PATH}#`));
		const page = await w.fetch(request(OLD_OWNER_PATH));
		assert.equal(page.status, 200);
		const html = await page.text();
		assert.ok(html.includes("location.hash") && html.includes(JSON.stringify(OLD_OWNER_PATH)));
		const signed = await w.fetch(request(OLD_OWNER_PATH, { method: "POST", body: { token } }));
		assert.equal(signed.status, 200);
		assert.equal(signed.headers.get("set-cookie"), null);
		const { token: signIn } = (await signed.json()) as { token: string };
		const owner = await machineOwner(w, context);
		const principal = await (await w.host.get(SignIns, {}, context)).verify(signIn, context);
		assert.equal(principal?.kind === "person" ? principal.person : undefined, owner.person);
		assert.equal((await post(w, { token })).status, 403, "used up");
	});

	it("is redeemed under /_pi-roam/ too, its page there posting there", async () => {
		w = await signInWorld(context);
		const { token } = await ownerLink(w);
		const html = await (await w.fetch(request(OWNER_PATH))).text();
		assert.ok(html.includes(`fetch(${JSON.stringify(OWNER_PATH)}, { method: 'POST'`));
		const signed = await post(w, { token });
		assert.equal(signed.status, 200);
		assert.equal(
			(await w.fetch(request(OLD_OWNER_PATH, { method: "POST", body: { token } }))).status,
			403,
			"used up: one link under both",
		);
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

describe("a refused owner link in a browser still signed in", () => {
	it("names the person the browser is still signed in as, by their name now", async () => {
		w = await signInWorld(context);
		const owner = await machineOwner(w, context);
		const kept = await signedIn(w, owner.person, owner.name);
		const { token } = await ownerLink(w);
		assert.equal((await post(w, { token })).status, 200);
		assert.deepEqual(
			await answer(w, token, kept.token),
			{ status: 403, body: { signedIn: owner.name } },
			"a refused owner link names the person still signed in",
		);
		const store = await thingsStore(w.host, context);
		await store.renamePerson({ person: owner.person, name: "Petr" }, context);
		assert.deepEqual(await answer(w, token, kept.token), { status: 403, body: { signedIn: "Petr" } }, "renamed");
	});

	it("names another person signed in too: they gain nothing but the way into Pi", async () => {
		w = await signInWorld(context);
		const store = await thingsStore(w.host, context);
		const leo = await store.createPerson(
			{ name: "Leo", madeBy: { kind: "plugin", plugin: ids.plugin("test.maker") } },
			context,
		);
		const kept = await signedIn(w, leo, "Leo");
		assert.deepEqual(await answer(w, "wrong", kept.token), { status: 403, body: { signedIn: "Leo" } });
	});

	it("names nobody for an anonymous browser or an ended sign-in", async () => {
		w = await signInWorld(context);
		const owner = await machineOwner(w, context);
		const kept = await signedIn(w, owner.person, owner.name);
		assert.deepEqual(await answer(w, "wrong"), { status: 403, body: {} }, "anonymous");
		await (await w.host.get(SignIns, {}, context)).revoke({ person: owner.person, signIn: kept.signIn }, context);
		assert.deepEqual(await answer(w, "wrong", kept.token), { status: 403, body: {} }, "ended");
	});

	it("a valid link still signs the owner in anew, whoever the browser is signed in as", async () => {
		w = await signInWorld(context);
		const store = await thingsStore(w.host, context);
		const leo = await store.createPerson(
			{ name: "Leo", madeBy: { kind: "plugin", plugin: ids.plugin("test.maker") } },
			context,
		);
		const kept = await signedIn(w, leo, "Leo");
		const { token } = await ownerLink(w);
		const signed = await post(w, { token }, kept.token);
		assert.equal(signed.status, 200);
		const { token: fresh } = (await signed.json()) as { token: string };
		const principal = await (await w.host.get(SignIns, {}, context)).verify(fresh, context);
		const owner = await machineOwner(w, context);
		assert.equal(principal?.kind === "person" ? principal.person : undefined, owner.person, "signed in as the owner");
		assert.equal((await post(w, { token })).status, 403, "used up");
	});
});
