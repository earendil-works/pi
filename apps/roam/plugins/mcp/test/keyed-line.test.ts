// A line per key (`keyed-line.ts`): one key's work runs one at a time in the order asked, other keys' beside it; a
// waiter cancelled leaves at once, nothing of it kept while the work before it still runs, and the line goes on
// without it.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context, withCancel } from "@earendil-works/pi-roam/v1";
import { collected } from "../../../test/until.ts";
import { KeyedLine } from "../keyed-line.ts";

/** Lets the event loop turn once. */
const turn = () => new Promise(setImmediate);

describe("a keyed line", () => {
	it("runs one key's work in order, one at a time, and another key's beside it", async () => {
		const line = new KeyedLine<string>();
		const order: string[] = [];
		const first = Promise.withResolvers<void>();
		const a1 = line.run("a", context, async () => {
			order.push("a1 start");
			await first.promise;
			order.push("a1 end");
		});
		const a2 = line.run("a", context, async () => void order.push("a2"));
		await line.run("b", context, async () => void order.push("b"));
		await turn();
		first.resolve();
		await Promise.all([a1, a2]);
		assert.deepEqual(order, ["a1 start", "b", "a1 end", "a2"]);
	});

	it("lets a cancelled waiter go while the work before it runs, and goes on without it", async () => {
		const line = new KeyedLine<string>();
		const held = Promise.withResolvers<void>();
		const running = line.run("one", context, () => held.promise);
		const cancelled = async () => {
			const caller = withCancel(context);
			const waiting = line.run("one", caller.context, async () => assert.fail("never runs"));
			caller.cancel();
			await assert.rejects(waiting);
			return new WeakRef(caller.context.abortSignal!);
		};
		const ref = await cancelled();
		assert.ok(await collected([ref]), "the cancelled waiter let go before the first work ends");
		held.resolve();
		await running;
		assert.equal(await line.run("one", context, async () => "next"), "next", "the line goes on");
	});
});
