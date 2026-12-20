// A store's deadline loop (`deadlines.ts`, here over request deadlines): it wakes on a changed head, waits out a
// restore, retries failed turns, and disarms on cancellation.

import assert from "node:assert/strict";
import { describe, it, type TestContext } from "node:test";
import {
	BACKGROUND_CONTEXT as context,
	contribute,
	createHost,
	defineFacet,
	type P4Principal,
	Server,
	type Writable,
	withCancel,
} from "@earendil-works/p4/v1";
import { ids } from "@earendil-works/p4/v1/testing";
import { runDeadlines } from "../../src/things/deadlines.ts";
import type { RequestId } from "../../src/things/request-contract.ts";
import type { RequestDeadline } from "../../src/things/request-deadlines.ts";
import { eventually } from "../until.ts";
import { FakeClock } from "./fake-clock.ts";

describe("request deadlines", () => {
	it("arms from an empty head and replaces the timer when an earlier request appears", async (t) => {
		const { armedDelays, clock, head, writes } = await scheduler(t, null);
		assert.equal(clock.armed, 0);
		head.set(deadline("later", "expire", 200));
		await eventually(
			() => armedDelays.at(-1),
			(delay) => delay === 100,
		);

		const earlier = deadline("earlier", "expire", 110);
		head.set(earlier);
		await eventually(
			() => armedDelays.at(-1),
			(delay) => delay === 10,
		);
		assert.equal(clock.armed, 1, "the later timer was cancelled");
		clock.advance(9);
		assert.deepEqual(writes, []);
		clock.advance(1);
		await eventually(
			() => writes.length,
			(count) => count === 1,
		);
		assert.deepEqual(writes, [earlier]);
	});

	it("disarms when a restore starts and applies an overdue purge when it ends", async (t) => {
		const purge = deadline("closed", "purge", 120);
		const { clock, restoring, writes } = await scheduler(t, purge);
		assert.equal(clock.armed, 1);
		restoring.set(true);
		await eventually(
			() => clock.armed,
			(count) => count === 0,
		);

		clock.advance(20);
		assert.deepEqual(writes, []);
		restoring.set(false);
		await eventually(
			() => writes.length,
			(count) => count === 1,
		);
		assert.deepEqual(writes, [purge]);
		assert.equal(clock.armed, 0, "an already due request needs no timer");
	});

	for (const turn of ["read", "write"] as const) {
		it(`retries a failed deadline ${turn} without another request change`, async (t) => {
			const due = deadline("due", "expire", 100);
			const { armedDelays, attempts, clock, writes } = await scheduler(t, due, turn);
			assert.deepEqual(armedDelays, [1_000]);
			clock.advance(999);
			assert.equal(attempts[turn], 1);
			assert.deepEqual(writes, []);

			clock.advance(1);
			await eventually(
				() => writes.length,
				(count) => count === 1,
			);
			assert.deepEqual(writes, [due]);
			assert.equal(clock.armed, 0);
		});
	}

	it("cancelling the live context disarms the pending timer", async (t) => {
		const { clock, stop, writes } = await scheduler(t, deadline("future", "expire", 200));
		assert.equal(clock.armed, 1);
		await stop();
		assert.equal(clock.armed, 0);
		clock.advance(100);
		assert.deepEqual(writes, []);
	});

	it("cancelling during backoff disarms the retry and does not read or write again", async (t) => {
		const { attempts, clock, stop, writes } = await scheduler(t, deadline("due", "purge", 100), "write");
		assert.equal(clock.armed, 1);
		await stop();
		assert.equal(clock.armed, 0);
		clock.advance(1_000);
		assert.deepEqual(attempts, { read: 1, write: 1 });
		assert.deepEqual(writes, []);
	});
});

function deadline(request: string, kind: RequestDeadline["kind"], at: number): RequestDeadline {
	// These requests are minted for the scheduler fixture, not written to a store.
	return { request: request as RequestId, kind, at: ids.epochMs(at) };
}

/** Runs the loop on real Chord writables with a test clock and records the writes it asks for. */
async function scheduler(t: TestContext, initial: RequestDeadline | null, failFirst?: "read" | "write") {
	const host = createHost<P4Principal>({ address: Server(), principal: { kind: "server" }, onError: () => {} });
	const { context: live, cancel } = withCancel(context);
	const stopped = new Error("request deadline lifetime ended");
	let outcome: Promise<unknown> | undefined;
	const stop = async () => {
		cancel(stopped);
		if (outcome !== undefined) assert.equal(await outcome, stopped);
	};
	t.after(async () => {
		try {
			await stop();
		} finally {
			await host.close(context);
		}
	});
	const sources = Promise.withResolvers<{ changed: Writable<number>; restoring: Writable<boolean> }>();
	const facet = defineFacet((served) => {
		contribute(served, "test.request-deadlines", (self) => {
			sources.resolve({ changed: self.writable(0), restoring: self.writable(false) });
		});
	});
	await host.load([{ name: "request-deadlines", facet }], context);
	const { changed, restoring } = await sources.promise;
	let current = initial;
	const head = {
		set: (next: RequestDeadline | null) => {
			current = next;
			changed.set(changed.value + 1);
		},
	};
	const clock = new FakeClock(100);
	const armedDelays: number[] = [];
	const armed = Promise.withResolvers<void>();
	const attempts = { read: 0, write: 0 };
	const writes: RequestDeadline[] = [];
	outcome = runDeadlines(
		changed,
		restoring,
		async () => {
			if (++attempts.read === 1 && failFirst === "read") throw new Error("deadline read failed");
			return current;
		},
		async (due) => {
			if (++attempts.write === 1 && failFirst === "write") throw new Error("deadline write failed");
			current = null;
			writes.push(due);
		},
		"request deadlines",
		live,
		{
			now: clock.now,
			setTimer: (callback, delay) => {
				armedDelays.push(delay);
				armed.resolve();
				return clock.setTimer(callback, delay);
			},
		},
	).catch((error: unknown) => error);
	if (initial !== null)
		await Promise.race([
			armed.promise,
			outcome.then((error) => {
				throw error;
			}),
		]);
	return { armedDelays, attempts, clock, head, restoring, stop, writes };
}
