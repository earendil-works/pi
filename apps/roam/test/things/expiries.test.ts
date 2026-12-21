// The World's timer queue (`expiries.ts`): entries handed back once due, earliest first, each once; an entry set again
// moves (never twice), one set to none or an owner's drop takes it out; one timer, armed for the top, again only for an
// earlier one, once for a batch of changes; a failure while handing back is reported and the next due still fires;
// `close` disarms. The system clock waits out a delay past `setTimeout`'s limit in steps (node's mocked timers).

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import { Expiries, type Expiry, SYSTEM_CLOCK } from "../../src/things/expiries.ts";
import { FakeClock } from "./fake-clock.ts";

/** A queue on a fake clock at 0, recording what it hands back and what it reports. */
function queue() {
	const clock = new FakeClock(0);
	const handed: Expiry<string, string>[][] = [];
	const reported: unknown[] = [];
	const failing = { next: false };
	const expiries = new Expiries<string, string>(
		clock,
		(due) => {
			handed.push([...due]);
			if (failing.next) throw new Error("boom");
		},
		(error) => reported.push(error),
	);
	const failNext = () => {
		failing.next = true;
	};
	return { clock, expiries, handed, reported, failNext };
}

const at = (ms: number) => ids.epochMs(ms);

describe("an entry's time", () => {
	it("hands entries back once due, earliest first, each once", () => {
		const { clock, expiries, handed } = queue();
		expiries.set("v", "c", "row c", at(30));
		expiries.set("v", "a", "row a", at(10));
		expiries.set("w", "b", "row b", at(20));
		clock.advance(9);
		assert.deepEqual(handed, []);
		clock.advance(11);
		assert.deepEqual(handed, [[{ owner: "v", value: "row a" }], [{ owner: "w", value: "row b" }]]);
		clock.advance(100);
		assert.deepEqual(handed.at(-1), [{ owner: "v", value: "row c" }]);
		assert.equal(expiries.size, 0);
		assert.equal(clock.armed, 0);
	});

	it("moves an entry set again, later or earlier, keeping one", () => {
		const { clock, expiries, handed } = queue();
		expiries.set("v", "a", "row a", at(10));
		expiries.set("v", "a", "row a", at(50));
		assert.equal(expiries.size, 1);
		clock.advance(20);
		assert.deepEqual(handed, []);
		expiries.set("v", "a", "row a", at(25));
		clock.advance(5);
		assert.deepEqual(handed, [[{ owner: "v", value: "row a" }]]);
	});

	it("takes an entry out when it is set to none, and every entry of an owner dropped", () => {
		const { clock, expiries, handed } = queue();
		for (let i = 0; i < 20; i++) expiries.set(i % 2 === 0 ? "v" : "w", `k${i}`, `row ${i}`, at(10 + i));
		expiries.set("w", "k1", "row 1", undefined);
		expiries.dropOwner("v");
		assert.equal(expiries.size, 9);
		clock.advance(100);
		const values = handed.flat().map(({ value }) => value);
		assert.deepEqual(
			values,
			[3, 5, 7, 9, 11, 13, 15, 17, 19].map((i) => `row ${i}`),
		);
	});
});

describe("the timer", () => {
	it("is one, armed for the top, again only for an earlier one; none while nothing is queued", () => {
		const clock = new FakeClock(0);
		const armed: number[] = [];
		const setTimer = clock.setTimer;
		const spied = new Expiries<string, string>(
			{
				now: clock.now,
				setTimer: (callback, delayMs) => {
					armed.push(delayMs);
					return setTimer(callback, delayMs);
				},
			},
			() => {},
			() => {},
		);
		spied.set("v", "a", "a", at(50));
		spied.set("v", "b", "b", at(80));
		spied.set("v", "c", "c", at(20));
		assert.deepEqual(armed, [50, 20], "armed again for an earlier top only");
		assert.equal(clock.armed, 1);
		spied.dropOwner("v");
		assert.equal(clock.armed, 0);
	});

	it("reports a failure while handing back, and still fires for the next", () => {
		const { clock, expiries, handed, reported, failNext } = queue();
		expiries.set("v", "a", "row a", at(10));
		expiries.set("v", "b", "row b", at(20));
		failNext();
		clock.advance(10);
		assert.equal(reported.length, 1);
		clock.advance(10);
		assert.equal(handed.length, 2);
	});

	it("is disarmed by close", () => {
		const { clock, expiries, handed } = queue();
		expiries.set("v", "a", "row a", at(10));
		expiries.close();
		assert.equal(clock.armed, 0);
		clock.advance(100);
		assert.deepEqual(handed, []);
	});

	it("is reconciled once after a batch: one timer armed for its earliest entry", () => {
		const clock = new FakeClock(0);
		const armed: number[] = [];
		const expiries = new Expiries<string, string>(
			{
				now: clock.now,
				setTimer: (callback, delayMs) => {
					armed.push(delayMs);
					return clock.setTimer(callback, delayMs);
				},
			},
			() => {},
			() => {},
		);
		expiries.batch(() => {
			for (let i = 100; i > 0; i--) expiries.set("v", `k${i}`, `row ${i}`, at(i));
		});
		assert.deepEqual(armed, [1], "one timer for the batch, at its earliest entry");
		expiries.batch(() => expiries.dropOwner("v"));
		assert.equal(clock.armed, 0);
	});
});

describe("the system clock", () => {
	it("waits out a delay past setTimeout's limit in steps, and is disarmed by its function", (t) => {
		t.mock.timers.enable({ apis: ["setTimeout"] });
		const limit = 2_147_483_647;
		let fired = 0;
		SYSTEM_CLOCK.setTimer(() => fired++, limit + 1000);
		t.mock.timers.tick(limit);
		assert.equal(fired, 0);
		t.mock.timers.tick(1000);
		assert.equal(fired, 1);
		const disarm = SYSTEM_CLOCK.setTimer(() => fired++, 10);
		disarm();
		t.mock.timers.tick(10);
		assert.equal(fired, 1);
	});
});
