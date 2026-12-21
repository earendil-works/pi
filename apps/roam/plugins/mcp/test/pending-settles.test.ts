// The settles that failed (`pending-settles.ts`): a round recovers the servers pended so far as one batch; those still
// failing are pended again after the pause; one pended during the pause (or the batch) is recovered in the next round,
// never lost; a recovery that throws is told and pended again; nothing pended, a round does nothing.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { PendingSettles } from "../pending-settles.ts";

/**
 * Pending settles whose recovery settles the servers in `settled`, its pauses held until released (`pauses`), its
 * wakes counted, what was tried and told recorded.
 */
function pendingWith(settled: Set<string>) {
	const pauses: (() => void)[] = [];
	const tried: string[] = [];
	const told: string[] = [];
	let wakes = 0;
	const pending = new PendingSettles<string>({
		recover: async (key) => {
			tried.push(key);
			if (key === "throws") throw new Error("the store can't be read");
			return settled.has(key);
		},
		pause: () => new Promise<void>((resolve) => pauses.push(resolve)),
		wake: () => void wakes++,
		report: (key) => void told.push(key),
	});
	return { pending, pauses, tried, told, wakes: () => wakes };
}

/** Lets the event loop turn once. */
const turn = () => new Promise(setImmediate);

describe("the settles that failed", () => {
	it("recover a server pended during another's pause in the next round, the other pended again", async () => {
		const settled = new Set<string>();
		const { pending, pauses, tried } = pendingWith(settled);
		pending.pend("x");
		const first = pending.round(context);
		await turn();
		assert.equal(pauses.length, 1, "x failed: the round pauses");
		pending.pend("y");
		settled.add("y");
		pauses.shift()!();
		await first;
		tried.length = 0;
		const second = pending.round(context);
		await turn();
		assert.deepEqual([...tried].sort(), ["x", "y"], "pended during the pause, recovered in the next round");
		pauses.shift()!();
		await second;
	});

	it("tell a recovery that throws and pend it again", async () => {
		const { pending, pauses, told } = pendingWith(new Set());
		pending.pend("throws");
		const round = pending.round(context);
		await turn();
		assert.deepEqual(told, ["throws"]);
		pauses.shift()!();
		await round;
	});

	it("do nothing in a round with nothing pended", async () => {
		const { pending, tried, pauses } = pendingWith(new Set());
		await pending.round(context);
		assert.deepEqual([tried.length, pauses.length], [0, 0], "nothing pended: a round does nothing");
	});

	it("let a settled server go: the round asks no other", async () => {
		const { pending, pauses, wakes } = pendingWith(new Set(["z"]));
		pending.pend("z");
		await pending.round(context);
		assert.deepEqual([pauses.length, wakes()], [0, 1], "no pause, no wake beyond the pend's");
	});
});
