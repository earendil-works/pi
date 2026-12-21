// A removal's sweep held in a test (`TreeWrites.clear` refused), so the lines below a removed workspace stay cut and
// unswept, as between a removal's commit and its sweep. The sweep's reports of the refusal are kept off the console;
// everything else printed there still is (a timed-out case's waits).

import type { TestContext } from "node:test";
import { TreeWrites } from "../../src/things/tree.ts";

/** The refusal a held sweep throws, and what its reports are known by. */
const HELD = "the removal's sweep held";

/** Holds every removal's sweep for case `t` (see the file's head). */
export function holdSweeps(t: TestContext): void {
	t.mock.method(TreeWrites.prototype, "clear", async () => {
		throw new Error(HELD);
	});
	const print = console.error.bind(console);
	t.mock.method(console, "error", (...args: unknown[]) => {
		if (!args.some((arg) => String(arg).includes(HELD))) print(...args);
	});
}
