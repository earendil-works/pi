// One thing at a time per key (`turns.ts`): work of a key runs in order, each after the one before settled (a failure
// too); keys don't wait for each other; a waiter whose signal ends leaves the queue at once, refused with its reason,
// never runs, and the work behind it runs right after the work before it; a key with nothing queued holds nothing.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { Turns } from "../turns.ts";

describe("turns", () => {
	it("run a key's work in order, a failure too, and other keys at once", async () => {
		const turns = new Turns();
		const order: string[] = [];
		const first = Promise.withResolvers<void>();
		const a = turns.run("p", async () => {
			await first.promise;
			order.push("a");
			throw new Error("a failed");
		});
		const b = turns.run("p", async () => order.push("b"));
		await turns.run("q", async () => order.push("other key"));
		first.resolve();
		await assert.rejects(a);
		await b;
		assert.deepEqual(order, ["other key", "a", "b"]);
	});

	it("drop a waiter whose signal ends: refused, never run, the next runs after the one before", async () => {
		const turns = new Turns();
		const order: string[] = [];
		const first = Promise.withResolvers<void>();
		const a = turns.run("p", async () => {
			await first.promise;
			order.push("a");
		});
		const stop = new AbortController();
		const b = turns.run("p", async () => order.push("b"), stop.signal);
		const c = turns.run("p", async () => order.push("c"));
		stop.abort(new Error("budget"));
		await assert.rejects(b, { message: "budget" });
		first.resolve();
		await Promise.all([a, c]);
		assert.deepEqual(order, ["a", "c"]);
		await assert.rejects(
			turns.run("p", async () => order.push("never"), AbortSignal.abort(new Error("ended"))),
			{ message: "ended" },
		);
		assert.deepEqual(order, ["a", "c"]);
	});
});
