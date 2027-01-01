// The host link (`remote-link.ts`) on Pi Roam's real server against a fake relay (`remote-world.ts`): the owner's
// channels to Pi Roam's page are opened (a user or service account by principal id and organization, not with a join
// grant), a Radius user's and a guest's (Pi Roam decides what they reach), an anonymous joiner's and a join grant's
// under the join prefix, every other refused with 1008 (another service account, a joiner or a join grant elsewhere)
// (forwards' channels: `remote-forward.test.ts`); replaced by another host (1012) it connects without `replace=1`
// (refused with 409) until it is the host again, then replaces again; a refused handshake says why (401, 403, 429
// waiting out `Retry-After`, a stalled body given up on); how long it waits before each connect; the heartbeat pings after 20 s of silence and
// gives up after 60 s.

import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import { INVITE_PATH } from "@earendil-works/pi-roam/v1";
import { ORGANIZATION } from "../../../test/radius-stand-in.ts";
import { onlyBuiltIns } from "../../../test/support.ts";
import { messages } from "../messages.ts";
import { Backoff, type Ended, heartbeat, retryAfterMs } from "../remote-link.ts";
import { controlText } from "../remote-protocol.ts";
import { OWNER } from "./fake-relay.ts";
import { RADIUS_BUILT_INS } from "./radius-world.ts";
import { type RemoteWorld, remoteWorld } from "./remote-world.ts";

let w: RemoteWorld;

/** Each case turns the registration on; the heartbeat calculation needs neither server nor relay. */
function eachCase(): void {
	beforeEach(async () => {
		w = await remoteWorld({ leaveOut: onlyBuiltIns(...RADIUS_BUILT_INS) });
	});
	afterEach(() => w?.close());
}

describe("whose channels", () => {
	eachCase();

	it("refuses no principal, another service account, a joiner outside the join prefix, a join grant, a stream and a Pi client's with 1008", async () => {
		await w.online();
		const opens: Readonly<Record<string, unknown>>[] = [
			{ principal: undefined },
			{ principal: { kind: "service_account", id: "principal-2", organization_id: ORGANIZATION } },
			{ principal: { kind: "user", id: "usr_2", organization_id: ORGANIZATION, joining: true } },
			{ principal: { kind: "joining", id: "0b6f0b52-6f0c-4b55-8a8e-0f1f6b7e9c12" } },
			{ principal: { ...OWNER, joining: true } },
			{ kind: "stream" },
		];
		for (const open of opens) {
			const answer = await w.relay.http({ method: "GET", path: "/" }, { open });
			assert.deepEqual(answer.kind === "closed" && answer.code, 1008, `refused: ${JSON.stringify(open)}`);
		}
		for (const open of [...opens, { request: undefined }]) {
			assert.deepEqual(
				await w.relay.socket("/_test/echo", [], open),
				{ kind: "refused", code: 1008 },
				`refused: ${JSON.stringify(open)}`,
			);
		}
		// Owner by principal id and organization, a user or a service account.
		const kind = await w.relay.http(
			{ method: "GET", path: "/" },
			{ open: { principal: { ...OWNER, kind: "service_account" } } },
		);
		assert.equal(kind.kind === "response" && kind.status, 200, "the owner as a service account");
		// A Radius user of any organization is let through to Pi Roam's page, which decides what they reach.
		for (const organization_id of [ORGANIZATION, "org-other"]) {
			const user = await w.relay.http(
				{ method: "GET", path: "/" },
				{ open: { principal: { kind: "user", id: "usr_2", organization_id, email: "b@example.com" } } },
			);
			assert.equal(user.kind === "response" && user.status, 200, `a Radius user (${organization_id})`);
		}
		// A guest (an admission) anywhere; an anonymous joiner under the join prefix alone.
		const guest = await w.relay.http(
			{ method: "GET", path: "/" },
			{ open: { principal: { kind: "guest", id: "0b6f0b52-6f0c-4b55-8a8e-0f1f6b7e9c11" } } },
		);
		assert.equal(guest.kind === "response" && guest.status, 200, "a guest");
		const joiner = await w.relay.http({ method: "GET", path: `${INVITE_PATH}inv.s3cret` }, { joining: true });
		assert.equal(joiner.kind === "response" && joiner.status, 200, "a joiner under the join prefix");
		const grant = await w.relay.http(
			{ method: "GET", path: `${INVITE_PATH}inv.s3cret` },
			{ open: { principal: { kind: "user", id: "usr_2", organization_id: ORGANIZATION, joining: true } } },
		);
		assert.equal(grant.kind === "response" && grant.status, 200, "a join grant under the join prefix");
	});

	it("serves the owner the installed app's prefix, and lets a joiner in by no address under it", async () => {
		await w.online();
		const app = await w.relay.http({ method: "GET", path: "/pwa/" });
		assert.equal(app.kind === "response" && app.status, 200, "the installed app's start");
		// The join prefix is judged on the path as it was sent: a second spelling gives no one more.
		const joiner = await w.relay.http({ method: "GET", path: `/pwa${INVITE_PATH}inv.s3cret` }, { joining: true });
		assert.equal(joiner.kind === "closed" && joiner.code, 1008);
	});
});

describe("holding the server", () => {
	eachCase();

	// The link waits out RETRY_MIN_MS (1 s), then twice as long each time, no connection lasting STABLE_MS.
	it("waits without replace=1 after another host replaced it, and replaces again once it is the host (slow)", async () => {
		await w.online();
		const from = w.relay.attempts.length;
		w.relay.replaced();
		const waiting = await w.relay.attempt(from);
		assert.equal(waiting.url.searchParams.get("replace"), null, "no replace=1 once replaced");
		assert.equal(waiting.refused, 409);
		await w.statusUntil((now) => now.status === "offline" && now.problem.message.key === "remoteTaken", "taken");
		w.relay.occupied = false;
		const taken = await w.relay.attempt(from + 1);
		assert.equal(taken.url.searchParams.get("replace"), null);
		assert.equal(taken.refused, undefined);
		await w.relay.connected();
		w.relay.drop();
		const again = await w.relay.attempt(from + 2);
		assert.equal(again.url.searchParams.get("replace"), "1");
		await w.relay.connected();
	});

	// Real 1 s and 2 s retries. The 429 must hold it longer than the 4 s backoff that would follow.
	it("says why Radius refused the handshake, and waits out a 429's Retry-After (slow)", async () => {
		const refusals: [number, string][] = [
			[401, "sessionEnded"],
			[403, "remoteNotEnabled"],
		];
		await w.setRemote(true);
		for (const [status, key] of refusals) {
			w.relay.refusing = { status };
			await w.statusUntil((now) => now.status === "offline" && now.problem.message.key === key, `${status}: ${key}`);
		}
		w.relay.refusing = { status: 429, retryAfter: "5" };
		const limited = await w.relay.attempt(w.relay.attempts.length);
		await w.statusUntil((now) => now.status === "offline" && now.problem.message.key === "remoteRateLimited", "429");
		w.relay.refusing = undefined;
		const after = await w.relay.attempt(w.relay.attempts.indexOf(limited) + 1);
		// A lower bound only: the wait began once the refusal was read.
		assert.ok(after.at - limited.at >= 4_900, `waited ${after.at - limited.at} ms`);
		await w.statusUntil((now) => now.status === "online", "online");
	});

	// BODY_MS (5 s) for the body, then the 1 s retry.
	it("gives up on a refusal whose body stalls, and tries again (slow)", async () => {
		await w.setRemote(true);
		w.relay.refusing = { status: 503, stalls: true };
		const stalled = await w.relay.attempt(w.relay.attempts.length);
		w.relay.refusing = undefined;
		await w.relay.attempt(w.relay.attempts.indexOf(stalled) + 1);
		await w.statusUntil((now) => now.status === "online", "online");
	});
});

describe("a refusal's Retry-After", () => {
	it("takes seconds as digits only, at most an hour, and else a minute for a 429 only", () => {
		assert.equal(retryAfterMs(503, " 120 "), 120_000);
		assert.equal(retryAfterMs(503, "9".repeat(310)), 3_600_000, "a number too long for a double");
		assert.equal(retryAfterMs(429, "1e3"), 60_000);
		assert.equal(retryAfterMs(429, undefined), 60_000);
		assert.equal(retryAfterMs(503, "Wed, 21 Oct 2015 07:28:00 GMT"), 0);
	});
});

describe("the wait before a connect", () => {
	const problem = { message: messages.message("unreachable"), details: "ECONNREFUSED" };
	const failed = (waitMs = 0): Ended => ({ kind: "failed", problem, waitMs });
	const occupied = (waitMs = 0): Ended => ({ kind: "occupied", problem, waitMs });
	const closed = (lastedMs: number): Ended => ({ kind: "closed", problem, lastedMs });
	const waits = (ended: readonly Ended[], random = 0) => {
		const backoff = new Backoff();
		return ended.map((end) => backoff.after(end, random) / 1000);
	};

	it("doubles from 1 to 30 s, and to 5 min while another host holds the server", () => {
		assert.deepEqual(waits(Array(7).fill(failed())), [1, 2, 4, 8, 16, 30, 30]);
		assert.deepEqual(waits(Array(11).fill(occupied())), [1, 2, 4, 8, 16, 32, 64, 128, 256, 300, 300]);
		assert.equal(waits([...Array(11).fill(occupied()), failed()]).at(-1), 30, "another failure's own limit");
	});

	it("is at least what Radius asked for", () => {
		assert.deepEqual(waits([failed(60_000), failed(3_000), failed()]), [60, 3, 4]);
		assert.deepEqual(waits([occupied(60_000), occupied(600_000), occupied()]), [60, 600, 4], "while occupied");
	});

	it("starts over only after a connection that lasted a minute", () => {
		assert.deepEqual(waits([failed(), failed(), closed(59_999), closed(60_000), failed()]), [1, 2, 4, 1, 2]);
	});

	it("is up to a quarter longer at random, never shorter", () => {
		assert.deepEqual(waits([failed(60_000)], 1), [75]);
	});
});

describe("the heartbeat", () => {
	it("pings after 20 s of silence, again 20 s after its ping, and gives the socket up after 60 s", () => {
		assert.equal(heartbeat(19_999, 0, 0), "wait");
		assert.equal(heartbeat(20_000, 0, 0), "ping");
		assert.equal(heartbeat(30_000, 0, 20_000), "wait");
		assert.equal(heartbeat(40_000, 0, 20_000), "ping");
		assert.equal(heartbeat(60_000, 0, 40_000), "lost");
		assert.equal(heartbeat(60_000, 50_000, 40_000), "wait");
		assert.equal(controlText({ version: 2, type: "ping" }), '{"version":2,"type":"ping"}');
	});
});
