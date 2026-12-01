// The owner provider (`owner.ts`): the command `owner-link` makes a one-time link at the server's
// origin under the provider's prefix; its page reads the fragment and posts it; the post signs the machine's owner in
// (a token the page keeps, no cookie) once; the link is valid 10 minutes, a fresh one drops the previous, a wrong token
// or body is refused; the command is refused before the server listens.

import assert from "node:assert/strict";
import { afterEach, describe, it, type TestContext } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/p4/v1";
import { ServerCommands } from "@earendil-works/p4/v1/server";
import { ThingsStore } from "../../things/contract.server.ts";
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

/** Posts `body` to the owner route. */
const post = (at: SignInWorld, body: unknown) => at.fetch(request(OWNER_PATH, { method: "POST", body }));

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
		const owner = await (await w.host.get(ThingsStore, {}, context)).machineOwner({}, context);
		const principal = await (await w.host.get(SignIns, {}, context)).verify(signIn, context);
		assert.equal(principal?.kind === "person" ? principal.id : undefined, owner.person);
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
