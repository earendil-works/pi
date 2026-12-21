// The registration's HTTP channels (`remote-http.ts`, marked by `remote-mark.ts`) on Pi Roam's real server against a
// fake relay (`remote-world.ts`): the owner's `/` comes back framable by the shell only and without cookies; the body
// is passed on, the cookie, the browser's forwarded headers and marks not; bodies larger than the window go both ways
// within the credit, never more unacknowledged than the window; a head the relay would refuse fails only its channel;
// an admit header Pi Roam's page sets itself never passes (only the link admits).

import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import { PUBLIC_ORIGIN, SHELL } from "./fake-relay.ts";
import { type RemoteWorld, remoteWorld } from "./remote-world.ts";

let w: RemoteWorld;

beforeEach(async () => {
	w = await remoteWorld();
});

afterEach(() => w?.close());

describe("the HTTP channels", () => {
	it("answers the owner's / with the page, framable by the shell only, without cookies", async () => {
		await w.online();
		const answer = await w.relay.http({
			method: "GET",
			path: "/",
			headers: [
				["Host", "pi-test.radius.localhost:8787"],
				["Accept", "text/html"],
				["X-Radius-Shell-Origin", SHELL],
			],
		});
		assert.equal(answer.kind === "response" && answer.status, 200);
		const headers = answer.kind === "response" ? answer.headers : new Headers();
		assert.match(
			headers.get("content-security-policy") ?? "",
			/frame-ancestors http:\/\/radius\.localhost:8787(;|$)/,
		);
		assert.equal(headers.get("set-cookie"), null);
		assert.match(answer.kind === "response" ? answer.body.toString("utf8") : "", /<!doctype html>/i);
	});

	it("frames the page for no other shell than the expected one", async () => {
		await w.online();
		const answer = await w.relay.http({
			method: "GET",
			path: "/",
			headers: [["X-Radius-Shell-Origin", "http://elsewhere.localhost:8787"]],
		});
		assert.match(
			answer.kind === "response" ? (answer.headers.get("content-security-policy") ?? "") : "",
			/frame-ancestors 'none'/,
			"framed by no other shell",
		);
	});

	it("passes the body on, and neither the cookie nor the browser's forwarded headers or marks", async () => {
		await w.online();
		const answer = await w.relay.http({
			method: "POST",
			path: "/_test/echo",
			headers: [
				["Origin", PUBLIC_ORIGIN],
				["Cookie", "p4=stolen"],
				["X-Forwarded-For", "203.0.113.9"],
				["X-Pi-Radius-Principal", "someone-else"],
				["Content-Type", "text/plain"],
			],
			body: Buffer.from("hello through the relay"),
		});
		assert.equal(answer.kind === "response" && answer.status, 200);
		assert.deepEqual(JSON.parse(answer.kind === "response" ? answer.body.toString("utf8") : "null"), {
			bytes: 23,
			text: "hello through the relay",
			origin: PUBLIC_ORIGIN,
			provenance: { kind: "relayed", relay: "pi.radius", origin: PUBLIC_ORIGIN },
			cookie: null,
			forwarded: null,
		});
	});

	it("sends bodies larger than the window both ways within the credit, never more unacknowledged", async () => {
		await w.online();
		const body = Buffer.alloc(300 * 1024, 97);
		const echoed = await w.relay.http(
			{
				method: "POST",
				path: "/_test/echo",
				headers: [
					["Origin", PUBLIC_ORIGIN],
					["Content-Length", String(body.byteLength)],
				],
				body,
			},
			{ window: 16 * 1024 },
		);
		assert.equal(JSON.parse(echoed.kind === "response" ? echoed.body.toString("utf8") : "null").bytes, 300 * 1024);
		const window = 64 * 1024;
		const big = await w.relay.http({ method: "GET", path: `/_test/big?bytes=${1024 * 1024}` }, { window });
		assert.equal(big.kind === "response" && big.body.byteLength, 1024 * 1024);
		assert.ok(big.outstanding <= window, `at most the window unacknowledged, not ${big.outstanding}`);
	});

	it("passes no admit header of the page's own, to the owner or a joiner", async () => {
		await w.online();
		for (const options of [{}, { joining: true } as const]) {
			const answer = await w.relay.http({ method: "GET", path: "/_pi-roam/invite/test-admit" }, options);
			assert.equal(answer.kind === "response" && answer.status, 200);
			assert.equal(answer.kind === "response" && answer.headers.get("x-radius-admit"), null, "admits no one");
		}
	});

	it("fails only the channel whose head the relay would refuse", async () => {
		await w.online();
		const answer = await w.relay.http({ method: "GET", path: "/_test/headers" });
		assert.deepEqual(answer.kind === "closed" && answer.code, 1011, "only that channel fails");
		await w.relay.ping();
	});
});
