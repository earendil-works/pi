// A page's sign-in over its link and Auth's callback route (`callback-route.ts`) on the real server, with the redirect
// probe's flow (`test/plugins/redirect-probe`): a start over the page's link gives the attempt the origin Chord
// admitted the link from (so its flow's catcher returns the browser there: on a loopback page for a loopback flow, on
// an https host only for one taking any address; a sign-in no page started gets no catcher); the callback takes a
// matching return once, ends the attempt on a denial, and takes nothing once the attempt was cancelled or on a HEAD.
// Which returns match is `OAuthReturns`'.

import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { type IncomingMessage, request } from "node:http";
import { afterEach, beforeEach, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context, type PiRoamPrincipal, until } from "@earendil-works/pi-roam/v1";
import { type Attempt, type AttemptId, CredentialSignIn } from "@earendil-works/pi-roam/v1/auth";
import { CredentialSignIns, OAUTH_CALLBACK_PATH } from "@earendil-works/pi-roam/v1/server/auth";
import { person, type TestServer, testServer, within } from "@earendil-works/pi-roam/v1/testing";
import { PROBE_HOST as HTTPS_HOST, PROBE_FLOW } from "../../../test/plugins/redirect-probe/own.ts";

const PROBE = new URL("../../../test/plugins/redirect-probe", import.meta.url).pathname;

let pi: TestServer;
let ann: Extract<PiRoamPrincipal, { kind: "person" }>;

beforeEach(async () => {
	pi = await testServer({ plugins: [PROBE], leaveOut: ["radius"] }, context);
	ann = await person(pi, { name: "Ann" }, context);
});

afterEach(() => pi.close(context));

/** An answer: its status and body. */
type Answer = { readonly status: number; readonly body: string; readonly csp: string };

/** A request to the server's listener as `host` (its port by default), keeping the headers as given. */
async function send(
	method: "GET" | "HEAD",
	path: string,
	{ host, headers = {} }: { host?: string; headers?: Record<string, string> } = {},
): Promise<Answer> {
	const response = await new Promise<IncomingMessage>((resolve, reject) => {
		request(
			{
				hostname: "127.0.0.1",
				port: pi.port,
				path,
				method,
				headers: { host: host ?? `127.0.0.1:${pi.port}`, ...headers },
			},
			resolve,
		)
			.on("error", reject)
			.end();
	});
	let text = "";
	for await (const chunk of response) text += String(chunk);
	return { status: response.statusCode ?? 0, body: text, csp: String(response.headers["content-security-policy"]) };
}

/** Ann's start of the probe's `method` from her page at `host` (the listener's address by default): its attempt. */
async function start(method: string, { host }: { host?: string } = {}): Promise<AttemptId> {
	const page = await pi.client(ann, context, host === undefined ? {} : { host });
	const sign = await page.get(CredentialSignIn, {}, context);
	return sign.start({ flow: PROBE_FLOW, method }, context);
}

/** Ann's current attempt once it passes `done`. */
function attemptOf(done: (attempt: Attempt | null) => boolean) {
	return pi.host.root(async (ctx) => {
		const signIns = await ctx.get(CredentialSignIns, { person: ann.person });
		return until(signIns.attempt, done, within("Ann's attempt", ctx));
	}, context);
}

/** The address Ann's running attempt sent the browser to the provider with: its return address and state. */
async function sentTo(attempt: AttemptId): Promise<{ readonly redirect: URL; readonly state: string }> {
	const shown = await attemptOf((a) => a?.attempt === attempt && a.notices.length > 0);
	const notice = shown?.notices[0];
	assert.equal(notice?.type, "auth_url");
	const url = new URL(notice.type === "auth_url" ? notice.url : "");
	return { redirect: new URL(url.searchParams.get("redirect_uri") ?? ""), state: url.searchParams.get("state") ?? "" };
}

/** What Ann's finished attempt `attempt` handed over. */
function adopted(attempt: AttemptId) {
	return pi.host.root(async (ctx) => {
		await attemptOf((a) => a?.attempt === attempt && a.status !== "working");
		const signIns = await ctx.get(CredentialSignIns, { person: ann.person });
		return (await signIns.adopt({ attempt, flow: PROBE_FLOW }, ctx)).credential;
	}, context);
}

/** The browser's return to `redirect` with `query`, as its host. */
function back(redirect: URL, query: string) {
	return send("GET", `${redirect.pathname}?${query}`, {
		host: redirect.host,
		headers: { "sec-fetch-site": "cross-site", "sec-fetch-mode": "navigate", "sec-fetch-dest": "document" },
	});
}

describe("a start over the page's link", () => {
	it("returns the browser to a loopback page's own origin", async () => {
		for (const host of [`127.0.0.1:${pi.port}`, `localhost:${pi.port}`]) {
			const { redirect } = await sentTo(await start("loopback", { host }));
			assert.equal(redirect.href, `http://${host}${OAUTH_CALLBACK_PATH}`);
		}
	});

	it("leaves a loopback flow to itself on an https host, and returns an `any` flow there", async () => {
		assert.deepEqual(await adopted(await start("loopback", { host: HTTPS_HOST })), { caught: false });
		const { redirect } = await sentTo(await start("any", { host: HTTPS_HOST }));
		assert.equal(redirect.href, `https://${HTTPS_HOST}${OAUTH_CALLBACK_PATH}`);
	});

	it("leaves an `exact` flow to itself", async () => {
		assert.deepEqual(await adopted(await start("exact")), { caught: false });
	});

	it("is not given to a sign-in no page started", async () => {
		const attempt = await pi.host.root(async (ctx) => {
			const signIns = await ctx.get(CredentialSignIns, { person: ann.person });
			return signIns.start({ flow: PROBE_FLOW, method: "loopback" }, ctx);
		}, context);
		assert.deepEqual(await adopted(attempt), { caught: false });
	});
});

describe("the callback", () => {
	let attempt: AttemptId;
	let redirect: URL;
	let state: string;

	beforeEach(async () => {
		attempt = await start("loopback");
		({ redirect, state } = await sentTo(attempt));
	});

	it("hands the matching return to its attempt once, with a static page", async () => {
		const answer = await back(redirect, `state=${state}&code=the-code`);
		assert.equal(answer.status, 200);
		assert.match(
			answer.body,
			/<p>Pi received the reply\. You can close this tab and go back to Pi to finish signing in\.<\/p>/,
		);
		assert.doesNotMatch(answer.body, /the-code|<a |<script|<link|url\(|@import/);
		// pi-ai's OAuth page with Pi's logo: one inline stylesheet (the system font, light and dark), and the CSP allows
		// only it, by its hash.
		assert.match(answer.body, /<div class="logo"><svg /);
		const style = /<style>([\s\S]*)<\/style>/.exec(answer.body)?.[1] ?? "";
		assert.match(style, /system-ui/);
		assert.match(style, /prefers-color-scheme: dark/);
		const hash = createHash("sha256").update(style).digest("base64");
		assert.equal(answer.csp, `default-src 'none'; style-src 'sha256-${hash}'; frame-ancestors 'none'; sandbox`);
		const { address } = (await adopted(attempt)) as { address: string };
		assert.equal(address, `${redirect.href}?code=the-code&state=${state}`);
		assert.equal((await back(redirect, `state=${state}&code=the-code`)).status, 400, "used once");
	});

	it("ends the attempt on the provider's denial", async () => {
		const answer = await back(redirect, `state=${state}&error=access_denied`);
		assert.equal(answer.status, 200);
		assert.match(answer.body, /<p>Pi couldn’t finish signing in\. Go back to Pi and try again\.<\/p>/);
		// The probe's flow finishes with the address the browser reached: the denial in it, as a pasted one would read.
		const { address } = (await adopted(attempt)) as { address: string };
		assert.equal(address, `${redirect.href}?state=${state}&error=access_denied`);
	});

	it("takes nothing once the attempt was cancelled", async () => {
		await pi.host.root(async (ctx) => {
			const signIns = await ctx.get(CredentialSignIns, { person: ann.person });
			await signIns.cancel({ attempt }, ctx);
		}, context);
		assert.equal((await back(redirect, `state=${state}&code=late`)).status, 400);
	});

	it("claims nothing on a HEAD", async () => {
		const head = await send("HEAD", `${redirect.pathname}?state=${state}&code=x`);
		assert.equal(head.status, 400);
		assert.equal((await back(redirect, `state=${state}&code=x`)).status, 200);
	});
});
