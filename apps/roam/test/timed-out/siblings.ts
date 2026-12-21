// Cases running side by side (`concurrency: true`; `test/timed-out.test.ts` runs this file under a `node --test` of its
// own): C passes and its teardown fails, E times out in a wait; D and F wait beside them until each ended, so a case's
// end that took their waits as its own would print them and end them.

import { afterEach, describe, it } from "node:test";
import { eventually } from "../until.ts";

describe("cases side by side", { concurrency: true }, () => {
	const ended = { c: false, e: false };
	afterEach((t) => {
		if (t.name === "C passes, its teardown fails") throw new Error("the teardown failed");
	});

	it("C passes, its teardown fails", (t) => {
		t.signal.addEventListener(
			"abort",
			() => {
				ended.c = true;
			},
			{ once: true },
		);
	});

	it("D waits beside C until C ended", async () => {
		await eventually(
			() => (ended.c ? "C ended" : "D"),
			(value) => value === "C ended",
		);
	});

	// The timeout is what the test is about: the case begins its wait at once.
	it("E stops in a wait", { timeout: 1_000 }, async (t) => {
		t.signal.addEventListener(
			"abort",
			() => {
				ended.e = true;
			},
			{ once: true },
		);
		await eventually(
			() => "E",
			(value) => value === "done",
		);
	});

	it("F waits beside E until E ended", async () => {
		await eventually(
			() => (ended.e ? "E ended" : "F"),
			(value) => value === "E ended",
		);
	});
});
