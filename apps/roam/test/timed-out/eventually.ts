// A case that stops in `eventually` and whose teardown fails (`test/timed-out.test.ts` runs this file under a
// `node --test` of its own).

import { afterEach, describe, it } from "node:test";
import { eventually } from "../until.ts";

describe("a case whose teardown fails", () => {
	afterEach(() => {
		throw new Error("the teardown failed");
	});

	// The timeout is what the test is about: the case begins its wait at once.
	it("stops in a wait", { timeout: 1_000 }, async () => {
		await eventually(
			() => "never",
			(value) => value === "done",
		);
	});
});
