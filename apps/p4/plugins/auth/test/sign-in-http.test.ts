// Auth's HTTP routes (`sign-in-http.ts`) on the real server, with the redirect probe's flow
// (`test/plugins/redirect-probe`): the start runs only for a person, with a well-formed body naming a flow and method
// it offers, refuses another site's request, and gives the attempt the origin Chord admitted (so its flow's catcher
// returns the browser there: on a loopback page for a loopback flow, on an https host only for one taking any address;
// a start over the page's link gets no catcher); the callback takes a matching return once, ends the attempt on a
// denial, and takes nothing once the attempt was cancelled or on a HEAD. Which returns match is `OAuthReturns`'.

import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { type IncomingMessage, request } from "node:http";
import { afterEach, beforeEach, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context, type P4Principal, until } from "@earendil-works/p4/v1";
import type { Attempt, AttemptId } from "@earendil-works/p4/v1/auth";
import { CredentialSignIns } from "@earendil-works/p4/v1/server/auth";
import { ids, person, type TestServer, testServer, within } from "@earendil-works/p4/v1/testing";
import { PROBE_HOST as HTTPS_HOST, PROBE_FLOW } from "../../../test/plugins/redirect-probe/own.ts";
import { CALLBACK_PATH, START_PATH } from "../own.ts";

const PROBE = new URL("../../../test/plugins/redirect-probe", import.meta.url).pathname;

let pi: TestServer;
let ann: Extract<P4Principal, { kind: "person" }>;

beforeEach(async () => {
	pi = await testServer({ plugins: [PROBE], leaveOut: ["radius"] }, context);
	ann = await person(pi, { name: "Ann" }, context);
});

afterEach(() => pi.close(context));

/** An answer: its status and body. */
type Answer = { readonly status: number; readonly body: string; readonly csp: string };

/** A request to the server's listener as `host` (its port by default), keeping the headers as given. */
async function send(
	method: "GET" | "HEAD" | "POST",
	path: string,
	{ host, headers = {}, body }: { host?: string; headers?: Record<string, string>; body?: string } = {},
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
			.end(body);
	});
	let text = "";
	for await (const chunk of response) text += String(chunk);
	return { status: response.statusCode ?? 0, body: text, csp: String(response.headers["content-security-policy"]) };
}

/** Ann's start of the probe's `method` over HTTP as `host`, by `principal` (Ann by default). */
function start(method: string, { host, principal = ann }: { host?: string; principal?: P4Principal } = {}) {
	return send("POST", START_PATH, {
		...(host === undefined ? {} : { host }),
		headers: { authorization: `Bearer ${pi.token(principal)}`, "content-type": "application/json" },
		body: JSON.stringify({ flow: PROBE_FLOW, method }),
	});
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

describe("the start", () => {
	it("starts a person's sign-in and answers its id", async () => {
		const answer = await start("exact");
		assert.equal(answer.status, 200);
		const attempt = JSON.parse(answer.body) as AttemptId;
		assert.deepEqual(await adopted(attempt), { caught: false });
	});

	it("runs only for a person", async () => {
		const anonymous = await send("POST", START_PATH, {
			headers: { "content-type": "application/json" },
			body: JSON.stringify({ flow: PROBE_FLOW, method: "loopback" }),
		});
		assert.equal(anonymous.status, 401);
		const worker = await start("loopback", { principal: { kind: "worker", session: ids.session("s1") } });
		assert.equal(worker.status, 403);
	});

	it("refuses a body that isn't a flow and a method it offers", async () => {
		const headers = { authorization: `Bearer ${pi.token(ann)}`, "content-type": "application/json" };
		for (const body of ["{", JSON.stringify({ flow: PROBE_FLOW }), JSON.stringify({ flow: 1, method: "any" })]) {
			assert.equal((await send("POST", START_PATH, { headers, body })).status, 400, body);
		}
		const unknown = JSON.stringify({ flow: PROBE_FLOW, method: "carrier-pigeon" });
		assert.equal((await send("POST", START_PATH, { headers, body: unknown })).status, 400);
		assert.equal(await attemptOf(() => true), null, "nothing started");
	});

	it("refuses another site's request", async () => {
		const answer = await send("POST", START_PATH, {
			headers: {
				authorization: `Bearer ${pi.token(ann)}`,
				"content-type": "application/json",
				origin: "https://elsewhere.example",
				"sec-fetch-site": "cross-site",
			},
			body: JSON.stringify({ flow: PROBE_FLOW, method: "loopback" }),
		});
		// A foreign `Origin` is refused before anyone is signed in.
		assert.equal(answer.status, 403);
		assert.equal(await attemptOf(() => true), null, "nothing started");
	});
});

describe("the catcher a start gives its flow", () => {
	it("returns the browser to a loopback page's own origin", async () => {
		for (const host of [`127.0.0.1:${pi.port}`, `localhost:${pi.port}`]) {
			const attempt = JSON.parse((await start("loopback", { host })).body) as AttemptId;
			const { redirect } = await sentTo(attempt);
			assert.equal(redirect.href, `http://${host}${CALLBACK_PATH}`);
		}
	});

	it("leaves a loopback flow to itself on an https host, and returns an `any` flow there", async () => {
		const loopback = JSON.parse((await start("loopback", { host: HTTPS_HOST })).body) as AttemptId;
		assert.deepEqual(await adopted(loopback), { caught: false });
		const any = JSON.parse((await start("any", { host: HTTPS_HOST })).body) as AttemptId;
		const { redirect } = await sentTo(any);
		assert.equal(redirect.href, `https://${HTTPS_HOST}${CALLBACK_PATH}`);
	});

	it("is not given to a sign-in started over the page's link", async () => {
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
		attempt = JSON.parse((await start("loopback")).body) as AttemptId;
		({ redirect, state } = await sentTo(attempt));
	});

	it("hands the matching return to its attempt once, with a static page", async () => {
		const answer = await back(redirect, `state=${state}&code=the-code`);
		assert.equal(answer.status, 200);
		assert.match(answer.body, /<p>Signed in\. You can close this tab and go back to Pi\.<\/p>/);
		assert.doesNotMatch(answer.body, /the-code|<a |<script|<link|url\(|@import/);
		// One inline stylesheet (the system font, light and dark), and the CSP allows only it, by its hash.
		const style = /<style>(.*)<\/style>/.exec(answer.body)?.[1] ?? "";
		assert.match(style, /system-ui/);
		assert.match(style, /prefers-color-scheme:dark/);
		const hash = createHash("sha256").update(style).digest("base64");
		assert.equal(answer.csp, `default-src 'none'; style-src 'sha256-${hash}'; frame-ancestors 'none'; sandbox`);
		const { address } = (await adopted(attempt)) as { address: string };
		assert.equal(address, `${redirect.href}?code=the-code&state=${state}`);
		assert.equal((await back(redirect, `state=${state}&code=the-code`)).status, 400, "used once");
	});

	it("ends the attempt on the provider's denial", async () => {
		const answer = await back(redirect, `state=${state}&error=access_denied`);
		assert.equal(answer.status, 200);
		assert.match(answer.body, /<p>Pi couldn't finish signing in\. Go back to Pi and try again\.<\/p>/);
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
