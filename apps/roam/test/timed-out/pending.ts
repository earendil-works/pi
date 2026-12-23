// Waits that end with their case (`pending`, the hot-swap lanes'), run by `test/timed-out.test.ts`: A times out in one, B
// times out before one it begins once the last case lets it go on, C passes leaving one it didn't await; none goes on into
// the last case.

import assert from "node:assert/strict";
import { it } from "node:test";
import { pending } from "../../src/api/v1/testing/waits.ts";

const went: string[] = [];
let letB: (() => void) | undefined;
let left: Promise<string> | undefined;

/** A wait that only the end of its case ends; its reason. */
const ends = (what: string) => {
	const { signal } = pending(() => what);
	return new Promise<never>((_, reject) => {
		if (signal.aborted) reject(signal.reason);
		signal.addEventListener("abort", () => reject(signal.reason), { once: true });
	});
};

it("A times out in a wait", { timeout: 1_000 }, async () => {
	await ends("what never comes");
	went.push("A");
});

it("B times out before a wait it begins after its timeout", { timeout: 1_000 }, async () => {
	await new Promise<void>((resolve) => {
		letB = resolve;
	});
	await ends("what comes too late");
	went.push("B");
});

it("C passes leaving a wait it didn't await", () => {
	left = ends("what nobody awaits").catch((error: Error) => error.message);
});

it("the case after them finds that none goes on", async () => {
	letB?.();
	await new Promise(setImmediate);
	assert.deepEqual(went, []);
	assert.match((await left) ?? "", /what nobody awaits: the case ended/);
});
