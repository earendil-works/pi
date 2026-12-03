// The order a conversation's writes leave in (`write-order.ts`; Astra, round 2): each write waits for the one before it
// to be answered (set A, the message, set B); a send behind an unanswered pick that is refused is refused with it,
// naming who picked; a send made after that refusal was answered goes.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { PickRefused, WriteOrder } from "../write-order.ts";

/** A write that answers when `answer` or `refuse` is called, recording when it was made. */
function held(name: string, log: string[]) {
	let answer!: () => void;
	let refuse!: (error: unknown) => void;
	const write = () => {
		log.push(name);
		return new Promise<void>((resolve, reject) => {
			answer = resolve;
			refuse = reject;
		});
	};
	return { write, answer: () => answer(), refuse: (error: unknown) => refuse(error) };
}

/** Lets the queued microtasks run. */
const settle = () => new Promise<void>((resolve) => setImmediate(resolve));

describe("a conversation's writes", () => {
	it("go out one after the other, each once the one before it was answered", async () => {
		const order = new WriteOrder();
		const log: string[] = [];
		const a = held("set A", log);
		const message = held("message", log);
		const b = held("set B", log);
		const dispatched: string[] = [];
		const by = {};
		void order.pick(a.write, by);
		const sent = order.send(message.write, () => dispatched.push("message"));
		void order.pick(b.write, by);
		await settle();
		assert.deepEqual(log, ["set A"]);
		assert.deepEqual(dispatched, []);
		a.answer();
		await settle();
		assert.deepEqual(log, ["set A", "message"]);
		assert.deepEqual(dispatched, ["message"]);
		message.answer();
		await sent;
		await settle();
		assert.deepEqual(log, ["set A", "message", "set B"]);
		b.answer();
	});

	it("refuse a send behind a refused pick with that pick's reason and its maker; a later send goes", async () => {
		const order = new WriteOrder();
		const log: string[] = [];
		const pick = held("pick", log);
		const by = {};
		const picked = order.pick(pick.write, by).catch(() => "refused");
		const waiting = order.send(
			async () => log.push("sent"),
			() => log.push("dispatched"),
		);
		await settle();
		pick.refuse("not offered");
		assert.equal(await picked, "refused");
		const error = await waiting.then(
			() => undefined,
			(failure: unknown) => failure,
		);
		assert.ok(error instanceof PickRefused);
		assert.equal(error.reason, "not offered");
		assert.equal(error.by, by);
		assert.deepEqual(log, ["pick"]);
		await order.send(
			async () => log.push("sent"),
			() => log.push("dispatched"),
		);
		assert.deepEqual(log, ["pick", "dispatched", "sent"]);
	});

	// Astra, round 2 recheck: a pick went past an older send still out once a newer send had failed.
	it("a pick waits for every send still out, also after a newer send failed", async () => {
		const order = new WriteOrder();
		const first = Promise.withResolvers<void>();
		const log: string[] = [];
		const older = order.send(
			async () => {
				log.push("older submit began");
				await first.promise;
				log.push("older submit answered");
			},
			() => undefined,
		);
		const newer = order.send(
			async () => {
				throw new Error("newer submit refused");
			},
			() => undefined,
		);
		await assert.rejects(newer);
		const pick = order.pick(async () => {
			log.push("set B");
		}, {});
		await settle();
		first.resolve();
		await Promise.all([older, pick]);
		assert.deepEqual(log, ["older submit began", "older submit answered", "set B"]);
	});

	it("go on after a send that failed", async () => {
		const order = new WriteOrder();
		const log: string[] = [];
		const failed = order.send(
			async () => {
				throw new Error("refused");
			},
			() => undefined,
		);
		await assert.rejects(failed);
		await order.send(
			async () => log.push("next"),
			() => undefined,
		);
		assert.deepEqual(log, ["next"]);
	});
});
