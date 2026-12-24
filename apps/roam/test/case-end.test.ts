// A case's end (`case-end.ts`): its steps run newest first, each whatever the ones before it did, and what failed fails
// the case.

import assert from "node:assert/strict";
import { describe, it, type TestContext } from "node:test";
import { atEnd } from "./case-end.ts";

/** A case that only keeps its `after` steps, run by `end`. */
function standInCase() {
	const after: (() => unknown)[] = [];
	const t = { after: (step: () => unknown) => void after.push(step) } as unknown as TestContext;
	const end = async () => {
		for (const step of after) await step();
	};
	return { t, end };
}

describe("a case's end", () => {
	it("runs its steps newest first, each after the one before has ended", async () => {
		const { t, end } = standInCase();
		const ran: string[] = [];
		atEnd(t, () => ran.push("folder removed"));
		atEnd(t, async () => {
			await new Promise((resolve) => setImmediate(resolve));
			ran.push("server closed");
		});
		await end();
		assert.deepEqual(ran, ["server closed", "folder removed"]);
	});

	it("runs the steps left once one failed, and fails with it", async () => {
		const { t, end } = standInCase();
		const ran: string[] = [];
		atEnd(t, () => ran.push("folder removed"));
		atEnd(t, () => Promise.reject(new Error("no close")));
		await assert.rejects(end(), /no close/);
		assert.deepEqual(ran, ["folder removed"]);
	});
});
