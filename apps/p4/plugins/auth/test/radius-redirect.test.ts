// pi-ai's Radius browser sign-in (the built-in `pi.providers.radius` model provider's flow) finishing through Pi's
// redirect catcher, end to end on the real server against a stand-in Radius (`test/radius-stand-in.ts`): a person's
// page starts it over Auth's HTTP start from a loopback page, picks the browser, the provider's address sends the
// browser back to Pi's own callback on the page's origin, and the code exchanged there finishes the attempt with
// Radius's tokens.

import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context, type P4Principal, until } from "@earendil-works/p4/v1";
import { type Attempt, type AttemptId, flowOf } from "@earendil-works/p4/v1/auth";
import { builtInKindOf } from "@earendil-works/p4/v1/providers";
import { CredentialSignIns } from "@earendil-works/p4/v1/server/auth";
import { person, type TestServer, testServer, within } from "@earendil-works/p4/v1/testing";
import { type StandInRadius, startOAuthRadius } from "../../../test/radius-stand-in.ts";
import { CALLBACK_PATH, START_PATH } from "../own.ts";

// pi-ai's Radius provider has a built-in kind.
const RADIUS = flowOf(builtInKindOf("radius")!);

let radius: StandInRadius;
let pi: TestServer;
let ann: Extract<P4Principal, { kind: "person" }>;
let gatewayBefore: string | undefined;

beforeEach(async () => {
	radius = await startOAuthRadius();
	// The gateway the Pi's Radius provider signs in to (`src/api/v1/shared/providers.ts`), read when it loads.
	gatewayBefore = process.env.P4_RADIUS_GATEWAY;
	process.env.P4_RADIUS_GATEWAY = radius.gateway;
	pi = await testServer({ plugins: [], leaveOut: ["radius"] }, context);
	ann = await person(pi, { name: "Ann" }, context);
});

afterEach(async () => {
	try {
		await pi.close(context);
	} finally {
		if (gatewayBefore === undefined) delete process.env.P4_RADIUS_GATEWAY;
		else process.env.P4_RADIUS_GATEWAY = gatewayBefore;
		await radius.close();
	}
});

/** Ann's current attempt once it passes `done`. */
function attemptOf(done: (attempt: Attempt | null) => boolean) {
	return pi.host.root(async (ctx) => {
		const signIns = await ctx.get(CredentialSignIns, { person: ann.person });
		return until(signIns.attempt, done, within("Ann's Radius sign-in", ctx));
	}, context);
}

describe("Radius's browser sign-in through Pi's redirect catcher", () => {
	it("returns the browser to Pi's callback on the page's origin and finishes with Radius's tokens", async () => {
		const origin = `http://127.0.0.1:${pi.port}`;
		const started = await fetch(`${origin}${START_PATH}`, {
			method: "POST",
			headers: { authorization: `Bearer ${pi.token(ann)}`, "content-type": "application/json" },
			body: JSON.stringify({ flow: RADIUS, method: "oauth" }),
		});
		assert.equal(started.status, 200);
		const attempt = (await started.json()) as AttemptId;

		// pi-ai's Radius flow asks how to sign in: the browser.
		const asked = await attemptOf((a) => a?.status === "working" && a.prompt?.type === "select");
		const question = asked?.status === "working" ? asked.prompt : null;
		assert.ok(question?.type === "select" && question.options.some(({ option }) => option === "browser"));
		await pi.host.root(async (ctx) => {
			const signIns = await ctx.get(CredentialSignIns, { person: ann.person });
			await signIns.answer({ prompt: question.prompt, value: "browser" }, ctx);
		}, context);

		// The provider's address names Pi's own callback on the page's origin.
		const shown = await attemptOf((a) => a?.notices.some(({ type }) => type === "auth_url") === true);
		const notice = shown?.notices.find(({ type }) => type === "auth_url");
		const authorize = new URL(notice?.type === "auth_url" ? notice.url : "");
		assert.equal(authorize.searchParams.get("redirect_uri"), `${origin}${CALLBACK_PATH}`);

		// The browser at Radius's page, sent back to Pi with the code.
		const approved = await fetch(authorize, { redirect: "manual" });
		assert.equal(approved.status, 302);
		const back = new URL(approved.headers.get("location") ?? "");
		assert.equal(`${back.origin}${back.pathname}`, `${origin}${CALLBACK_PATH}`);
		const page = await fetch(back);
		assert.equal(page.status, 200);
		assert.match(await page.text(), /Signed in\. You can close this tab/);

		await attemptOf((a) => a?.attempt === attempt && a.status === "done");
		const credential = await pi.host.root(async (ctx) => {
			const signIns = await ctx.get(CredentialSignIns, { person: ann.person });
			return (await signIns.adopt({ attempt, flow: RADIUS }, ctx)).credential;
		}, context);
		assert.equal((credential as { type: string }).type, "oauth");
		assert.equal(radius.oauth.valid.has((credential as { access: string }).access), true, "Radius's access token");
		assert.deepEqual(radius.oauth.redirects, [`${origin}${CALLBACK_PATH}`]);
	});
});
