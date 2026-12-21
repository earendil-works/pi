// A case that passes while another waits beside it (`concurrency: true`; `test/timed-out.test.ts` runs this file under a
// `node --test` of its own): A's cleanup holds A open until B's `eventually` has begun, so A's end comes while B waits;
// an end that took B's wait as A's would print it and end it.

import { describe, it } from "node:test";
import { eventually } from "../until.ts";

describe("a case that passed while another waits", { concurrency: true }, () => {
	const cleaning = Promise.withResolvers<void>();
	const polling = Promise.withResolvers<void>();
	let aEnded = false;

	it("A passes, cleaning up while B waits", (t) => {
		t.after(async () => {
			cleaning.resolve();
			await polling.promise;
		});
		t.signal.addEventListener(
			"abort",
			() => {
				aEnded = true;
			},
			{ once: true },
		);
	});

	it("B waits until A ended: its eventually goes on", async () => {
		await cleaning.promise;
		await eventually(
			() => {
				polling.resolve();
				return aEnded ? "A ended" : "B";
			},
			(value) => value === "A ended",
		);
	});
});
