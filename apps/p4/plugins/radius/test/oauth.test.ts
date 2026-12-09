// Radius's sign-in endpoints as the Pi uses them (`oauth.ts`), against a scripted gateway on a loopback port: the
// gateway (Radius's own by default; an `https:` origin or a loopback `http:` one, nothing else), a device code's
// verification address must be a web address, polling waits through `authorization_pending`, a failed poll and
// `slow_down` (which adds five seconds) until the token, a declined or expired code says so, a refresh is refused for
// `invalid_grant` and otherwise rotates, and an access token is taken as expired early, at most half its life.

import assert from "node:assert/strict";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterEach, beforeEach, describe, it } from "node:test";
import { epochNow, epochPlus } from "@earendil-works/p4/v1";
import {
	DEFAULT_GATEWAY,
	type DeviceCode,
	gatewayOf,
	pollDeviceCode,
	refreshCredential,
	startDeviceCode,
} from "../oauth.ts";

/** One scripted answer: a status and a JSON body. */
type Answer = { readonly status: number; readonly body: unknown };

let server: Server;
let gateway: string;
/** The answers still to give, in order (the last one repeats); the paths asked, in order. */
let script: Answer[];
let asked: { readonly path: string; readonly at: number }[];

beforeEach(async () => {
	script = [];
	asked = [];
	server = createServer((request, response) => {
		asked.push({ path: request.url ?? "", at: Date.now() });
		request.resume();
		request.on("end", () => {
			const answer = script.length > 1 ? script.shift()! : script[0]!;
			response.writeHead(answer.status, { "content-type": "application/json" });
			response.end(typeof answer.body === "string" ? answer.body : JSON.stringify(answer.body));
		});
	});
	await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
	gateway = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

afterEach(async () => {
	server.closeAllConnections();
	await new Promise<void>((resolve) => server.close(() => resolve()));
	delete process.env.P4_RADIUS_GATEWAY;
});

/** A device code at the scripted gateway, polled every second, valid `ms`. */
function device(ms = 60_000): DeviceCode {
	return {
		code: "WDJB-MJHT",
		uri: `${gateway}/device`,
		expiresAt: epochPlus(epochNow(), ms),
		device: "d-1",
		intervalMs: 1000,
	};
}

/** A granted token's answer. */
const GRANTED: Answer = { status: 200, body: { access_token: "a-1", refresh_token: "r-1", expires_in: 3600 } };

/** Whether `error` says the message with key `key`. */
function says(key: string) {
	return (error: { details?: { message?: { key?: string } } }) => error.details?.message?.key === key;
}

describe("the gateway", () => {
	it("is Radius's own by default, an https: origin or a loopback http: one, and nothing else", () => {
		assert.equal(gatewayOf(), DEFAULT_GATEWAY);
		process.env.P4_RADIUS_GATEWAY = "https://radius.example.com/some/path";
		assert.equal(gatewayOf(), "https://radius.example.com");
		process.env.P4_RADIUS_GATEWAY = "http://127.0.0.1:8080";
		assert.equal(gatewayOf(), "http://127.0.0.1:8080");
		for (const refused of ["http://radius.example.com", "file:///etc/passwd", "not a url"]) {
			process.env.P4_RADIUS_GATEWAY = refused;
			assert.throws(() => gatewayOf(), /P4_RADIUS_GATEWAY/, `${refused} is refused`);
		}
	});
});

describe("a device code", () => {
	it("is refused when its verification address is no web address", async () => {
		script = [
			{
				status: 200,
				body: { device_code: "d", user_code: "u", verification_uri: "javascript:alert(1)", expires_in: 600 },
			},
		];
		await assert.rejects(startDeviceCode(gateway, AbortSignal.timeout(10_000)), says("radiusFailed"));
	});

	it("takes an interval and lifetimes in fractional seconds, as Radius answers them", async () => {
		script = [
			{
				status: 200,
				body: {
					device_code: "d",
					user_code: "u",
					verification_uri: `${gateway}/device`,
					expires_in: 600,
					interval: 1.5,
				},
			},
		];
		const code = await startDeviceCode(gateway, AbortSignal.timeout(10_000));
		assert.equal(code.intervalMs, 1500);
		script = [{ status: 200, body: { access_token: "a", refresh_token: "r", expires_in: 3599.5 } }];
		const credential = await pollDeviceCode(gateway, device(), AbortSignal.timeout(30_000));
		assert.equal(credential.access, "a");
	});

	it("waits through pending and a failed poll, then answers the token", async () => {
		script = [{ status: 400, body: { error: "authorization_pending" } }, { status: 502, body: "not json" }, GRANTED];
		const credential = await pollDeviceCode(gateway, device(), AbortSignal.timeout(30_000));
		assert.equal(credential.access, "a-1");
		assert.equal(credential.refresh, "r-1");
		assert.equal(asked.length, 3);
	});

	it("polls five seconds slower after slow_down", async () => {
		script = [{ status: 400, body: { error: "slow_down" } }, GRANTED];
		await pollDeviceCode(gateway, device(), AbortSignal.timeout(30_000));
		const [first, second] = asked;
		assert.ok(second!.at - first!.at >= 6000, "the second poll waited the interval and five seconds more");
	});

	it("says so when the code is declined or ran out", async () => {
		script = [{ status: 400, body: { error: "access_denied" } }];
		await assert.rejects(pollDeviceCode(gateway, device(), AbortSignal.timeout(30_000)), says("denied"));
		script = [{ status: 400, body: { error: "expired_token" } }];
		await assert.rejects(pollDeviceCode(gateway, device(), AbortSignal.timeout(30_000)), says("expired"));
		script = [{ status: 400, body: { error: "authorization_pending" } }];
		await assert.rejects(pollDeviceCode(gateway, device(1500), AbortSignal.timeout(30_000)), says("expired"));
	});
});

describe("a refresh", () => {
	it("is refused for invalid_grant, and otherwise rotates", async () => {
		const old = { access: "a-0", refresh: "r-0", expires: epochNow() };
		script = [{ status: 400, body: { error: "invalid_grant" } }];
		assert.deepEqual(await refreshCredential(gateway, old, AbortSignal.timeout(10_000)), { kind: "refused" });
		script = [GRANTED];
		const refreshed = await refreshCredential(gateway, old, AbortSignal.timeout(10_000));
		assert.equal(refreshed.kind === "credential" && refreshed.credential.refresh, "r-1");
	});

	it("takes an access token as expired early: a minute, at most half its life", async () => {
		const old = { access: "a-0", refresh: "r-0", expires: epochNow() };
		script = [{ status: 200, body: { access_token: "a", refresh_token: "r", expires_in: 3600 } }];
		const long = await refreshCredential(gateway, old, AbortSignal.timeout(10_000));
		const longLeft = long.kind === "credential" ? long.credential.expires - Date.now() : 0;
		assert.ok(longLeft > 3_530_000 && longLeft <= 3_540_000, "an hour's token: a minute early");
		script = [{ status: 200, body: { access_token: "a", refresh_token: "r", expires_in: 60 } }];
		const short = await refreshCredential(gateway, old, AbortSignal.timeout(10_000));
		const shortLeft = short.kind === "credential" ? short.credential.expires - Date.now() : 0;
		assert.ok(shortLeft > 25_000 && shortLeft <= 30_000, "a minute's token: half its life early");
	});
});
